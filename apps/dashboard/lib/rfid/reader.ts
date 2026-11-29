/**
 * Card reader services, independent of the screen:
 *
 * - ByteTransport: how bytes reach the reader (Web Serial today; a
 *   Bluetooth or Wi-Fi bridge later only needs another transport).
 * - WebSerialTransport: the SL500A-USB is a USB→serial bridge (virtual COM
 *   port, per the SL500 user manual); Chrome/Edge on a computer can open it
 *   with the Web Serial API. iPhone/iPad Safari has no Web Serial or WebUSB,
 *   and iOS only lets apps talk to MFi-certified accessories, so the SL500A
 *   cannot be used from an iPhone (see the Wine Monitor reader screen).
 * - Sl500Reader: the SL500 protocol over a transport: init, poll for a
 *   card, UID, card type, MIFARE Classic block reading with a given key.
 *   Read-only: no write command is ever sent.
 * - parseKeyboardUid: "keyboard" (HID) readers type the UID; this turns
 *   what they type into UID bytes.
 */

import {
  CMD,
  cardFamily,
  encodeFrame,
  hex,
  KEY_A,
  LIGHT,
  REQ_ALL,
  SL500_DEFAULT_BAUD,
  type Sl500Response,
  Sl500Parser,
  TYPE_ISO14443A,
  trailerOf,
  uidSizeFromAtqa,
} from "./sl500";

/* ------------------------------- transport ------------------------------- */

export interface ByteTransport {
  readonly kind: "web-serial";
  open(): Promise<void>;
  close(): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  onData(cb: (bytes: Uint8Array) => void): void;
  onClose(cb: (reason: string) => void): void;
  /** What the system says about the device (USB ids when available). */
  info(): { usbVendorId?: number; usbProductId?: number };
}

// Minimal Web Serial types (not in TypeScript's DOM lib)
type SerialPortLike = {
  open(o: {
    baudRate: number;
    dataBits?: number;
    stopBits?: number;
    parity?: string;
  }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
  addEventListener?(type: "disconnect", cb: () => void): void;
};
type SerialLike = {
  requestPort(o?: { filters?: unknown[] }): Promise<SerialPortLike>;
  addEventListener?(
    type: "disconnect",
    cb: (e: { target?: unknown }) => void
  ): void;
};

export const webSerial = (): SerialLike | null =>
  typeof navigator !== "undefined" && "serial" in navigator
    ? ((navigator as unknown as { serial: SerialLike }).serial ?? null)
    : null;

export class WebSerialTransport implements ByteTransport {
  readonly kind = "web-serial" as const;
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private dataCb: (b: Uint8Array) => void = () => undefined;
  private closeCb: (r: string) => void = () => undefined;
  private closing = false;

  constructor(private readonly baudRate = SL500_DEFAULT_BAUD) {}

  /** Asks the person to pick the reader's port (must follow a tap/click). */
  async open() {
    const serial = webSerial();
    if (!serial) {
      throw new ReaderError(
        "unsupported",
        "Este navegador não tem Web Serial (use Chrome ou Edge num computador)."
      );
    }
    try {
      this.port = await serial.requestPort();
    } catch {
      throw new ReaderError("cancelled", "Nenhuma porta escolhida.");
    }
    try {
      await this.port.open({
        baudRate: this.baudRate,
        dataBits: 8,
        stopBits: 1,
        parity: "none",
      });
    } catch (e) {
      throw new ReaderError(
        "open",
        `Não foi possível abrir a porta (${(e as Error).message}). Ela pode estar em uso por outro programa.`
      );
    }
    this.closing = false;
    serial.addEventListener?.("disconnect", (e) => {
      if (e.target === this.port) {
        this.closeCb("O leitor foi desconectado.");
      }
    });
    void this.pump();
  }

  private async pump() {
    while (this.port?.readable && !this.closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) {
            break;
          }
          if (value) {
            this.dataCb(value);
          }
        }
      } catch (e) {
        if (!this.closing) {
          this.closeCb(`Falha de comunicação: ${(e as Error).message}`);
        }
        break;
      } finally {
        this.reader.releaseLock();
        this.reader = null;
      }
    }
  }

  async write(bytes: Uint8Array) {
    const w = this.port?.writable?.getWriter();
    if (!w) {
      throw new ReaderError("io", "Porta fechada.");
    }
    try {
      await w.write(bytes);
    } finally {
      w.releaseLock();
    }
  }

  async close() {
    this.closing = true;
    await this.reader?.cancel().catch(() => undefined);
    await this.port?.close().catch(() => undefined);
    this.port = null;
  }

  onData(cb: (b: Uint8Array) => void) {
    this.dataCb = cb;
  }
  onClose(cb: (r: string) => void) {
    this.closeCb = cb;
  }
  info() {
    return this.port?.getInfo() ?? {};
  }
}

/* -------------------------------- errors --------------------------------- */

