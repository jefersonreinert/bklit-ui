//+------------------------------------------------------------------+
//| CasaBrasaSymbolScan.mq5                                          |
//| Lists EVERY symbol of the broker with the fields that identify   |
//| the real asset (basis, ISIN, country, sector, industry, ...), so |
//| the platform can map broker names (US2000.cash, #AAPL, ...) to   |
//| its own tickers and logos.                                       |
//|                                                                  |
//| - Writes Common\Files\CasaBrasa\symbols-<server>.json (UTF-8)    |
//| - Sends one line per symbol to the local relay over TCP (no DLL):|
//|     S|<json>      symbol                                         |
//|     SE|<count>|<server>|<company>   end of the list               |
//| - Runs on start and again every InpRescanHours.                  |
//| Read only: never sends orders.                                   |
//| Based on the "BASIS EDITION v14" feeder (symbol info part).      |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "1.10"
#property strict

input string InpHost        = "127.0.0.1"; // Relay (host)
input int    InpPort        = 8787;        // Relay (TCP port)
input bool   InpSendRelay   = true;        // Send to the relay
input int    InpRescanHours = 24;          // Rescan every N hours

datetime g_last_scan = 0;

// ---------------------------------------------------------------- JSON
string Esc(string s)
  {
   string r = s;
   StringReplace(r, "\\", "\\\\");
   StringReplace(r, "\"", "\\\"");
   StringReplace(r, "\r", " ");
   StringReplace(r, "\n", " ");
   StringReplace(r, "\t", " ");
   StringReplace(r, "|", "/");
   return r;
  }
string JS(string k, string v)  { return "\"" + k + "\":\"" + Esc(v) + "\""; }
string JN(string k, double v)  { return "\"" + k + "\":" + (MathIsValidNumber(v) ? DoubleToString(v, 8) : "null"); }
string JI(string k, long v)    { return "\"" + k + "\":" + IntegerToString(v); }
string JB(string k, bool v)    { return "\"" + k + "\":" + (v ? "true" : "false"); }

string Session(string sym)
  {
   datetime f = 0, t = 0;
   if(SymbolInfoSessionTrade(sym, MONDAY, 0, f, t))
      return TimeToString(f, TIME_MINUTES) + "-" + TimeToString(t, TIME_MINUTES);
   return "";
  }

// Trading sessions of the whole week (server time): ["Sun 23:05-24:00", ...]
string Week(string sym)
  {
   string names[7] = {"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"};
   string out = "[";
   bool first = true;
   for(int d = 0; d < 7; d++)
     {
      for(uint k = 0; k < 4; k++)
        {
         datetime f = 0, t = 0;
         if(!SymbolInfoSessionTrade(sym, (ENUM_DAY_OF_WEEK)d, k, f, t))
            break;
         string to = (t >= 86400) ? "24:00" : TimeToString(t, TIME_MINUTES);
         out += (first ? "" : ",") + "\"" + names[d] + " " + TimeToString(f, TIME_MINUTES) + "-" + to + "\"";
         first = false;
        }
     }
   return out + "]";
  }

string Short(string e, string prefix)
  {
   string r = e;
   StringReplace(r, prefix, "");
   return r;
  }

string SymbolJson(string sym)
  {
   string j = "{";
   j += JS("s", sym) + ",";
   j += JS("desc", SymbolInfoString(sym, SYMBOL_DESCRIPTION)) + ",";
   j += JS("path", SymbolInfoString(sym, SYMBOL_PATH)) + ",";
   j += JS("basis", SymbolInfoString(sym, SYMBOL_BASIS)) + ",";
   j += JS("isin", SymbolInfoString(sym, SYMBOL_ISIN)) + ",";
   j += JS("country", SymbolInfoString(sym, SYMBOL_COUNTRY)) + ",";
   j += JS("sector", SymbolInfoString(sym, SYMBOL_SECTOR_NAME)) + ",";
   j += JS("industry", SymbolInfoString(sym, SYMBOL_INDUSTRY_NAME)) + ",";
   j += JS("exchange", SymbolInfoString(sym, SYMBOL_EXCHANGE)) + ",";
   j += JS("cat", SymbolInfoString(sym, SYMBOL_CATEGORY)) + ",";
   j += JS("b_cur", SymbolInfoString(sym, SYMBOL_CURRENCY_BASE)) + ",";
   j += JS("q_cur", SymbolInfoString(sym, SYMBOL_CURRENCY_PROFIT)) + ",";
   j += JS("m_cur", SymbolInfoString(sym, SYMBOL_CURRENCY_MARGIN)) + ",";
   j += JI("dig", SymbolInfoInteger(sym, SYMBOL_DIGITS)) + ",";
   j += JN("point", SymbolInfoDouble(sym, SYMBOL_POINT)) + ",";
   j += JN("cs", SymbolInfoDouble(sym, SYMBOL_TRADE_CONTRACT_SIZE)) + ",";
   j += JN("tsize", SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE)) + ",";
   j += JN("lmin", SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN)) + ",";
   j += JN("lmax", SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX)) + ",";
   j += JN("lstep", SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP)) + ",";
   j += JS("cmode", EnumToString((ENUM_SYMBOL_CALC_MODE)SymbolInfoInteger(sym, SYMBOL_TRADE_CALC_MODE))) + ",";
   j += JS("tmode", EnumToString((ENUM_SYMBOL_TRADE_MODE)SymbolInfoInteger(sym, SYMBOL_TRADE_MODE))) + ",";
   j += JS("chart", EnumToString((ENUM_SYMBOL_CHART_MODE)SymbolInfoInteger(sym, SYMBOL_CHART_MODE))) + ",";
   j += JB("custom", SymbolInfoInteger(sym, SYMBOL_CUSTOM) != 0) + ",";
   j += JB("watch", SymbolInfoInteger(sym, SYMBOL_SELECT) != 0) + ",";
   // trading costs and rules (from the "BASIS EDITION v14" feeder)
   j += JI("spr", SymbolInfoInteger(sym, SYMBOL_SPREAD)) + ",";
   j += JB("spr_f", SymbolInfoInteger(sym, SYMBOL_SPREAD_FLOAT) != 0) + ",";
   j += JN("tval", SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE)) + ",";
   j += JN("vlim", SymbolInfoDouble(sym, SYMBOL_VOLUME_LIMIT)) + ",";
   j += JN("m_init", SymbolInfoDouble(sym, SYMBOL_MARGIN_INITIAL)) + ",";
   j += JN("m_maint", SymbolInfoDouble(sym, SYMBOL_MARGIN_MAINTENANCE)) + ",";
   j += JN("m_hedged", SymbolInfoDouble(sym, SYMBOL_MARGIN_HEDGED)) + ",";
   j += JS("smode", Short(EnumToString((ENUM_SYMBOL_SWAP_MODE)SymbolInfoInteger(sym, SYMBOL_SWAP_MODE)), "SYMBOL_SWAP_MODE_")) + ",";
   j += JN("slong", SymbolInfoDouble(sym, SYMBOL_SWAP_LONG)) + ",";
   j += JN("sshort", SymbolInfoDouble(sym, SYMBOL_SWAP_SHORT)) + ",";
   j += JI("s3day", SymbolInfoInteger(sym, SYMBOL_SWAP_ROLLOVER3DAYS)) + ",";
   j += JI("stop", SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL)) + ",";
   j += JI("freeze", SymbolInfoInteger(sym, SYMBOL_TRADE_FREEZE_LEVEL)) + ",";
   j += JS("exec", Short(EnumToString((ENUM_SYMBOL_TRADE_EXECUTION)SymbolInfoInteger(sym, SYMBOL_TRADE_EXEMODE)), "SYMBOL_TRADE_EXECUTION_")) + ",";
   j += "\"week\":" + Week(sym) + ",";
   j += JS("sess", Session(sym));
   j += "}";
   return j;
  }

