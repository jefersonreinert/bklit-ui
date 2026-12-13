//+------------------------------------------------------------------+
//| CasaBrasaTickHistory 2.30 — read-only. Dumps the broker's whole   |
//| tick history of every symbol listed in                            |
//| Common\Files\CasaBrasa\ticks\queue.txt (one per line), month by   |
//| month, newest first, to ticks\<SYM>\YYYY-MM.bin (time_msc broker  |
//| time, bid, ask: 24 bytes per tick) + YYYY-MM.done. The tick-store |
//| service on the server loads them into the database and deletes    |
//| the .bin. 2.10: each month is posted straight to the database     |
//| (tick-store /ingest, WebRequest); the file stays only as fallback |
//| when WebRequest is not allowed. A symbol ends after               |
//| InpEmptyMonths empty months                                       |
//| (ticks\<SYM>\FINISHED). No trading.                               |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "2.30"
#property strict

input int InpEmptyMonths = 3;    // empty months in a row = start of history
input int InpMaxPending  = 4;    // wait while this many .bin wait for the server
input int InpStopYear    = 2000;
input bool   InpDirect   = true;                               // post to the database (else files only)
input string InpUrl      = "http://127.0.0.1:8795/ingest";     // tick-store (needs 127.0.0.1 in WebRequest list)
input int    InpChunk    = 200000;                             // ticks per request
input int    InpWorker   = 0;                                  // 2.20: this EA takes queue lines i % InpWorkers == InpWorker
input int    InpWorkers  = 1;                                  // EAs sharing the queue (one per chart)
input int    InpUpdateHours = 24;                              // 2.30: finished symbols get their new ticks this often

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
   int line = -1;
   while(!FileIsEnding(h))
   {
      string s = FileReadString(h);
      StringTrimLeft(s); StringTrimRight(s);
      if(s == "" || StringGetCharacter(s, 0) == '#') continue;
      line++;
      if(InpWorkers > 1 && line % InpWorkers != InpWorker) continue;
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

datetime ReadTime(string path)
{
   int h = FileOpen(path, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE) return 0;
   string v = FileReadString(h);
   FileClose(h);
   return (datetime)StringToInteger(v);
}

void FinishSymbol()
{
   WriteText(Dir(g_sym) + "FINISHED", Tag(NextMonth(g_month)));
   WriteText(Dir(g_sym) + "LAST", IntegerToString((long)TimeTradeServer()));
   PrintFormat("[TickHistory] %s: fim (historico desde %s)", g_sym, Tag(NextMonth(g_month)));
   if(!g_wasSelected) SymbolSelect(g_sym, false);
   g_sym = "";
}

// Ticks of [from, to) in day chunks; -1 = server not ready
long DumpMonth(datetime from, datetime to, int h) { return DumpRange(g_sym, from, to, h); }

long DumpRange(string sym, datetime from, datetime to, int h)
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
         n = CopyTicksRange(sym, ticks, COPY_TICKS_ALL, (ulong)day * 1000, (ulong)end * 1000 - 1);
         if(n < 0) Sleep(2000);
      }
      if(n < 0)
      {
         PrintFormat("[TickHistory] %s %s: erro %d", sym, TimeToString(day, TIME_DATE), GetLastError());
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

bool g_directOk = true;   // false after WebRequest is refused (4014)

// Posts the month file in chunks; true = all stored (then the file goes)
bool SendMonth(string tag)
{
   if(!InpDirect || !g_directOk) return false;
   string path = Dir(g_sym) + tag + ".bin";
   int h = FileOpen(path, FILE_READ | FILE_BIN | FILE_COMMON);
   if(h == INVALID_HANDLE) return false;
   long size = (long)FileSize(h);
   int recBytes = 24;
   int part = 0;
   bool ok = true;
   uchar data[], result[];
   string resHeaders;
   for(long pos = 0; pos < size || (size == 0 && part == 0); part++)
   {
      int n = (int)MathMin((long)InpChunk * recBytes, size - pos);
      ArrayResize(data, n);
      if(n > 0) FileReadArray(h, data, 0, n);
      string url = StringFormat("%s?s=%s&m=%s&part=%d", InpUrl, g_sym, tag, part);
      ResetLastError();
      int code = WebRequest("POST", url, "Content-Type: application/octet-stream\r\n", 60000, data, result, resHeaders);
      if(code != 200)
      {
         int err = GetLastError();
         PrintFormat("[TickHistory] envio direto %s %s parte %d falhou: http %d erro %d", g_sym, tag, part, code, err);
         if(err == 4014) g_directOk = false;   // not allowed: use files from now on
         ok = false;
         break;
      }
      pos += n;
      if(size == 0) break;
   }
   FileClose(h);
   if(ok) FileDelete(path, FILE_COMMON);
   return ok;
}

int OnInit()
{
   EventSetTimer(2);
   PrintFormat("[TickHistory] 2.30 worker %d/%d, atualiza a cada %d h", InpWorker, InpWorkers, InpUpdateHours);
   Print("[TickHistory] 2.10 pronto (fila ticks\\queue.txt, envio direto ao banco)");
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason) { EventKillTimer(); }

// Daily update: a finished symbol whose LAST is older than InpUpdateHours
string NextUpdate()
{
   int h = FileOpen(ROOT + "queue.txt", FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE) return "";
   string found = "";
   int line = -1;
   datetime limit = TimeTradeServer() - InpUpdateHours * 3600;
   while(!FileIsEnding(h))
   {
      string s = FileReadString(h);
      StringTrimLeft(s); StringTrimRight(s);
      if(s == "" || StringGetCharacter(s, 0) == '#') continue;
      line++;
      if(InpWorkers > 1 && line % InpWorkers != InpWorker) continue;
      if(!FileIsExist(Dir(s) + "FINISHED", FILE_COMMON)) continue;
      datetime last = ReadTime(Dir(s) + "LAST");
      if(last > 0 && last >= limit) continue;
      if(!SymbolInfoInteger(s, SYMBOL_EXIST)) continue;
      found = s;
      break;
   }
   FileClose(h);
   return found;
}

// New ticks of a finished symbol since LAST (1 h overlap; the server
// skips what it already has) → ticks\<SYM>\uYYYYMMDDHHMM.bin + .done
void UpdateSymbol(string s)
{
   if(Pending(s) >= InpMaxPending) return;
   bool was = (bool)SymbolInfoInteger(s, SYMBOL_SELECT);
   if(!was) SymbolSelect(s, true);
   datetime now = TimeTradeServer();
   datetime last = ReadTime(Dir(s) + "LAST");
   datetime from = last > 0 ? last - 3600 : now - 86400 * 7;
   MqlDateTime d; TimeToStruct(now, d);
   string tag = StringFormat("u%04d%02d%02d%02d%02d", d.year, d.mon, d.day, d.hour, d.min);
   int h = FileOpen(Dir(s) + tag + ".bin", FILE_WRITE | FILE_BIN | FILE_COMMON);
   if(h == INVALID_HANDLE) { if(!was) SymbolSelect(s, false); return; }
   long n = DumpRange(s, from, now, h);
   FileClose(h);
   if(n >= 0)
   {
      WriteText(Dir(s) + tag + ".done", IntegerToString(n));
      WriteText(Dir(s) + "LAST", IntegerToString((long)now));
      PrintFormat("[TickHistory] atualizado %s: %I64d ticks novos", s, n);
   }
   if(!was) SymbolSelect(s, false);
}

void OnTimer()
{
   EventKillTimer();               // one month per call, no overlap
   // The server writes PAUSE while its disk is low (mt5b-tick-cache-clean)
   if(FileIsExist(ROOT + "PAUSE", FILE_COMMON)) { EventSetTimer(60); return; }
   if(g_sym == "")
   {
      // Finished symbols first get their new ticks (once a day), then
      // the history of the next symbol of the queue
      string u = NextUpdate();
      if(u != "") { UpdateSymbol(u); EventSetTimer(1); return; }
      string s = NextSymbol();
      if(s == "") { EventSetTimer(60); return; }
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
   // Straight to the database; if the server is down, try the month again
   // later (same chunks = same dedup tokens, nothing doubles); if
   // WebRequest is not allowed, the file goes to the service instead
   if(!SendMonth(tag) && g_directOk && InpDirect) { EventSetTimer(30); return; }
   WriteText(Dir(g_sym) + tag + ".done", IntegerToString(n));
   PrintFormat("[TickHistory] %s %s: %I64d ticks", g_sym, tag, n);
   g_empty = n == 0 ? g_empty + 1 : 0;
   g_month = PrevMonth(g_month);
   EventSetTimer(1);
}