export type ReaderErrorCode =
  | "unsupported"
  | "cancelled"
  | "open"
  | "io"
  | "timeout"
  | "invalid"
  | "status"
  | "no-card"
  | "auth"
  | "not-sl500";

export class ReaderError extends Error {
  constructor(
    readonly code: ReaderErrorCode,
    message: string
  ) {
    super(message);
  }
}

/* ------------------------------ SL500 reader ----------------------------- */

export type CardRead = {
  uid: Uint8Array;
  atqa: Uint8Array;
  sak: number | null;
  family: string;
};

export type BlockRead = {
  block: number;
  sector: number;
  data: Uint8Array | null;
  error?: string;
};

export type LogLine = { at: number; dir: "→" | "←" | "!"; text: string };

/**
 * The SL500 protocol over a transport. One command at a time; each answer
 * is matched to its command code and validated (preamble, checksum,
 * status). Keys passed to readClassic() are used once and never kept.
 */
export class Sl500Reader {
  private parser = new Sl500Parser();
  private waiting: {
    command: number;
    resolve: (r: Sl500Response) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  model = "";

  constructor(
    readonly transport: ByteTransport,
    private readonly log: (l: LogLine) => void = () => undefined
  ) {
    transport.onData((bytes) => {
      for (const r of this.parser.feed(bytes)) {
        this.log({ at: Date.now(), dir: "←", text: hex(r.raw, " ") });
        const w = this.waiting;
        if (!w) {
          continue;
        }
        if (r.command !== w.command) {
          continue; // a late answer to an older command
        }
        clearTimeout(w.timer);
        this.waiting = null;
        if (!r.checksumOk) {
          w.reject(
            new ReaderError(
              "invalid",
              "Resposta inválida do leitor (checksum)."
            )
          );
        } else {
          w.resolve(r);
        }
      }
    });
  }

  /** Sends one command and waits for its answer (status not checked). */
  send(
    command: number,
    data: ArrayLike<number> = [],
    timeoutMs = 600
  ): Promise<Sl500Response> {
    const run = () =>
      new Promise<Sl500Response>((resolve, reject) => {
        const frame = encodeFrame(command, data);
        // Never log authentication keys
        this.log({
          at: Date.now(),
          dir: "→",
          text:
            command === CMD.m1Auth
              ? `${hex(frame.slice(0, 8), " ")} … (chave oculta)`
              : hex(frame, " "),
        });
        const timer = setTimeout(() => {
          this.waiting = null;
          reject(new ReaderError("timeout", "O leitor não respondeu a tempo."));
        }, timeoutMs);
        this.waiting = { command, resolve, reject, timer };
        this.transport.write(frame).catch((e) => {
          clearTimeout(timer);
          this.waiting = null;
          reject(
            e instanceof ReaderError
              ? e
              : new ReaderError("io", (e as Error).message)
          );
        });
      });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Sends a command and requires status 00. */
  async ok(command: number, data: ArrayLike<number> = [], timeoutMs?: number) {
    const r = await this.send(command, data, timeoutMs);
    if (r.status !== 0) {
      throw new ReaderError(
        "status",
        `O leitor recusou o comando ${command.toString(16).padStart(4, "0")} (status ${hex([r.status])}).`
      );
    }
    return r.data;
  }

  /** Identifies the reader and gets it ready for ISO14443A cards. */
  async init() {
    let model: Uint8Array;
    try {
      model = await this.ok(CMD.getModel, [], 1500);
    } catch (e) {
      if (e instanceof ReaderError && e.code === "timeout") {
        throw new ReaderError(
          "not-sl500",
          "Nenhuma resposta no protocolo SL500 a 19200 bps. Confira se é a porta do leitor e se ele está ligado."
        );
      }
      throw e;
    }
    this.model = String.fromCharCode(
      ...Array.from(model).filter((b) => b >= 0x20 && b < 0x7f)
    ).trim();
    await this.ok(CMD.initType, [TYPE_ISO14443A]);
    await this.ok(CMD.antenna, [0x01]);
    await this.send(CMD.light, [LIGHT.red]).catch(() => undefined);
    return this.model;
  }

  /**
   * One look for a card: Request (WUPA, all cards) → Anticollision →
   * Select for 4-byte UIDs, or the reader's Ultralight anticoll+select for
   * 7-byte UIDs. null when no card is in the field.
   */
  async poll(): Promise<CardRead | null> {
    const req = await this.send(CMD.request, [REQ_ALL], 400);
    if (req.status !== 0 || req.data.length < 2) {
      return null; // no card answered
    }
    const atqa = req.data.slice(0, 2);
    if (uidSizeFromAtqa(atqa) === 7) {
      const uid = await this.ok(CMD.ulSelect);
      if (uid.length < 7) {
        throw new ReaderError("invalid", "UID de 7 bytes incompleto.");
      }
      return {
        uid: uid.slice(0, 7),
        atqa,
        sak: null,
        family: cardFamily(null, atqa),
      };
    }
    const uid = await this.ok(CMD.anticoll);
    if (uid.length < 4) {
      throw new ReaderError("invalid", "UID incompleto na anticolisão.");
    }
    let sak: number | null = null;
    try {
      const s = await this.ok(CMD.select, uid.slice(0, 4));
      sak = s[0] ?? null;
    } catch {
      sak = null;
    }
    return { uid: uid.slice(0, 4), atqa, sak, family: cardFamily(sak, atqa) };
  }

  async feedback() {
    await this.send(CMD.beep, [8]).catch(() => undefined);
    await this.send(CMD.light, [LIGHT.green]).catch(() => undefined);
  }

  async idle() {
    await this.send(CMD.light, [LIGHT.red]).catch(() => undefined);
  }

  /**
   * MIFARE Classic: authenticates each sector with the key the person typed
   * (Key A by default) and reads its blocks. Sectors the key does not open
   * are reported as not authorized; nothing is guessed or forced.
   */
  async readClassic(
    uid: Uint8Array,
    key: Uint8Array,
    sectors: number,
    keyType = KEY_A
  ): Promise<BlockRead[]> {
    if (key.length !== 6) {
      throw new ReaderError(
        "auth",
        "A chave precisa ter 6 bytes (12 dígitos hexadecimais)."
      );
    }
    const out: BlockRead[] = [];
    for (let sector = 0; sector < sectors; sector++) {
      const trailer = trailerOf(sector);
      const first = sector < 32 ? sector * 4 : trailer - 15;
      const blocks = Array.from(
        { length: trailer - first + 1 },
        (_, i) => first + i
      );
      // After a failed authentication the card stops: wake and select it again
      const again = await this.send(CMD.request, [REQ_ALL], 400);
      if (again.status !== 0) {
        throw new ReaderError(
          "no-card",
          "O cartão saiu do leitor durante a leitura."
        );
      }
      await this.ok(CMD.anticoll);
      await this.ok(CMD.select, uid.slice(0, 4)).catch(() => undefined);
      try {
        await this.ok(CMD.m1Auth, [keyType, trailer, ...key]);
      } catch {
        for (const block of blocks) {
          out.push({
            block,
            sector,
            data: null,
            error: "Não autorizado com esta chave",
          });
        }
        continue;
      }
      for (const block of blocks) {
        try {
          const data = await this.ok(CMD.m1Read, [block]);
          out.push({ block, sector, data: data.slice(0, 16) });
        } catch (e) {
          out.push({ block, sector, data: null, error: (e as Error).message });
        }
      }
    }
    return out;
  }
}

/* --------------------------- keyboard readers ---------------------------- */

/**
 * What a keyboard (HID) reader typed → UID candidates. Readers type the UID
 * in hex (e.g. "0E0E52FC") or as a decimal number of its 4 bytes (often in
 * reversed byte order, e.g. "4232118798"); both orders are returned so the
 * card can be found either way.
 */
export function parseKeyboardUid(
  text: string
): { label: string; candidates: Uint8Array[] } | null {
  const t = text.trim();
  if (
    /^[0-9a-f]+$/i.test(t) &&
    /[a-f]/i.test(t) &&
    t.length % 2 === 0 &&
    t.length >= 8 &&
    t.length <= 20
  ) {
    const bytes = Uint8Array.from(
      t.match(/../g)?.map((x) => Number.parseInt(x, 16)) ?? []
    );
    return {
      label: "hexadecimal",
      candidates: uniq([bytes, Uint8Array.from(bytes).reverse()]),
    };
  }
  if (/^\d{6,10}$/.test(t)) {
    const n = Number(t);
    if (n > 0xffffffff) {
      return null;
    }
    const be = Uint8Array.from([
      (n >>> 24) & 0xff,
      (n >>> 16) & 0xff,
      (n >>> 8) & 0xff,
      n & 0xff,
    ]);
    return {
      label: "decimal",
      candidates: uniq([be, Uint8Array.from(be).reverse()]),
    };
  }
  if (/^[0-9a-f]{8,20}$/i.test(t) && t.length % 2 === 0) {
    const bytes = Uint8Array.from(
      t.match(/../g)?.map((x) => Number.parseInt(x, 16)) ?? []
    );
    return {
      label: "hexadecimal",
      candidates: uniq([bytes, Uint8Array.from(bytes).reverse()]),
    };
  }
  return null;
}

function uniq(list: Uint8Array[]) {
  const seen = new Set<string>();
  return list.filter((b) => {
    const k = hex(b, "");
    if (seen.has(k)) {
      return false;
    }
    seen.add(k);
    return true;
  });
}

/** The Wine Monitor card (cardId = UID in hex) of a UID, trying both byte orders. */
export function matchCard<T extends { cardId: string }>(
  cards: T[],
  candidates: Uint8Array[]
) {
  const byId = new Map(cards.map((c) => [c.cardId.toUpperCase(), c]));
  for (const c of candidates) {
    for (const k of [hex(c, ""), hex(Uint8Array.from(c).reverse(), "")]) {
      const hit = byId.get(k);
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}
