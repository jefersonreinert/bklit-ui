// Builds public/journal/CasaBrasaMT5.mq5: the OHLC exporter and the trading
// journal in ONE Expert Advisor, generated from the two originals so a fix in
// either reaches the combined file.  Run: node scripts/build-mt5-all-in-one.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "journal");
const read = (name) => readFileSync(join(dir, name), "utf8").replace(/\r\n/g, "\n");

/* ------------------------------ OHLC exporter ------------------------------ */
let ohlc = read("CasaBrasaOHLCExport.mq5");
const bodyStart = ohlc.indexOf("enum OhlcTransport");
if (bodyStart < 0) throw new Error("OHLC: header not found");
ohlc = ohlc.slice(bodyStart);
// its events become functions the combined events call
const events = [
  ["int OnInit()", "int OhlcOnInit()"],
  ["void OnDeinit(const int reason)", "void OhlcOnDeinit(const int reason)"],
  ["void OnTimer()", "void OhlcOnTimer()"],
  ["void OnTick()", "void OhlcOnTick()"],
];
for (const [from, to] of events) {
  const n = ohlc.split(from).length - 1;
  if (n !== 1) throw new Error(`OHLC: expected one "${from}", found ${n}`);
  ohlc = ohlc.replace(from, to);
}
if (!ohlc.includes('input group "Envio"')) throw new Error("OHLC: inputs moved");
ohlc = ohlc.replace('input group "Envio"', 'input group "Velas OHLC e ticks (Gráficos → Operar)"\ninput bool          InpOhlc          = true;               // Ligar o envio de velas e ticks\ninput group "Envio"');

/* --------------------------------- journal -------------------------------- */
let jrn = read("CasaBrasaJournal.mq5");
const jStart = jrn.indexOf("#define BATCH");
const jEnd = jrn.indexOf("//--- Events");
if (jStart < 0 || jEnd < 0) throw new Error("Journal: layout changed");
jrn = jrn.slice(jStart, jEnd);
// prefix every name so nothing clashes with the exporter
const renames = [
  ["BATCH", "JRN_BATCH"],
  ["g_pending", "g_jrnPending"],
  ["Esc", "JrnEsc"],
  ["Num", "JrnNum"],
  ["TypeName", "JrnTypeName"],
  ["EntryName", "JrnEntryName"],
  ["DealJson", "JrnDealJson"],
  ["Envelope", "JrnEnvelope"],
  ["Post", "JrnPost"],
  ["Queue", "JrnQueue"],
  ["Send", "JrnSend"],
  ["Flush", "JrnFlush"],
  ["SendHistory", "JrnSendHistory"],
  ["InpUrl", "InpJournalUrl"],
  ["InpHistoryDays", "InpJournalDays"],
];
for (const [from, to] of renames) {
  jrn = jrn.replace(new RegExp(`\\b${from}\\b`, "g"), to);
}
jrn = jrn.replaceAll("CasaBrasaJournal:", "CasaBrasaMT5 [diário]:");
// one failed send stops the retry round, so a down server never stalls the candles
jrn = jrn.replace(
  /void JrnFlush\(\)\n  \{[\s\S]*?\n  \}\n/,
  `void JrnFlush()
  {
   int n = ArraySize(g_jrnPending);
   int sent = 0;
   while(sent < n && JrnPost(g_jrnPending[sent]))
      sent++;
   if(sent == 0)
      return;
   for(int i = sent; i < n; i++)
      g_jrnPending[i - sent] = g_jrnPending[i];
   ArrayResize(g_jrnPending, n - sent);
  }
`
);
if (!jrn.includes("while(sent < n")) throw new Error("Journal: Flush not replaced");

