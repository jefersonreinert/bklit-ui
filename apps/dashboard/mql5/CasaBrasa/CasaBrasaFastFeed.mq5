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
#property version   "1.32"
#property strict
#property description "Ticks de todos os ativos em tempo real para o relay local (WebSocket)."
#property description "Só lê preços: nunca envia ordens."

input string InpHost        = "127.0.0.1"; // Relay (host)
input int    InpPort        = 8787;        // Relay (porta TCP)
input string InpSymbols     = "*";         // Ativos: * = Observação do Mercado (+ extras: *,US500)
input int    InpHistoryBars = 2000;        // Velas enviadas por tempo gráfico ao conectar
input int    InpTimerMs     = 10;          // Verificação dos ticks (ms)
input int    InpMaxSymbols  = 400;         // Máximo de ativos (pedidos pelo app incluídos)
input bool   InpSendTicks   = true;        // Enviar ticks (false: só velas; ticks pelo CasaBrasaTickFeed)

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
bool     g_d1Sent[];
// History asked by the relay when a chart opens ("H|SYMBOL|TF")
int      g_reqSym[];
int      g_reqTf[];
int      g_reqTry[];
ulong    g_reqAt[];     // pedidos do relay ainda sem fim de linha
// Series a chart in the app opened (sym × tf), newest last: only these get
// their closed/new candle each minute (all 21 tfs × every symbol made the
// terminal build thousands of series and its ticks fell minutes behind)
#define MAX_ACTIVE 150
int      g_actSym[];
int      g_actTf[];
int      g_sock = INVALID_HANDLE;
ulong    g_nextConnect = 0;
ulong    g_lastBeat = 0;
int      g_snap = 0;          // próxima série do envio inicial (ativo × tf)
bool     g_snapDone = true;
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
   if(s == "" || Has(list, s) || (!SymbolSelect(s, true) && !SymbolInfoInteger(s, SYMBOL_SELECT)))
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
   // No start-up history any more: the relay asks for the series a chart
   // opens ("H|SYM|TF"), so ticks never wait behind millions of candles
   g_snapDone = true;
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
   if(k >= InpMaxSymbols || (!SymbolSelect(s, true) && !SymbolInfoInteger(s, SYMBOL_SELECT)))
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
   g_histTf[k] = -1;
   g_histTry[k] = 0;
   g_histAt[k] = 0;
   g_out += InfoLine(k);
   Log("app pediu " + s + " (" + IntegerToString(k + 1) + " ativos)");
  }

/** "U|SYMBOL": tirar da Observação do Mercado (menos carga no terminal).
 *  Sai da lista do EA no próximo reinício do MT5. */
void RemoveLive(const string s)
  {
   if(s == "")
      return;
   if(SymbolSelect(s, false))
      Log("app removeu " + s);
   else
      Log("não consegui remover " + s + " (" + IntegerToString(GetLastError()) + ")");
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
   int asked = 0;
   g_in += CharArrayToString(buf, 0, got, CP_UTF8);
   int nl = StringFind(g_in, "\n");
   while(nl >= 0)
     {
      string line = StringSubstr(g_in, 0, nl);
      g_in = StringSubstr(g_in, nl + 1);
      StringTrimRight(line);
      if(StringSubstr(line, 0, 2) == "W|")
        {
         AddLive(StringSubstr(line, 2));
         asked++;
        }
      else if(StringSubstr(line, 0, 2) == "H|")
         Request(line);
      else if(StringSubstr(line, 0, 2) == "U|")
         RemoveLive(StringSubstr(line, 2));
      else if(StringSubstr(line, 0, 2) == "A|")
         Watching(line);
      nl = StringFind(g_in, "\n");
     }
   if(asked > 1)
      Log(IntegerToString(asked) + " pedidos do app recebidos (" + IntegerToString(ArraySize(g_syms)) + " ativos)");
  }

int SymIndex(const string s)
  {
   for(int i = 0; i < ArraySize(g_syms); i++)
      if(g_syms[i] == s)
         return i;
   return -1;
  }

/** Remember a series the app watches (moves to the end; oldest dropped). */
void Activate(const int sym, const int tf)
  {
   int n = ArraySize(g_actSym);
   for(int q = 0; q < n; q++)
      if(g_actSym[q] == sym && g_actTf[q] == tf)
        {
         for(int k = q; k < n - 1; k++)
           {
            g_actSym[k] = g_actSym[k + 1];
            g_actTf[k] = g_actTf[k + 1];
           }
         g_actSym[n - 1] = sym;
         g_actTf[n - 1] = tf;
         return;
        }
   if(n >= MAX_ACTIVE)
     {
      for(int k = 0; k < n - 1; k++)
        {
         g_actSym[k] = g_actSym[k + 1];
         g_actTf[k] = g_actTf[k + 1];
        }
      n--;
     }
   ArrayResize(g_actSym, n + 1);
   ArrayResize(g_actTf, n + 1);
   g_actSym[n] = sym;
   g_actTf[n] = tf;
  }

