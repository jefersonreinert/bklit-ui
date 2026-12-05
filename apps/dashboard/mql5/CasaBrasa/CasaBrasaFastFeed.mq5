//+------------------------------------------------------------------+
//|                                            CasaBrasaFastFeed.mq5 |
//| Envia cada tick de todos os ativos ao relay local (mesmo VPS),    |
//| que repassa ao app por WebSocket. Sem banco de dados e sem        |
//| internet no caminho: o EA só escreve num socket local.            |
//| Só lê preços: nunca envia ordens.                                 |
//|                                                                  |
//| Instalação:                                                      |
//|  1. Rode o relay (services/mt5-relay) no mesmo VPS do MT5.        |
//|  2. Ferramentas → Opções → Expert Advisors → "Permitir WebRequest |
//|     para as URLs listadas" → adicione http://127.0.0.1:8787       |
//|     (a lista também libera sockets).                              |
//|  3. Anexe o EA a um gráfico. InpSymbols: * = Observação do        |
//|     Mercado; *,US500,XAUUSD = ela + extras.                       |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "1.12"
#property strict
#property description "Ticks de todos os ativos em tempo real para o relay local (WebSocket)."
#property description "Só lê preços: nunca envia ordens."

input string InpHost        = "127.0.0.1"; // Relay (host)
input int    InpPort        = 8787;        // Relay (porta TCP)
input string InpSymbols     = "*";         // Ativos: * = Observação do Mercado (+ extras: *,US500)
input int    InpHistoryBars = 2000;        // Velas enviadas por tempo gráfico ao conectar
input int    InpTimerMs     = 10;          // Verificação dos ticks (ms)
input int    InpMaxSymbols  = 400;         // Máximo de ativos (pedidos pelo app incluídos)

#define TF_COUNT 21
#define D1_INDEX 18
ENUM_TIMEFRAMES TFS[TF_COUNT] =
  {
   PERIOD_M1, PERIOD_M2, PERIOD_M3, PERIOD_M4, PERIOD_M5, PERIOD_M6,
   PERIOD_M10, PERIOD_M12, PERIOD_M15, PERIOD_M20, PERIOD_M30,
   PERIOD_H1, PERIOD_H2, PERIOD_H3, PERIOD_H4, PERIOD_H6, PERIOD_H8,
   PERIOD_H12, PERIOD_D1, PERIOD_W1, PERIOD_MN1
  };
string TF_NAMES[TF_COUNT] =
  {
   "M1", "M2", "M3", "M4", "M5", "M6", "M10", "M12", "M15", "M20", "M30",
   "H1", "H2", "H3", "H4", "H6", "H8", "H12", "D1", "W1", "MN1"
  };

string   g_syms[];
int      g_digits[];
long     g_lastMsc[];
double   g_lastBid[];
double   g_lastAsk[];
datetime g_m1[];
int      g_histTf[];    // ativo pedido pelo app: próximo tf do histórico (-1: pronto)
int      g_histTry[];   // tentativas no tf atual (o MT5 ainda baixa as velas)
ulong    g_histAt[];    // próxima tentativa
string   g_in = "";
ulong    g_d1Check = 0;     // retry of yesterday's close (D1 still loading)
bool     g_d1Sent[];     // pedidos do relay ainda sem fim de linha
int      g_sock = INVALID_HANDLE;
ulong    g_nextConnect = 0;
ulong    g_lastBeat = 0;
int      g_snap = 0;          // próxima série do envio inicial (ativo × tf)
bool     g_snapDone = false;
string   g_out = "";
bool     g_warned = false;

void Log(const string msg)
  {
   Print("FastFeed: ", msg);
  }

string Clean(const string s)
  {
   string r = s;
   StringReplace(r, "|", "/");
   StringReplace(r, "\n", " ");
   StringReplace(r, "\r", " ");
   return r;
  }

bool Has(const string &list[], const string s)
  {
   for(int i = 0; i < ArraySize(list); i++)
      if(list[i] == s)
         return true;
   return false;
  }

void AddSymbol(string &list[], const string s)
  {
   if(s == "" || Has(list, s) || !SymbolSelect(s, true))
      return;
   int k = ArraySize(list);
   ArrayResize(list, k + 1);
   list[k] = s;
  }

