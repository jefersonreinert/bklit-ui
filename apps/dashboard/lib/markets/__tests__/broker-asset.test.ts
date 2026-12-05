import assert from "node:assert/strict";
import { test } from "node:test";
import { baseName, brokerAsset } from "../broker-asset";

test("names without the catalog", () => {
  assert.deepEqual(brokerAsset("mt5:US2000"), {
    kind: "index",
    ticker: "US2000",
    appSymbol: "^RUT",
  });
  assert.equal(brokerAsset("US2000.cash").appSymbol, "^RUT");
  assert.equal(brokerAsset("USTEC").appSymbol, "^NDX");
  assert.equal(brokerAsset("XAUUSD").appSymbol, "GC=F");
  assert.equal(brokerAsset("BTCUSD").appSymbol, "BTC-USD");
  assert.equal(brokerAsset("EURUSDm").appSymbol, "EURUSD=X");
  assert.equal(brokerAsset("GBPJPY.r").kind, "forex");
  assert.equal(baseName("#AAPL"), "AAPL");
});

test("with the catalog: stocks by path/ISIN", () => {
  const aapl = brokerAsset("AAPL.NAS", {
    path: "Stock CFD's\\Nasdaq\\AAPL.NAS",
    isin: "US0378331005",
  });
  assert.deepEqual(aapl, { kind: "stock", ticker: "AAPL", appSymbol: "AAPL" });
  const brk = brokerAsset("BRK.B.NYSE", {
    path: "Stock CFD's\\NYSE\\BRK.B.NYSE",
    isin: "US0846707026",
  });
  assert.equal(brk.kind, "stock");
  const eth = brokerAsset("ETHUSD", { path: "Crypto\\ETHUSD" });
  assert.equal(eth.appSymbol, "ETH-USD");
  const bund = brokerAsset("EUBUND", { path: "Bonds CFDs\\EUBUND" });
  assert.equal(bund.kind, "bond");
});
