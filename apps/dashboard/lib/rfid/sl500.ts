/**
 * StrongLink SL500 (SL500A-USB, 13.56 MHz) host protocol, as in the
 * official "SL500 Communication Protocol" v3.5 (Jul 2011):
 *
 *   Host → reader:  AA BB | Len 00 | DeviceID(2) | Command(2) | Data | XOR
 *   Reader → host:  AA BB | Len 00 | DeviceID(2) | Command(2) | Status | Data | XOR
 *
 * - Len counts the bytes from DeviceID to the checksum (2nd byte always 0).
 * - Checksum: XOR of every byte from DeviceID to the last data byte.
 * - Any 0xAA between Len and the checksum is followed by an extra 0x00
 *   (byte stuffing); Len does not count it.
 * - DeviceID 0x0000 is the broadcast address every reader answers.
 * - Status 0x00 = success, anything else = failure.
 * - Default serial line: 19200 bps after power on (8 data bits, no parity,
 *   1 stop bit, the usual virtual COM setting).
 *
 * Pure functions only: no I/O here (see web-serial.ts for the transport).
 */

export const SL500_DEFAULT_BAUD = 19_200;

/** Command codes (two bytes, sent high byte first: 0x0102 → 01 02). */
export const CMD = {
  initCom: 0x0101,
  initDeviceNumber: 0x0201,
  getDeviceNumber: 0x0301,
  getModel: 0x0401,
  beep: 0x0601,
  light: 0x0701,
  initType: 0x0801,
  antenna: 0x0c01,
  request: 0x0102,
  anticoll: 0x0202,
  select: 0x0302,
  halt: 0x0402,
  m1Auth: 0x0702,
  m1Read: 0x0802,
  ulSelect: 0x1202,
} as const;

export const REQ_STD = 0x26;
export const REQ_ALL = 0x52;
export const KEY_A = 0x60;
export const KEY_B = 0x61;
/** rf_init_type modes: ASCII 'A', 'B', '1'. */
export const TYPE_ISO14443A = 0x41;
export const LIGHT = { off: 0, red: 1, green: 2, yellow: 3 } as const;

const PRE1 = 0xaa;
const PRE2 = 0xbb;

/** Builds one host command frame (with byte stuffing). */
export function encodeFrame(
  command: number,
  data: ArrayLike<number> = [],
  deviceId = 0x0000
) {
  const body = [
    (deviceId >> 8) & 0xff,
    deviceId & 0xff,
    (command >> 8) & 0xff,
    command & 0xff,
    ...Array.from(data, (b) => b & 0xff),
  ];
  const checksum = body.reduce((x, b) => x ^ b, 0);
  const len = body.length + 1; // DeviceID … checksum
  const out = [PRE1, PRE2, len & 0xff, 0x00];
  for (const b of body) {
    out.push(b);
    if (b === PRE1) {
      out.push(0x00);
    }
  }
  out.push(checksum);
  return Uint8Array.from(out);
}

export type Sl500Response = {
  deviceId: number;
  command: number;
  status: number;
  data: Uint8Array;
  /** False when the checksum byte does not match (frame kept for the log). */
  checksumOk: boolean;
  raw: Uint8Array;
};

/**
 * Incremental parser of reader responses: feed() the bytes as they arrive
 * from the serial port, get back every complete frame.
 */
export class Sl500Parser {
  private buf: number[] = [];

  feed(chunk: ArrayLike<number>): Sl500Response[] {
    for (let i = 0; i < chunk.length; i++) {
      this.buf.push((chunk[i] ?? 0) & 0xff);
    }
    const out: Sl500Response[] = [];
    for (;;) {
      const frame = this.next();
      if (!frame) {
        break;
      }
      out.push(frame);
    }
    return out;
  }

  reset() {
    this.buf = [];
  }