/** "*" = Observação do Mercado; "*,US500" = ela + extras; ou lista. */
void BuildSymbols()
  {
   string text = InpSymbols;
   StringReplace(text, ";", ",");
   StringReplace(text, " ", "");
   string items[];
   int n = StringSplit(text, ',', items);
   string list[];
   for(int i = 0; i < n; i++)
     {
      if(items[i] != "*")
        {
         AddSymbol(list, items[i]);
         continue;
        }
      for(int j = 0; j < SymbolsTotal(true); j++)
         AddSymbol(list, SymbolName(j, true));
     }
   if(ArraySize(list) == 0)
      AddSymbol(list, _Symbol);
   int total = ArraySize(list);
   ArrayResize(g_syms, total);
   ArrayResize(g_digits, total);
   ArrayResize(g_lastMsc, total);
   ArrayResize(g_lastBid, total);
   ArrayResize(g_lastAsk, total);
   ArrayResize(g_m1, total);
   ArrayResize(g_histTf, total);
   ArrayResize(g_histTry, total);
   ArrayResize(g_histAt, total);
   ArrayResize(g_d1Sent, total);
   for(int i = 0; i < total; i++)
     {
      g_syms[i] = list[i];
      g_digits[i] = (int)SymbolInfoInteger(list[i], SYMBOL_DIGITS);
      g_lastMsc[i] = 0;
      g_lastBid[i] = 0;
      g_lastAsk[i] = 0;
      g_m1[i] = 0;
      g_histTf[i] = -1;
      g_histTry[i] = 0;
      g_histAt[i] = 0;
      g_d1Sent[i] = false;
     }
  }

long OffsetSec()
  {
   return (long)MathRound((double)(TimeTradeServer() - TimeGMT()) / 900.0) * 900;
  }

//--- Socket local -----------------------------------------------------
void Disconnect()
  {
   if(g_sock != INVALID_HANDLE)
      SocketClose(g_sock);
   g_sock = INVALID_HANDLE;
   g_out = "";
   g_nextConnect = GetTickCount64() + 1000;
  }

bool Flush()
  {
   if(g_out == "" || g_sock == INVALID_HANDLE)
      return g_sock != INVALID_HANDLE;
   uchar data[];
   int len = StringToCharArray(g_out, data, 0, WHOLE_ARRAY, CP_UTF8) - 1;
   int sent = SocketSend(g_sock, data, len);
   if(sent != len)
     {
      Log("relay desconectado (erro " + IntegerToString(GetLastError()) + "); reconectando…");
      Disconnect();
      return false;
     }
   g_out = "";
   return true;
  }

void SymbolInfoLines()
  {
   for(int i = 0; i < ArraySize(g_syms); i++)
     {
      string s = g_syms[i];
      bool last = SymbolInfoInteger(s, SYMBOL_CHART_MODE) == SYMBOL_CHART_MODE_LAST;
      g_out += "I|" + s + "|" + IntegerToString(g_digits[i]) + "|" + (last ? "last" : "bid") + "|" +
               Clean(SymbolInfoString(s, SYMBOL_DESCRIPTION)) + "|" + Clean(SymbolInfoString(s, SYMBOL_PATH)) + "\n";
     }
  }

bool Connect()
  {
   g_sock = SocketCreate();
   if(g_sock == INVALID_HANDLE)
      return false;
   if(!SocketConnect(g_sock, InpHost, InpPort, 1000))
     {
      int err = GetLastError();
      if(!g_warned)
         Log(err == 4014 ? "endereço não liberado: Ferramentas → Opções → Expert Advisors → adicione http://" + InpHost + ":" + IntegerToString(InpPort) :
             "relay fora do ar em " + InpHost + ":" + IntegerToString(InpPort) + " (erro " + IntegerToString(err) + "); tentando de novo a cada 1 s");
      g_warned = true;
      SocketClose(g_sock);
      g_sock = INVALID_HANDLE;
      g_nextConnect = GetTickCount64() + 1000;
      return false;
     }
   g_warned = false;
   Log("conectado ao relay " + InpHost + ":" + IntegerToString(InpPort) + " | " + IntegerToString(ArraySize(g_syms)) + " ativos");
   g_out = "O|" + IntegerToString(OffsetSec()) + "\n";
   SymbolInfoLines();
   // Yesterday's close first: the app's daily change needs it right away
   for(int i = 0; i < ArraySize(g_syms); i++)
      g_d1Sent[i] = false;
   DailyStep();
   // Reenvia as velas: o relay pode ter reiniciado
   g_snap = 0;
   g_snapDone = false;
   for(int i = 0; i < ArraySize(g_syms); i++)
     {
      g_lastMsc[i] = 0;
      g_m1[i] = 0;
     }
   return Flush();
  }