/* ------------------------------- symbol scan ------------------------------ */
// Every symbol of the broker with its details (ISIN, sector, spread, swaps,
// margins, sessions…) → the relay → Gráficos → Detalhes do ativo.
let scan = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "mql5", "CasaBrasa", "CasaBrasaSymbolScan.mq5"),
  "utf8"
).replace(/\r\n/g, "\n");
const sStart = scan.indexOf("datetime g_last_scan");
const sEnd = scan.indexOf("int OnInit()");
if (sStart < 0 || sEnd < 0) throw new Error("Scan: layout changed");
scan = scan.slice(sStart, sEnd);
scan = scan.replaceAll("[Scan]", "CasaBrasaMT5 [ativos]:");
const scanRenames = [
  ["g_last_scan", "g_scanLast"],
  ["Esc", "ScanEsc"],
  ["JS", "ScanJS"],
  ["JN", "ScanJN"],
  ["JI", "ScanJI"],
  ["JB", "ScanJB"],
  ["Session", "ScanSession"],
  ["Week", "ScanWeek"],
  ["Short", "ScanShort"],
  ["SymbolJson", "ScanSymbolJson"],
  ["SendLines", "ScanSendLines"],
  ["Scan", "ScanRun"],
  ["InpHost", "InpScanHost"],
  ["InpPort", "InpScanPort"],
  ["InpSendRelay", "InpScanRelay"],
  ["InpRescanHours", "InpScanHours"],
];
for (const [from, to] of scanRenames) {
  scan = scan.replace(new RegExp(`\\b${from}\\b`, "g"), to);
}
const scanInputs = `
//+------------------------------------------------------------------+
//| Detalhes dos ativos (catálogo da corretora)                      |
//+------------------------------------------------------------------+
input group "Detalhes dos ativos (Gráficos → Detalhes do ativo)"
input bool   InpScan       = true;         // Ligar o catálogo de ativos
input string InpScanHost   = "127.0.0.1";  // Relay (host)
input int    InpScanPort   = 8787;         // Relay (porta TCP)
input bool   InpScanRelay  = true;         // Enviar ao relay (senão só grava o arquivo)
input int    InpScanHours  = 24;           // Repetir a cada N horas

`;

/* ------------------------------ live prices -------------------------------- */
// CasaBrasaFastFeed: every tick of the watched symbols → the relay (TCP
// 127.0.0.1:8787) → the app over WebSocket. Every name gets an Ff prefix so
// nothing clashes with the other parts.
let live = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "mql5", "CasaBrasa", "CasaBrasaFastFeed.mq5"),
  "utf8"
).replace(/\r\n/g, "\n");
const lStart = live.indexOf("#define TF_COUNT");
const lEnd = live.indexOf("int OnInit()");
if (lStart < 0 || lEnd < 0) throw new Error("FastFeed: layout changed");
live = live.slice(lStart, lEnd);
live = live.replace(/\bg_(\w+)/g, "g_ff_$1");
const liveRenames = [
  ["TF_COUNT", "FF_TF_COUNT"],
  ["D1_INDEX", "FF_D1_INDEX"],
  ["MAX_ACTIVE", "FF_MAX_ACTIVE"],
  ["TFS", "FF_TFS"],
  ["TF_NAMES", "FF_TF_NAMES"],
  ["InpHost", "InpLiveHost"],
  ["InpPort", "InpLivePort"],
  ["InpSymbols", "InpLiveSymbols"],
  ["InpHistoryBars", "InpLiveHistoryBars"],
  ["InpTimerMs", "InpLiveTimerMs"],
  ["InpMaxSymbols", "InpLiveMaxSymbols"],
  ["InpSendTicks", "InpLiveTicks"],
];
const liveFunctions = [
  "Log", "Clean", "Has", "AddSymbol", "BuildSymbols", "OffsetSec", "Disconnect",
  "Flush", "SymbolInfoLines", "Connect", "InfoLine", "AddLive", "RemoveLive",
  "ReadCommands", "SymIndex", "Activate", "MinuteLines", "Watching", "Request",
  "DropRequest", "RequestStep", "HistoryStep", "DailyStep", "BarLines",
  "SnapshotStep", "Poll",
];
for (const name of liveFunctions) {
  liveRenames.push([name, `Ff${name}`]);
}
for (const [from, to] of liveRenames) {
  live = live.replace(new RegExp(`\\b${from}\\b`, "g"), to);
}
live = live.replace('Print("FastFeed: ", msg);', 'Print("CasaBrasaMT5 [ao vivo]: ", msg);');
if (!live.includes("CasaBrasaMT5 [ao vivo]")) throw new Error("FastFeed: Log not found");
const liveInputs = `
//+------------------------------------------------------------------+
//| Preço ao vivo (cada tick → relay local → app)                    |
//+------------------------------------------------------------------+
input group "Preço ao vivo (Gráficos: tick a tick, sem banco de dados)"
input bool   InpLive            = true;        // Ligar o preço ao vivo
input string InpLiveHost        = "127.0.0.1"; // Relay (host)
input int    InpLivePort        = 8787;        // Relay (porta TCP)
input string InpLiveSymbols     = "*";         // Ativos: * = Observação do Mercado (+ extras: *,US500)
input int    InpLiveHistoryBars = 2000;        // Velas por série quando um gráfico do app abre
input int    InpLiveTimerMs     = 20;          // Verificação dos ticks (ms)
input int    InpLiveMaxSymbols  = 400;         // Máximo de ativos (pedidos pelo app incluídos)
input bool   InpLiveTicks       = true;        // Enviar ticks (false: só velas)

ulong g_ohlcLastTimer = 0;

`;

