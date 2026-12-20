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

/* --------------------------------- output --------------------------------- */
const header = `//+------------------------------------------------------------------+
//|                                                 CasaBrasaMT5.mq5 |
//| Casa Brasa: UM EA para tudo                                      |
//|  • Velas OHLC (21 tempos gráficos) e ticks → Gráficos → Operar    |
//|  • Cada negócio da conta → Gráficos → Diário                     |
//|  • Todos os ativos da corretora (ISIN, setor, spread, swaps,     |
//|    margens, horários) → Gráficos → Detalhes do ativo             |
//| Só lê dados: nunca envia ordens.                                 |
//|                                                                  |
//| Gerado por scripts/build-mt5-all-in-one.mjs a partir de          |
//| CasaBrasaOHLCExport, CasaBrasaJournal e CasaBrasaSymbolScan      |
//| (não edite aqui).                                                |
//|                                                                  |
//| Instalação:                                                      |
//|  1. Ferramentas → Opções → Expert Advisors → "Permitir WebRequest |
//|     para as URLs listadas" → adicione https://<deployment>.convex.site |
//|     e 127.0.0.1 (catálogo de ativos para o relay, no VPS)        |
//|  2. Ferramentas → Opções → Gráficos → "Máx. barras no gráfico" =  |
//|     Unlimited.                                                   |
//|  3. Anexe o EA a UM gráfico e preencha:                          |
//|     InpUrl        = URL do webhook de velas (.../ohlc/mt5?token=…) |
//|     InpJournalUrl = URL do webhook do Diário (com ?token=…)      |
//|     Desligue uma parte com InpOhlc / InpJournal / InpScan.       |
//| O COT (CFTC) não precisa de EA: o app busca direto da CFTC.      |
//|  4. Deixe o terminal aberto.                                     |
//| Não rode junto com os EAs separados (duplicaria os envios).      |
//+------------------------------------------------------------------+
#property copyright "Casa Brasa"
#property version   "1.10"
#property strict
#property description "Velas OHLC + ticks, negócios da conta e catálogo de ativos num só EA."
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

int OnInit()
  {
   if(!InpOhlc && !InpJournal && !InpScan)
     {
      Print("CasaBrasaMT5: ligue InpOhlc, InpJournal e/ou InpScan.");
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
   else
      EventSetMillisecondTimer(1000);
   if(JournalOn())
     {
      JrnSendHistory();
      g_jrnNextFlush = GetTickCount64() + (ulong)MathMax(5, InpJournalRetrySec) * 1000;
     }
   if(InpScan && TerminalInfoInteger(TERMINAL_CONNECTED))
      ScanRun();
   PrintFormat("CasaBrasaMT5: velas %s | diário %s | ativos %s",
               InpOhlc ? "ligado" : "desligado",
               JournalOn() ? "ligado" : "desligado",
               InpScan ? "ligado" : "desligado");
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   if(InpOhlc)
      OhlcOnDeinit(reason);
   else
      EventKillTimer();
  }

void OnTimer()
  {
   if(InpOhlc)
      OhlcOnTimer();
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
const out =
  header +
  ohlc.slice(0, endif) +
  journalInputs +
  jrn +
  scanInputs +
  scan +
  combinedEvents +
  ohlc.slice(endif);

writeFileSync(join(dir, "CasaBrasaMT5.mq5"), out.replace(/\n/g, "\r\n"), "utf8");
console.log(`CasaBrasaMT5.mq5 written (${out.length} chars)`);