//--- Ativos pedidos pelo app (relay → "W|SYMBOL") -------------------------
string InfoLine(const int i)
  {
   string s = g_syms[i];
   bool last = SymbolInfoInteger(s, SYMBOL_CHART_MODE) == SYMBOL_CHART_MODE_LAST;
   return "I|" + s + "|" + IntegerToString(g_digits[i]) + "|" + (last ? "last" : "bid") + "|" +
          Clean(SymbolInfoString(s, SYMBOL_DESCRIPTION)) + "|" + Clean(SymbolInfoString(s, SYMBOL_PATH)) + "\n";
  }

void AddLive(const string s)
  {
   if(s == "" || Has(g_syms, s))
      return;
   int k = ArraySize(g_syms);
   if(k >= InpMaxSymbols || !SymbolSelect(s, true))
     {
      g_out += "X|" + s + "\n";
      return;
     }
   ArrayResize(g_syms, k + 1);
   ArrayResize(g_digits, k + 1);
   ArrayResize(g_lastMsc, k + 1);
   ArrayResize(g_lastBid, k + 1);
   ArrayResize(g_lastAsk, k + 1);
   ArrayResize(g_m1, k + 1);
   ArrayResize(g_histTf, k + 1);
   ArrayResize(g_histTry, k + 1);
   ArrayResize(g_histAt, k + 1);
   ArrayResize(g_d1Sent, k + 1);
   g_d1Sent[k] = false;
   g_syms[k] = s;
   g_digits[k] = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
   g_lastMsc[k] = 0;
   g_lastBid[k] = 0;
   g_lastAsk[k] = 0;
   g_m1[k] = 0;
   g_histTf[k] = 0;
   g_histTry[k] = 0;
   g_histAt[k] = 0;
   g_out += InfoLine(k);
   Log("app pediu " + s + " (" + IntegerToString(k + 1) + " ativos)");
  }

/** Pedidos do relay: "W|SYMBOL" = enviar este ativo também. */
void ReadCommands()
  {
   if(g_sock == INVALID_HANDLE)
      return;
   uint n = SocketIsReadable(g_sock);
   if(n == 0)
      return;
   uchar buf[];
   int got = SocketRead(g_sock, buf, n, 10);
   if(got <= 0)
      return;
   g_in += CharArrayToString(buf, 0, got, CP_UTF8);
   int nl = StringFind(g_in, "\n");
   while(nl >= 0)
     {
      string line = StringSubstr(g_in, 0, nl);
      g_in = StringSubstr(g_in, nl + 1);
      StringTrimRight(line);
      if(StringSubstr(line, 0, 2) == "W|")
         AddLive(StringSubstr(line, 2));
      nl = StringFind(g_in, "\n");
     }
  }

/** Histórico dos ativos pedidos, aos poucos (o MT5 pode ainda estar baixando). */
void HistoryStep()
  {
   ulong start = GetTickCount64();
   for(int i = 0; i < ArraySize(g_syms) && GetTickCount64() - start < 25; i++)
     {
      while(g_histTf[i] >= 0 && GetTickCount64() >= g_histAt[i] && GetTickCount64() - start < 25)
        {
         int tf = g_histTf[i];
         if(Bars(g_syms[i], TFS[tf]) <= 0 && g_histTry[i] < 20)
           {
            g_histTry[i]++;
            g_histAt[i] = GetTickCount64() + 500;
            break;
           }
         BarLines(i, tf, InpHistoryBars);
         g_histTry[i] = 0;
         g_histTf[i] = tf + 1 < TF_COUNT ? tf + 1 : -1;
         if(!Flush())
            return;
        }
     }
  }

/** Last daily candles of each symbol as soon as the MT5 has them. */
void DailyStep()
  {
   for(int i = 0; i < ArraySize(g_syms); i++)
      if(!g_d1Sent[i] && Bars(g_syms[i], PERIOD_D1) > 1)
        {
         BarLines(i, D1_INDEX, 3);
         g_d1Sent[i] = true;
        }
  }