/** New minute: closed + new candle of the daily and of the watched series. */
void MinuteLines(const int sym)
  {
   BarLines(sym, D1_INDEX, 2);
   for(int q = 0; q < ArraySize(g_actSym); q++)
      if(g_actSym[q] == sym && g_actTf[q] != D1_INDEX)
         BarLines(sym, g_actTf[q], 2);
  }

/** "A|SYMBOL|TF": a chart shows this series (no history needed). */
void Watching(const string line)
  {
   string f[];
   if(StringSplit(line, '|', f) < 3)
      return;
   int i = SymIndex(f[1]);
   if(i < 0)
      return;
   for(int t = 0; t < TF_COUNT; t++)
      if(TF_NAMES[t] == f[2])
        {
         Activate(i, t);
         return;
        }
  }

/** "H|SYMBOL|TF": a chart in the app opened this series. */
void Request(const string line)
  {
   string f[];
   if(StringSplit(line, '|', f) < 3)
      return;
   int i = SymIndex(f[1]);
   if(i < 0)
     {
      AddLive(f[1]);
      i = SymIndex(f[1]);
      if(i < 0)
         return;
     }
   int tf = -1;
   for(int t = 0; t < TF_COUNT; t++)
      if(TF_NAMES[t] == f[2])
         tf = t;
   if(tf < 0)
      return;
   Activate(i, tf);
   for(int q = 0; q < ArraySize(g_reqSym); q++)
      if(g_reqSym[q] == i && g_reqTf[q] == tf)
         return;
   int k = ArraySize(g_reqSym);
   ArrayResize(g_reqSym, k + 1);
   ArrayResize(g_reqTf, k + 1);
   ArrayResize(g_reqTry, k + 1);
   ArrayResize(g_reqAt, k + 1);
   g_reqSym[k] = i;
   g_reqTf[k] = tf;
   g_reqTry[k] = 0;
   g_reqAt[k] = 0;
  }

void DropRequest(const int q)
  {
   int last = ArraySize(g_reqSym) - 1;
   g_reqSym[q] = g_reqSym[last];
   g_reqTf[q] = g_reqTf[last];
   g_reqTry[q] = g_reqTry[last];
   g_reqAt[q] = g_reqAt[last];
   ArrayResize(g_reqSym, last);
   ArrayResize(g_reqTf, last);
   ArrayResize(g_reqTry, last);
   ArrayResize(g_reqAt, last);
  }

/** Series asked by the app's charts, one at a time (the MT5 may still be loading them). */
void RequestStep()
  {
   ulong start = GetTickCount64();
   for(int q = 0; q < ArraySize(g_reqSym) && GetTickCount64() - start < 25; )
     {
      if(GetTickCount64() < g_reqAt[q])
        {
         q++;
         continue;
        }
      int i = g_reqSym[q];
      int tf = g_reqTf[q];
      if(Bars(g_syms[i], TFS[tf]) <= 0 && g_reqTry[q] < 40)
        {
         g_reqTry[q]++;
         g_reqAt[q] = GetTickCount64() + 500;
         q++;
         continue;
        }
      BarLines(i, tf, InpHistoryBars);
      DropRequest(q);
      if(!Flush())
         return;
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
   // Small pieces: MQL5 string += gets slow on big strings (a 2,000-candle
   // block took seconds); sent every 200 lines instead
   string part = "";
   for(int k = 0; k < n; k++)
     {
      part += "B|" + g_syms[sym] + "|" + TF_NAMES[tf] + "|" + IntegerToString((long)r[k].time) + "|" +
              DoubleToString(r[k].open, d) + "|" + DoubleToString(r[k].high, d) + "|" +
              DoubleToString(r[k].low, d) + "|" + DoubleToString(r[k].close, d) + "|" +
              IntegerToString(r[k].tick_volume) + "|" + IntegerToString(r[k].real_volume) + "|" +
              IntegerToString(r[k].spread) + "\n";
      if((k + 1) % 200 == 0 || k == n - 1)
        {
         g_out += part;
         part = "";
         if(n > 200 && !Flush())
            return;
        }
     }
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
      if(InpSendTicks)
         g_out += "T|" + g_syms[i] + "|" + IntegerToString(t.time_msc) + "|" + DoubleToString(t.bid, d) + "|" +
               DoubleToString(t.ask, d) + "|" + DoubleToString(t.last, d) + "|" +
               DoubleToString(vol, 2) + "|" + IntegerToString(t.flags) + "\n";
      // Nova M1: confirma a vela que fechou e a nova (D1 + séries abertas no app)
      datetime m1 = (datetime)(t.time_msc / 1000 / 60 * 60);
      if(g_snapDone && m1 != g_m1[i])
        {
         if(g_m1[i] != 0)
            MinuteLines(i);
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
   // What the app's charts are waiting for
   RequestStep();
   HistoryStep();
   if(!g_snapDone)
      SnapshotStep();
  }

int OnInit()
  {
   BuildSymbols();
   EventSetMillisecondTimer(MathMax(1, InpTimerMs));
   Log(StringFormat("v1.32 | %d ativos | a cada %d ms | relay %s:%d", ArraySize(g_syms), InpTimerMs, InpHost, InpPort));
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
