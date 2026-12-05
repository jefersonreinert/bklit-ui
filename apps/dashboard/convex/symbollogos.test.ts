import { describe, expect, test } from "vitest";
import { logoKey, logoKeyOfFile, safeSvg } from "../lib/markets/logo-key";

describe("stock logo keys", () => {
  test("app symbols and file names meet on one key", () => {
    expect(logoKey("AAPL")).toBe("AAPL");
    expect(logoKey("BRK-B")).toBe("BRK-B");
    expect(logoKey("brk.b")).toBe("BRK-B");
    expect(logoKey("mt5:AAPL.US")).toBe("AAPL");
    expect(logoKey("MSFT.NAS")).toBe("MSFT");
    expect(logoKeyOfFile("BRK.B.svg")).toBe("BRK-B");
    expect(logoKeyOfFile("ANZGY.svg")).toBe("ANZGY");
  });

  test("forex, indices, futures and crypto have no stock logo", () => {
    for (const s of ["EURUSD=X", "^GSPC", "ES=F", "BTC-USD", "ETH-USDT"]) {
      expect(logoKey(s)).toBeNull();
    }
  });

  test("only plain SVGs are served", () => {
    expect(safeSvg('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>')).toBe(true);
    expect(safeSvg("<svg><script>alert(1)</script></svg>")).toBe(false);
    expect(safeSvg('<svg onload="x()"></svg>')).toBe(false);
    expect(safeSvg('<svg><image href="https://x.y/a.png"/></svg>')).toBe(false);
    expect(safeSvg("<html></html>")).toBe(false);
  });
});

describe("broker names and crypto", () => {
  test("MT5 stock names find their logo", async () => {
    const { logoKey } = await import("../lib/markets/logo-key");
    expect(logoKey("mt5:META.NAS-24")).toBe("META");
    expect(logoKey("mt5:GOOG.NAS")).toBe("GOOG");
    expect(logoKey("mt5:AAPL.NAS")).toBe("AAPL");
  });

  test("coins are told apart from stocks", async () => {
    const { isCrypto } = await import("../lib/markets/sections");
    for (const s of [
      "BTC-USD",
      "ETH-USD",
      "BTCUSD",
      "mt5:XRPUSD",
      "mt5:SOLUSD",
      "ETHUSD.r",
    ]) {
      expect(isCrypto(s)).toBe(true);
    }
    for (const s of [
      "AAPL",
      "S",
      "ONE",
      "mt5:EURUSD",
      "mt5:XAUUSD",
      "mt5:US500",
      "DOT",
      "mt5:META.NAS-24",
    ]) {
      expect(isCrypto(s)).toBe(false);
    }
  });
});

describe("watchlist exchange sections", () => {
  test("lists in NYSE, Nasdaq, OTC order, empty and bad input left out", async () => {
    const { parseExchanges } = await import("../lib/markets/exchange-lists");
    const lists = parseExchanges(
      JSON.stringify({ OTCM: "ANZGY", XNAS: "", XNYS: "BRK-B  IBM", ZZZZ: "X" })
    );
    expect(lists.map((l) => l.name)).toEqual(["NYSE", "OTC"]);
    expect(lists[0]?.symbols).toEqual(["BRK-B", "IBM"]);
    expect(parseExchanges("not json")).toEqual([]);
  });
});