/* --------------------------------- output --------------------------------- */
const header = `//+------------------------------------------------------------------+
//|                                                 CasaBrasaMT5.mq5 |
//| Casa Brasa: UM EA para tudo                                      |
//|  • Velas OHLC (21 tempos gráficos) e ticks → Gráficos → Operar    |
//|  • Cada negócio da conta → Gráficos → Diário                     |
//|  • Todos os ativos da corretora (ISIN, setor, spread, swaps,     |
//|    margens, horários) → Gráficos → Detalhes do ativo             |
//|  • Preço ao vivo, tick a tick → relay local → Gráficos           |
//| Só lê dados: nunca envia ordens.                                 |
//|                                                                  |
//| Gerado por scripts/build-mt5-all-in-one.mjs a partir de          |
//| CasaBrasaOHLCExport, CasaBrasaJournal, CasaBrasaSymbolScan e     |
//| CasaBrasaFastFeed (não edite aqui).                              |
//|                                                                  |
//| Instalação:                                                      |
//|  1. Ferramentas → Opções → Expert Advisors → marque "Permitir     |
//|     Algo Trading" e "Permitir WebRequest para as URLs listadas" → |
//|     adicione https://casa-brasa-api.casabrasa.workers.dev        |
//|     e 127.0.0.1 (relay local: catálogo e preço ao vivo)          |
//|  2. Ferramentas → Opções → Gráficos → "Máx. barras no gráfico" =  |
//|     Unlimited.                                                   |
//|  3. Anexe o EA a UM gráfico e preencha:                          |
//|     InpUrl        = .../ohlc/mt5        InpToken = token do app  |
//|     InpJournalUrl = .../journal/mt5?token=…                      |
//|     Desligue uma parte com InpOhlc / InpJournal / InpScan /      |
//|     InpLive.                                                     |
//| O COT (CFTC) não precisa de EA: o app busca direto da CFTC.      |
//|  4. Deixe o terminal aberto.                                     |
//| Não rode junto com os EAs separados (duplicaria os envios).      |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "1.20"
#property strict
#property description "Velas OHLC + ticks, negócios da conta, catálogo de ativos e preço ao vivo num só EA."
#property description "Só lê dados: nunca envia ordens."

`;

const journalInputs = `
//+------------------------------------------------------------------+
//| Diário de trades                                                 |
//+------------------------------------------------------------------+
input group "Diário de trades (Gráficos → Diário)"
input bool   InpJournal        = true;  // Ligar o envio dos negócios
input string InpJournalUrl     = "";    // URL do webhook do Diário (com ?token=…)
input int    InpJournalDays    = 90;    // Dias de histórico enviados ao iniciar
input int    InpJournalRetrySec = 15;   // Nova tentativa de envios que falharam (s)

ulong g_jrnNextFlush = 0;

`;