// ---------------------------------------------------------------- relay
bool SendLines(string &lines[], int count)
  {
   if(!InpSendRelay || count == 0)
      return true;
   int sock = SocketCreate();
   if(sock == INVALID_HANDLE)
     {
      PrintFormat("[Scan] SocketCreate failed (%d). Is 127.0.0.1 in Tools>Options>Expert Advisors?", GetLastError());
      return false;
     }
   if(!SocketConnect(sock, InpHost, InpPort, 2000))
     {
      PrintFormat("[Scan] relay %s:%d not reachable (%d)", InpHost, InpPort, GetLastError());
      SocketClose(sock);
      return false;
     }
   string chunk = "";
   bool ok = true;
   for(int i = 0; i < count && ok; i++)
     {
      chunk += lines[i] + "\n";
      if(StringLen(chunk) > 60000 || i == count - 1)
        {
         uchar buf[];
         int n = StringToCharArray(chunk, buf, 0, WHOLE_ARRAY, CP_UTF8) - 1;
         if(n > 0 && SocketSend(sock, buf, n) < 0)
            ok = false;
         chunk = "";
        }
     }
   SocketClose(sock);
   return ok;
  }

// ---------------------------------------------------------------- scan
void Scan()
  {
   int total = SymbolsTotal(false);
   string server = AccountInfoString(ACCOUNT_SERVER);
   string company = AccountInfoString(ACCOUNT_COMPANY);
   PrintFormat("[Scan] %d symbols on %s (%s)", total, server, company);
   if(total == 0)
      return;

   string lines[];
   ArrayResize(lines, total + 1);
   string file = "CasaBrasa\\symbols-" + server + ".json";
   int h = FileOpen(file, FILE_WRITE | FILE_TXT | FILE_ANSI | FILE_COMMON, 0, CP_UTF8);
   if(h != INVALID_HANDLE)
     {
      FileWriteString(h, "{" + JS("server", server) + "," + JS("company", company) + "," +
                      JI("time", (long)TimeCurrent()) + ",\"symbols\":[\n");
     }
   for(int i = 0; i < total; i++)
     {
      string sym = SymbolName(i, false);
      string js = SymbolJson(sym);
      lines[i] = "S|" + js;
      if(h != INVALID_HANDLE)
         FileWriteString(h, js + (i < total - 1 ? ",\n" : "\n"));
     }
   if(h != INVALID_HANDLE)
     {
      FileWriteString(h, "]}\n");
      FileClose(h);
      PrintFormat("[Scan] written Common\\Files\\%s", file);
     }
   else
      PrintFormat("[Scan] could not write %s (%d)", file, GetLastError());

   lines[total] = "SE|" + IntegerToString(total) + "|" + Esc(server) + "|" + Esc(company);
   if(SendLines(lines, total + 1))
      PrintFormat("[Scan] %d symbols sent to the relay", total);
   g_last_scan = TimeCurrent();
  }

int OnInit()
  {
   EventSetTimer(60);
   Scan();
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTimer()
  {
   // Waits for the account to be connected before the first full scan
   if(g_last_scan == 0 || TimeCurrent() - g_last_scan >= InpRescanHours * 3600)
      if(TerminalInfoInteger(TERMINAL_CONNECTED))
         Scan();
  }
//+------------------------------------------------------------------+