  private next(): Sl500Response | null {
    // Find the preamble
    let start = -1;
    for (let i = 0; i + 1 < this.buf.length; i++) {
      if (this.buf[i] === PRE1 && this.buf[i + 1] === PRE2) {
        start = i;
        break;
      }
    }
    if (start < 0) {
      // Keep a trailing AA (preamble may be split across chunks)
      this.buf = this.buf.at(-1) === PRE1 ? [PRE1] : [];
      return null;
    }
    if (start > 0) {
      this.buf = this.buf.slice(start);
    }
    if (this.buf.length < 4) {
      return null;
    }
    const len = this.buf[2] ?? 0;
    if (len < 6) {
      // Too short to hold DeviceID+Command+Status+checksum: skip this preamble
      this.buf = this.buf.slice(2);
      return null;
    }
    // Unstuff len bytes after "Len 00"
    const body: number[] = [];
    let i = 4;
    while (body.length < len && i < this.buf.length) {
      const b = this.buf[i] as number;
      body.push(b);
      i++;
      if (b === PRE1 && body.length < len) {
        if (i >= this.buf.length) {
          return null; // need the stuffing byte
        }
        if (this.buf[i] === 0x00) {
          i++;
        }
      }
    }
    if (body.length < len) {
      return null; // incomplete
    }
    const raw = Uint8Array.from(this.buf.slice(0, i));
    this.buf = this.buf.slice(i);
    const checksum = body.at(-1) ?? 0;
    const payload = body.slice(0, -1);
    const xor = payload.reduce((x, b) => x ^ b, 0);
    return {
      deviceId: ((payload[0] ?? 0) << 8) | (payload[1] ?? 0),
      command: ((payload[2] ?? 0) << 8) | (payload[3] ?? 0),
      status: payload[4] ?? 0xff,
      data: Uint8Array.from(payload.slice(5)),
      checksumOk: xor === checksum,
      raw,
    };
  }
}

/* ------------------------------ card facts ------------------------------- */

export const hex = (bytes: ArrayLike<number>, sep = ":") =>
  Array.from(bytes, (b) =>
    (b & 0xff).toString(16).toUpperCase().padStart(2, "0")
  ).join(sep);

export function fromHex(s: string) {
  const clean = s.replace(/[^0-9a-f]/gi, "");
  if (clean.length % 2) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * UID size announced by ATQA (ISO/IEC 14443-3, bits 7–6 of the first
 * byte: 00 single = 4 bytes, 01 double = 7, 10 triple = 10). The reader
 * returns ATQA as 2 bytes, low byte first (e.g. 04 00 for MIFARE Classic
 * 1K, 44 00 for Ultralight/NTAG).
 */
export function uidSizeFromAtqa(atqa: ArrayLike<number>) {
  const bits = ((atqa[0] ?? 0) >> 6) & 0b11;
  return bits === 0 ? 4 : bits === 1 ? 7 : 10;
}

/**
 * Likely card family from SAK (NXP AN10833 "MIFARE type identification").
 * It is a hint, not a proof: other chips can answer the same SAK.
 */
export function cardFamily(sak: number | null, atqa?: ArrayLike<number>) {
  if (sak === null) {
    return uidSizeFromAtqa(atqa ?? [0, 0]) === 7
      ? "ISO14443A, UID de 7 bytes (provável Ultralight/NTAG)"
      : "ISO14443A";
  }
  switch (sak) {
    case 0x08:
      return "MIFARE Classic 1K (provável)";
    case 0x18:
      return "MIFARE Classic 4K (provável)";
    case 0x09:
      return "MIFARE Mini (provável)";
    case 0x00:
      return "MIFARE Ultralight / NTAG (provável)";
    case 0x10:
    case 0x11:
      return "MIFARE Plus (provável)";
    case 0x20:
      return "ISO14443-4 (DESFire, cartão de pagamento ou similar)";
    case 0x28:
    case 0x38:
      return "MIFARE Classic com ISO14443-4 (provável)";
    default:
      return `ISO14443A (SAK ${hex([sak])})`;
  }
}

/** Absolute block → sector for MIFARE Classic 1K/4K. */
export const sectorOf = (block: number) =>
  block < 128 ? Math.floor(block / 4) : 32 + Math.floor((block - 128) / 16);
/** Sector trailer block (keys and access bits) of a sector. */
export const trailerOf = (sector: number) =>
  sector < 32 ? sector * 4 + 3 : 128 + (sector - 32) * 16 + 15;

/** Printable ASCII of a block (· for other bytes). */
export const ascii = (bytes: ArrayLike<number>) =>
  Array.from(bytes, (b) =>
    b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "·"
  ).join("");