const combinedEvents = `
//+------------------------------------------------------------------+
//| Eventos: as duas partes no mesmo EA                              |
//+------------------------------------------------------------------+
bool JournalOn()
  {
   return InpJournal && InpJournalUrl != "";
  }

/** MQL5\\Files (pasta comum) CasaBrasa\\config.txt: "chave=valor" por linha
 *  (url, token, symbols, journal, live). Vence as entradas: assim o EA se
 *  configura sem abrir a janela dele. */
void CfgLoad()
  {
   InpUrl = InpUrlSet;
   InpToken = InpTokenSet;
   InpSymbols = InpSymbolsSet;
   InpJournalUrl = InpJournalUrlSet;
   InpLiveSymbols = InpLiveSymbolsSet;
   int h = FileOpen("CasaBrasa\\\\config.txt", FILE_READ | FILE_TXT | FILE_COMMON | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   while(!FileIsEnding(h))
     {
      string line = FileReadString(h);
      StringTrimLeft(line);
      StringTrimRight(line);
      int eq = StringFind(line, "=");
      if(eq <= 0 || StringSubstr(line, 0, 1) == "#")
         continue;
      string key = StringSubstr(line, 0, eq);
      string val = StringSubstr(line, eq + 1);
      StringTrimRight(key);
      StringTrimLeft(val);
      if(key == "url")
         InpUrl = val;
      else if(key == "token")
         InpToken = val;
      else if(key == "symbols")
         InpSymbols = val;
      else if(key == "journal")
         InpJournalUrl = val;
      else if(key == "live")
         InpLiveSymbols = val;
     }
   FileClose(h);
   Print("CasaBrasaMT5: configuração lida de Common\\\\Files\\\\CasaBrasa\\\\config.txt");
  }

int OnInit()
  {
   CfgLoad();
   if(!InpOhlc && !InpJournal && !InpScan && !InpLive)
     {
      Print("CasaBrasaMT5: ligue InpOhlc, InpJournal, InpScan e/ou InpLive.");
      return INIT_PARAMETERS_INCORRECT;
     }
   if(InpJournal && InpJournalUrl == "")
     {
      Print("CasaBrasaMT5 [diário]: preencha InpJournalUrl (URL do webhook do Diário) ou desligue InpJournal.");
      if(!InpOhlc)
         return INIT_PARAMETERS_INCORRECT;
     }
   if(InpOhlc)
     {
      int r = OhlcOnInit();
      if(r != INIT_SUCCEEDED)
         return r;
     }
   // one timer for the whole EA: fast when the live prices are on; the
   // candles keep their own pace (InpIntervalMs) inside OnTimer
   EventKillTimer();
   EventSetMillisecondTimer(InpLive ? MathMax(1, InpLiveTimerMs) : (InpOhlc ? MathMax(100, InpIntervalMs) : 1000));
   if(InpLive)
     {
      FfBuildSymbols();
      FfPoll();
     }
   if(JournalOn())
     {
      JrnSendHistory();
      g_jrnNextFlush = GetTickCount64() + (ulong)MathMax(5, InpJournalRetrySec) * 1000;
     }
   if(InpScan && TerminalInfoInteger(TERMINAL_CONNECTED))
      ScanRun();
   PrintFormat("CasaBrasaMT5: velas %s | diário %s | ativos %s | ao vivo %s",
               InpOhlc ? "ligado" : "desligado",
               JournalOn() ? "ligado" : "desligado",
               InpScan ? "ligado" : "desligado",
               InpLive ? "ligado" : "desligado");
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   if(InpOhlc)
      OhlcOnDeinit(reason);
   EventKillTimer();
   if(InpLive)
      FfDisconnect();
  }

void OnTimer()
  {
   if(InpLive)
      FfPoll();
   if(InpOhlc && GetTickCount64() - g_ohlcLastTimer >= (ulong)MathMax(100, InpIntervalMs))
     {
      g_ohlcLastTimer = GetTickCount64();
      OhlcOnTimer();
     }
   if(JournalOn() && GetTickCount64() >= g_jrnNextFlush)
     {
      g_jrnNextFlush = GetTickCount64() + (ulong)MathMax(5, InpJournalRetrySec) * 1000;
      JrnFlush();
     }
   // the catalog waits for the account to be connected, then every InpScanHours
   if(InpScan && (g_scanLast == 0 || TimeCurrent() - g_scanLast >= InpScanHours * 3600))
     {
      static ulong nextTry = 0;
      if(GetTickCount64() >= nextTry && TerminalInfoInteger(TERMINAL_CONNECTED))
        {
         nextTry = GetTickCount64() + 60000;
         ScanRun();
        }
     }
  }

void OnTick()
  {
   if(InpLive)
      FfPoll();
   if(InpOhlc)
      OhlcOnTick();
  }

void OnTradeTransaction(const MqlTradeTransaction &trans,
                        const MqlTradeRequest &request,
                        const MqlTradeResult &result)
  {
   if(!JournalOn())
      return;
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD || trans.deal == 0)
      return;
   if(!HistoryDealSelect(trans.deal))
      return;
   string j = JrnDealJson(trans.deal);
   if(j != "")
      JrnSend(JrnEnvelope(j));
  }
//+------------------------------------------------------------------+
`;

// The OHLC body ends with "#endif" of OHLC_NO_EVENTS: keep everything inside it
const endif = ohlc.lastIndexOf("#endif");
if (endif < 0) throw new Error("OHLC: #endif not found");
let out =
  header +
  ohlc.slice(0, endif) +
  journalInputs +
  jrn +
  scanInputs +
  scan +
  liveInputs +
  live +
  combinedEvents +
  ohlc.slice(endif);

// These four can also come from config.txt (CfgLoad): the input keeps a
// *Set name and the code reads a plain global of the original name
for (const name of ["InpUrl", "InpToken", "InpSymbols", "InpJournalUrl", "InpLiveSymbols"]) {
  const decl = new RegExp(`^input string(\\s+)${name}\\b(.*)$`, "m");
  if (!decl.test(out)) throw new Error(`input ${name} not found`);
  out = out.replace(decl, `input string$1${name}Set$2\nstring ${name};`);
}

writeFileSync(join(dir, "CasaBrasaMT5.mq5"), out.replace(/\n/g, "\r\n"), "utf8");
console.log(`CasaBrasaMT5.mq5 written (${out.length} chars)`);
