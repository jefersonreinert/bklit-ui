//+------------------------------------------------------------------+
//| CasaBrasaTickFeed.mq5                                            |
//| ONLY ticks, as fast as the MT5 gives them: every symbol of the   |
//| Market Watch (the app's requests land there too) goes to the     |
//| local relay the moment its bid/ask changes. Nothing heavy runs   |
//| here, so a tick never waits behind a history download (that is  |
//| CasaBrasaFastFeed's job).                                        |
//| Read only: never sends orders.                                   |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "1.01"
#property strict
#property description "Ticks only, in real time, to the local relay. Never trades."

input string InpHost    = "127.0.0.1"; // Relay (host)
input int    InpPort    = 8787;        // Relay (TCP port)
input int    InpTimerMs = 10;          // Tick check (ms)

string g_syms[];
int    g_digits[];
long   g_lastMsc[];
double g_lastBid[];
double g_lastAsk[];
bool     g_selected[];   // still in Market Watch
int    g_sock = INVALID_HANDLE;
ulong  g_nextConnect = 0;
ulong  g_lastBeat = 0;
ulong  g_lastList = 0;
string g_out = "";

string Clean(const string s)
  {
   string r = s;
   StringReplace(r, "|", "/");
   StringReplace(r, "\n", " ");
   StringReplace(r, "\r", " ");
   return r;
  }

long OffsetSec()
  {
   return (long)MathRound((double)(TimeTradeServer() - TimeGMT()) / 900.0) * 900;
  }

string InfoLine(const int i)
  {
   string s = g_syms[i];
   bool last = SymbolInfoInteger(s, SYMBOL_CHART_MODE) == SYMBOL_CHART_MODE_LAST;
   return "I|" + s + "|" + IntegerToString(g_digits[i]) + "|" + (last ? "last" : "bid") + "|" +
          Clean(SymbolInfoString(s, SYMBOL_DESCRIPTION)) + "|" + Clean(SymbolInfoString(s, SYMBOL_PATH)) + "\n";
  }

int Find(const string s)
  {
   for(int i = 0; i < ArraySize(g_syms); i++)
      if(g_syms[i] == s)
         return i;
   return -1;
  }

/** Market Watch → list (new symbols announced to the relay). */
void RefreshList()
  {
   int total = SymbolsTotal(true);
   for(int j = 0; j < total; j++)
     {
      string s = SymbolName(j, true);
      if(Find(s) >= 0)
         continue;
      int k = ArraySize(g_syms);
      ArrayResize(g_syms, k + 1);
      ArrayResize(g_digits, k + 1);
      ArrayResize(g_lastMsc, k + 1);
      ArrayResize(g_lastBid, k + 1);
      ArrayResize(g_lastAsk, k + 1);
      ArrayResize(g_selected, k + 1);
      g_selected[k] = true;
      g_syms[k] = s;
      g_digits[k] = (int)SymbolInfoInteger(s, SYMBOL_DIGITS);
      g_lastMsc[k] = 0;
      g_lastBid[k] = 0;
      g_lastAsk[k] = 0;
      if(g_sock != INVALID_HANDLE)
         g_out += InfoLine(k);
     }
  }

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
   if(SocketSend(g_sock, data, len) != len)
     {
      Print("TickFeed: relay disconnected (", GetLastError(), "); reconnecting");
      Disconnect();
      return false;
     }
   g_out = "";
   return true;
  }

bool Connect()
  {
   g_sock = SocketCreate();
   if(g_sock == INVALID_HANDLE)
      return false;
   if(!SocketConnect(g_sock, InpHost, InpPort, 1000))
     {
      SocketClose(g_sock);
      g_sock = INVALID_HANDLE;
      g_nextConnect = GetTickCount64() + 1000;
      return false;
     }
   // "R|ticks": the relay sends its requests to the other EA
   g_out = "R|ticks\nO|" + IntegerToString(OffsetSec()) + "\n";
   for(int i = 0; i < ArraySize(g_syms); i++)
     {
      g_out += InfoLine(i);
      g_lastMsc[i] = 0;
     }
   Print("TickFeed: connected to the relay | ", ArraySize(g_syms), " symbols");
   return Flush();
  }

void Poll()
  {
   if(g_sock == INVALID_HANDLE && (GetTickCount64() < g_nextConnect || !Connect()))
      return;
   ulong now = GetTickCount64();
   if(now - g_lastList >= 1000)
     {
      RefreshList();
      for(int i = 0; i < ArraySize(g_syms); i++)
         g_selected[i] = (bool)SymbolInfoInteger(g_syms[i], SYMBOL_SELECT);
      g_lastList = now;
     }
   for(int i = 0; i < ArraySize(g_syms); i++)
     {
      // Taken out of Market Watch (relay "U|" via the candle EA): skip
      if(!g_selected[i])
         continue;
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
     }
   if(now - g_lastBeat >= 1000)
     {
      g_out += "O|" + IntegerToString(OffsetSec()) + "\n";
      g_lastBeat = now;
     }
   Flush();
  }

int OnInit()
  {
   RefreshList();
   EventSetMillisecondTimer(MathMax(1, InpTimerMs));
   Print("TickFeed: v1.01 | ", ArraySize(g_syms), " symbols | every ", InpTimerMs, " ms | relay ", InpHost, ":", InpPort);
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Disconnect();
  }

void OnTimer() { Poll(); }
void OnTick()  { Poll(); }
//+------------------------------------------------------------------+
