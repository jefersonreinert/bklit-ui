import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CMD,
  cardFamily,
  encodeFrame,
  fromHex,
  hex,
  Sl500Parser,
  uidSizeFromAtqa,
} from "../rfid/sl500";

// Example frames copied from the official "SL500 Communication Protocol" v3.5
const h = (s: string) => hex(fromHex(s) ?? [], "");

describe("SL500 frames (official examples)", () => {
  it("encodes rf_init_com and rf_get_model", () => {
    assert.equal(
      hex(encodeFrame(CMD.initCom, [0x03]), ""),
      "AABB0600000001010303"
    );
    assert.equal(hex(encodeFrame(CMD.getModel), ""), "AABB05000000040105");
  });

  it("stuffs 0xAA with 0x00 and keeps Len (write block 1 example)", () => {
    const data = fromHex("00112233445566778899AABBCCDDEEFF") ?? [];
    assert.equal(
      hex(encodeFrame(0x0902, [0x01, ...data]), ""),
      h("AABB1600000009020100112233445566778899AA00BBCCDDEEFF0A")
    );
  });

  it("parses a reader answer and its status", () => {
    const [r] = new Sl500Parser().feed(fromHex("AABB0600111201010003") ?? []);
    assert.ok(r);
    assert.equal(r.deviceId, 0x1112);
    assert.equal(r.command, 0x0101);
    assert.equal(r.status, 0);
    assert.equal(r.data.length, 0);
    assert.equal(r.checksumOk, true);
  });

  it("unstuffs data and reassembles frames split across chunks", () => {
    const bytes =
      fromHex("AABB1600000009020000112233445566778899AA00BBCCDDEEFF0B") ??
      new Uint8Array();
    const p = new Sl500Parser();
    assert.deepEqual(p.feed(bytes.slice(0, 15)), []);
    const [r] = p.feed(bytes.slice(15));
    assert.ok(r);
    assert.equal(hex(r.data, ""), "00112233445566778899AABBCCDDEEFF");
    assert.equal(r.checksumOk, true);
  });

  it("flags a wrong checksum and skips noise before the preamble", () => {
    const [r] = new Sl500Parser().feed(
      fromHex("0102AABB0600111201010004") ?? []
    );
    assert.ok(r);
    assert.equal(r.checksumOk, false);
  });
});

describe("card facts", () => {
  it("reads the UID size from ATQA", () => {
    assert.equal(uidSizeFromAtqa([0x04, 0x00]), 4);
    assert.equal(uidSizeFromAtqa([0x44, 0x00]), 7);
  });
  it("names likely card families from SAK", () => {
    assert.match(cardFamily(0x08), /Classic 1K/);
    assert.match(cardFamily(0x00), /Ultralight/);
  });
});

/* --------- reader service over a SIMULATED transport (test mock) --------- */
import {
  matchCard,
  parseKeyboardUid,
  Sl500Reader,
  type ByteTransport,
} from "../rfid/reader";

/**
 * TEST MOCK, not hardware: answers SL500 commands like the protocol says,
 * to check the reader service logic. Never used by the app.
 */
function simulatedReader(
  card: { atqa: number[]; uid: number[]; sak: number } | null
) {
  let onData: (b: Uint8Array) => void = () => undefined;
  const reply = (cmd: number, status: number, data: number[] = []) => {
    const body = [0x11, 0x12, cmd >> 8, cmd & 0xff, status, ...data];
    const x = body.reduce((a, b) => a ^ b, 0);
    const out = [
      0xaa,
      0xbb,
      body.length + 1,
      0,
      ...body.flatMap((b) => (b === 0xaa ? [b, 0] : [b])),
      x,
    ];
    setTimeout(() => onData(Uint8Array.from(out)), 1);
  };
  const t: ByteTransport = {
    kind: "web-serial",
    open: async () => undefined,
    close: async () => undefined,
    onData: (cb) => {
      onData = cb;
    },
    onClose: () => undefined,
    info: () => ({}),
    write: async (f) => {
      const cmd = ((f[6] ?? 0) << 8) | (f[7] ?? 0);
      if (cmd === 0x0401) reply(cmd, 0, [...Buffer.from("SL500A-TEST")]);
      else if (cmd === 0x0102) card ? reply(cmd, 0, card.atqa) : reply(cmd, 1);
      else if (cmd === 0x0202) reply(cmd, 0, card?.uid ?? []);
      else if (cmd === 0x0302) reply(cmd, 0, [card?.sak ?? 0]);
      else if (cmd === 0x1202) reply(cmd, 0, card?.uid ?? []);
      else reply(cmd, 0);
    },
  };
  return t;
}

describe("Sl500Reader (simulated transport)", () => {
  it("initializes and reads a 4-byte UID with its SAK", async () => {
    const r = new Sl500Reader(
      simulatedReader({
        atqa: [0x04, 0x00],
        uid: [0x0e, 0x0e, 0x52, 0xfc],
        sak: 0x08,
      })
    );
    assert.equal(await r.init(), "SL500A-TEST");
    const c = await r.poll();
    assert.ok(c);
    assert.equal(hex(c.uid), "0E:0E:52:FC");
    assert.equal(c.sak, 0x08);
    assert.match(c.family, /Classic 1K/);
  });
  it("uses the 7-byte path when ATQA says double size", async () => {
    const r = new Sl500Reader(
      simulatedReader({
        atqa: [0x44, 0x00],
        uid: [4, 0xaa, 2, 3, 4, 5, 6],
        sak: 0,
      })
    );
    const c = await r.poll();
    assert.equal(c && hex(c.uid), "04:AA:02:03:04:05:06");
  });
  it("returns null with no card in the field", async () => {
    const r = new Sl500Reader(simulatedReader(null));
    assert.equal(await r.poll(), null);
  });
});

describe("keyboard readers and Wine Monitor cards", () => {
  it("turns typed hex or decimal into UID candidates", () => {
    assert.deepEqual(
      parseKeyboardUid("0E0E52FC")?.candidates.map((c) => hex(c, "")),
      ["0E0E52FC", "FC520E0E"]
    );
    // 0xFC520E0E = 4233235982 (a reader typing the UID reversed as a number)
    assert.deepEqual(
      parseKeyboardUid("4233235982")?.candidates.map((c) => hex(c, "")),
      ["FC520E0E", "0E0E52FC"]
    );
    assert.equal(parseKeyboardUid("hello"), null);
  });
  it("finds the card in either byte order", () => {
    const cards = [{ cardId: "0E0E52FC", label: "BLACK" }];
    assert.equal(
      matchCard(cards, [Uint8Array.from([0xfc, 0x52, 0x0e, 0x0e])])?.label,
      "BLACK"
    );
    assert.equal(matchCard(cards, [Uint8Array.from([1, 2, 3, 4])]), null);
  });
});
