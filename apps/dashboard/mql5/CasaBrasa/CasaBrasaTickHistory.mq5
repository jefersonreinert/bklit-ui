//+------------------------------------------------------------------+
//| CasaBrasaTickHistory 2.00 — read-only. Dumps the broker's whole   |
//| tick history of every symbol listed in                            |
//| Common\Files\CasaBrasa\ticks\queue.txt (one per line), month by   |
//| month, newest first, to ticks\<SYM>\YYYY-MM.bin (time_msc broker  |
//| time, bid, ask: 24 bytes per tick) + YYYY-MM.done. The tick-store |
//| service on the server loads them into the database and deletes    |
//| the .bin. A symbol ends after InpEmptyMonths empty months         |
//| (ticks\<SYM>\FINISHED). No trading.                               |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "2.00"
#property strict

input int InpEmptyMonths = 3;    // empty months in a row = start of history
input int InpMaxPending  = 4;    // wait while this many .bin wait for the server
input int InpStopYear    = 2000;

const string ROOT = "CasaBrasa\\ticks\\";

string   g_sym = "";       // symbol being dumped
bool     g_wasSelected;    // already in Market Watch before us
datetime g_month;
int      g_empty;

datetime MonthStart(datetime t)
{
   MqlDateTime d; TimeToStruct(t, d);
   d.day = 1; d.hour = 0; d.min = 0; d.sec = 0;
   return StructToTime(d);
}
datetime PrevMonth(datetime t)
{
   MqlDateTime d; TimeToStruct(t, d);
   d.mon--; if(d.mon < 1) { d.mon = 12; d.year--; }
   return StructToTime(d);
}
datetime NextMonth(datetime t)
{
   MqlDateTime d; TimeToStruct(t, d);
   d.mon++; if(d.mon > 12) { d.mon = 1; d.year++; }
   return StructToTime(d);
}
string Tag(datetime t)
{
   MqlDateTime d; TimeToStruct(t, d);
   return StringFormat("%04d-%02d", d.year, d.mon);
}
string Dir(string sym) { return ROOT + sym + "\\"; }

void WriteText(string path, string text)
{
   int h = FileOpen(path, FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h != INVALID_HANDLE) { FileWriteString(h, text); FileClose(h); }
}

// .bin files of the symbol still waiting for the server
int Pending(string sym)
{
   string name;
   int n = 0;
   long h = FileFindFirst(Dir(sym) + "*.bin", name, FILE_COMMON);
   if(h == INVALID_HANDLE) return 0;
   do { n++; } while(FileFindNext(h, name));
   FileFindClose(h);
   return n;
}

// Next symbol of the queue without FINISHED ("" = nothing to do)
string NextSymbol()
{
   int h = FileOpen(ROOT + "queue.txt", FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE) return "";
   string found = "";
   while(!FileIsEnding(h))
   {
      string s = FileReadString(h);
      StringTrimLeft(s); StringTrimRight(s);
      if(s == "" || StringGetCharacter(s, 0) == '#') continue;
      if(FileIsExist(Dir(s) + "FINISHED", FILE_COMMON)) continue;
      if(!SymbolInfoInteger(s, SYMBOL_EXIST)) continue;
      found = s;
      break;
   }
   FileClose(h);
   return found;
}

bool StartSymbol(string s)
{
   g_sym = s;
   g_wasSelected = (bool)SymbolInfoInteger(s, SYMBOL_SELECT);
   if(!g_wasSelected) SymbolSelect(s, true);
   g_month = MonthStart(TimeTradeServer());
   while(FileIsExist(Dir(s) + Tag(g_month) + ".done", FILE_COMMON))
      g_month = PrevMonth(g_month);
   g_empty = 0;
   PrintFormat("[TickHistory] %s: comecando em %s", s, Tag(g_month));
   return true;
}

void FinishSymbol()
{
   WriteText(Dir(g_sym) + "FINISHED", Tag(NextMonth(g_month)));
   PrintFormat("[TickHistory] %s: fim (historico desde %s)", g_sym, Tag(NextMonth(g_month)));
   if(!g_wasSelected) SymbolSelect(g_sym, false);
   g_sym = "";
}

// Ticks of [from, to) in day chunks; -1 = server not ready
long DumpMonth(datetime from, datetime to, int h)
{
   long total = 0;
   MqlTick ticks[];
   for(datetime day = from; day < to; day += 86400)
   {
      datetime end = MathMin(day + 86400, to);
      int n = -1;
      for(int tries = 0; tries < 5 && n < 0; tries++)
      {
         ResetLastError();
         n = CopyTicksRange(g_sym, ticks, COPY_TICKS_ALL, (ulong)day * 1000, (ulong)end * 1000 - 1);
         if(n < 0) Sleep(2000);
      }
      if(n < 0)
      {
         PrintFormat("[TickHistory] %s %s: erro %d", g_sym, TimeToString(day, TIME_DATE), GetLastError());
         return -1;
      }
      for(int i = 0; i < n; i++)
      {
         FileWriteLong(h, ticks[i].time_msc);
         FileWriteDouble(h, ticks[i].bid);
         FileWriteDouble(h, ticks[i].ask);
      }
      total += n;
      if(IsStopped()) return -1;
   }
   return total;
}

long DumpToFile(string tag)
{
   int h = FileOpen(Dir(g_sym) + tag + ".bin", FILE_WRITE | FILE_BIN | FILE_COMMON);
   if(h == INVALID_HANDLE) return -1;
   long n = DumpMonth(g_month, MathMin(NextMonth(g_month), TimeTradeServer()), h);
   FileClose(h);
   return n;
}

int OnInit()
{
   EventSetTimer(2);
   Print("[TickHistory] 2.00 pronto (fila ticks\\queue.txt)");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
{
   EventKillTimer();               // one month per call, no overlap
   if(g_sym == "")
   {
      string s = NextSymbol();
      if(s == "") { EventSetTimer(30); return; }   // queue done: look again later
      StartSymbol(s);
   }
   MqlDateTime d; TimeToStruct(g_month, d);
   if(g_empty >= InpEmptyMonths || d.year < InpStopYear)
   {
      FinishSymbol();
      EventSetTimer(1);
      return;
   }
   if(Pending(g_sym) >= InpMaxPending) { EventSetTimer(5); return; }
   string tag = Tag(g_month);
   long n = DumpToFile(tag);
   if(n == 0)
   {
      Sleep(5000);                 // the server may still be sending it
      n = DumpToFile(tag);
   }
   if(n < 0) { EventSetTimer(10); return; }
   WriteText(Dir(g_sym) + tag + ".done", IntegerToString(n));
   PrintFormat("[TickHistory] %s %s: %I64d ticks", g_sym, tag, n);
   g_empty = n == 0 ? g_empty + 1 : 0;
   g_month = PrevMonth(g_month);
   EventSetTimer(1);
}
