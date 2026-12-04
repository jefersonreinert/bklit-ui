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