//--- Velas ---------------------------------------------------------------
void BarLines(const int sym, const int tf, const int count)
  {
   MqlRates r[];
   int n = CopyRates(g_syms[sym], TFS[tf], 0, count, r);
   int d = g_digits[sym];
   for(int k = 0; k < n; k++)
      g_out += "B|" + g_syms[sym] + "|" + TF_NAMES[tf] + "|" + IntegerToString((long)r[k].time) + "|" +
               DoubleToString(r[k].open, d) + "|" + DoubleToString(r[k].high, d) + "|" +
               DoubleToString(r[k].low, d) + "|" + DoubleToString(r[k].close, d) + "|" +
               IntegerToString(r[k].tick_volume) + "|" + IntegerToString(r[k].real_volume) + "|" +
               IntegerToString(r[k].spread) + "\n";
  }

/** Envio inicial das velas, em pedaços de até ~25 ms por ciclo (os ticks vêm primeiro). */
void SnapshotStep()
  {
   ulong start = GetTickCount64();
   int total = ArraySize(g_syms) * TF_COUNT;
   while(g_snap < total && GetTickCount64() - start < 25)
     {
      int sym = g_snap / TF_COUNT;
      int tf = g_snap % TF_COUNT;
      if(Bars(g_syms[sym], TFS[tf]) > 0)
         BarLines(sym, tf, InpHistoryBars);
      g_snap++;
      if(!Flush())
         return;
     }
   if(g_snap >= total && !g_snapDone)
     {
      g_snapDone = true;
      Log("velas iniciais enviadas (" + IntegerToString(total) + " séries)");
     }
  }

//--- Ciclo -----------------------------------------------------------------
void Poll()
  {
   if(g_sock == INVALID_HANDLE)
     {
      if(GetTickCount64() < g_nextConnect || !Connect())
         return;
     }
   for(int i = 0; i < ArraySize(g_syms); i++)
     {
      MqlTick t;
      if(!SymbolInfoTick(g_syms[i], t))
         continue;
      if(t.time_msc == g_lastMsc[i] && t.bid == g_lastBid[i] && t.ask == g_lastAsk[i])
         continue;
      g_lastMsc[i] = t.time_msc;
      g_lastBid[i] = t.bid;
      g_lastAsk[i] = t.ask;
      int d = g_digits[i];
      double vol = t.volume_real > 0 ? t.volume_real : (double)t.volume;
      g_out += "T|" + g_syms[i] + "|" + IntegerToString(t.time_msc) + "|" + DoubleToString(t.bid, d) + "|" +
               DoubleToString(t.ask, d) + "|" + DoubleToString(t.last, d) + "|" +
               DoubleToString(vol, 2) + "|" + IntegerToString(t.flags) + "\n";
      // Nova M1: confirma a vela que fechou e a nova, em todos os tempos gráficos
      datetime m1 = (datetime)(t.time_msc / 1000 / 60 * 60);
      if(g_snapDone && m1 != g_m1[i])
        {
         if(g_m1[i] != 0)
            for(int tf = 0; tf < TF_COUNT; tf++)
               BarLines(i, tf, 2);
         g_m1[i] = m1;
        }
     }
   ulong now = GetTickCount64();
   if(now - g_lastBeat >= 1000)
     {
      g_out += "O|" + IntegerToString(OffsetSec()) + "\n";
      g_lastBeat = now;
     }
   if(!Flush())
      return;
   ReadCommands();
   if(now - g_d1Check >= 2000)
     {
      DailyStep();
      g_d1Check = now;
     }
   // What the app is waiting for first, then the start-up history
   HistoryStep();
   if(!g_snapDone)
      SnapshotStep();
  }

int OnInit()
  {
   BuildSymbols();
   EventSetMillisecondTimer(MathMax(1, InpTimerMs));
   Log(StringFormat("v1.12 | %d ativos | a cada %d ms | relay %s:%d", ArraySize(g_syms), InpTimerMs, InpHost, InpPort));
   Poll();
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Disconnect();
  }

void OnTimer()
  {
   Poll();
  }

void OnTick()
  {
   Poll();
  }
//+------------------------------------------------------------------+
