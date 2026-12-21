"use client";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { useCompany, usePosQuery } from "@/lib/pos/store";
import {
  type BlockRead,
  type CardRead,
  type LogLine,
  matchCard,
  parseKeyboardUid,
  ReaderError,
  Sl500Reader,
  WebSerialTransport,
  webSerial,
} from "@/lib/rfid/reader";
import { ascii, fromHex, hex, KEY_A, KEY_B } from "@/lib/rfid/sl500";
import { cn } from "@/lib/utils";

/**
 * Wine Monitor → Leitor de cartões: reads the UID of a 13.56 MHz card and
 * opens its Wine Monitor page (cardId = UID in hex).
 *
 * - SL500A-USB (StrongLink): a USB→serial reader, used from Chrome/Edge on
 *   a computer through Web Serial (lib/rfid). Not possible on iPhone/iPad:
 *   Safari has no Web Serial/WebUSB and iOS only talks to MFi accessories.
 * - Keyboard (HID) readers: they type the UID like a keyboard, which works
 *   on iPhone/iPad with the Lightning/USB-C to USB adapter.
 *
 * Read-only: nothing is ever written to a card. Keys typed for reading
 * MIFARE Classic memory are used once and not kept.
 */

type Mode = "sl500" | "keyboard";
type State =
  | "disconnected"
  | "detected"
  | "initializing"
  | "connected"
  | "waiting"
  | "card"
  | "reading"
  | "done"
  | "error";

const STATE_LABEL: Record<State, string> = {
  disconnected: "Desconectado",
  detected: "Dispositivo detectado",
  initializing: "Inicializando",
  connected: "Conectado",
  waiting: "Aguardando cartão",
  card: "Cartão detectado",
  reading: "Lendo cartão",
  done: "Leitura concluída",
  error: "Erro de comunicação",
};
const STATE_DOT: Record<State, string> = {
  disconnected: "bg-muted-foreground/40",
  detected: "bg-amber-500",
  initializing: "bg-amber-500 animate-pulse",
  connected: "bg-emerald-500",
  waiting: "bg-emerald-500 animate-pulse",
  card: "bg-sky-500",
  reading: "bg-sky-500 animate-pulse",
  done: "bg-emerald-600",
  error: "bg-destructive",
};

type Result = {
  at: number;
  source: "SL500A" | "Leitor teclado";
  uid: string;
  size: number;
  family: string;
  atqa?: string;
  sak?: string;
  typed?: string;
  card?: { cardId: string; label: string; balance: number } | null;
};

type Card = {
  cardId: string;
  label: string;
  balance: number;
  kind?: string;
  valid?: boolean;
};

const HISTORY_KEY = "cb:rfid:history";
const HISTORY_MAX = 50;

function loadHistory(): Result[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as Result[];
  } catch {
    return [];
  }
}
function saveHistory(list: Result[]) {
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(list.slice(0, HISTORY_MAX))
    );
  } catch {
    // private mode: history only for this visit
  }
}

const isIos = () =>
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1));

const copy = (text: string) =>
  navigator.clipboard?.writeText(text).catch(() => undefined);

export function WmCardReader({ onCard }: { onCard: (cardId: string) => void }) {
  const company = useCompany();
  const data = usePosQuery(api.winemonitor.cards, { company }) as
    | { cards: Card[] }
    | null
    | undefined;
  const cards = useMemo(() => data?.cards ?? [], [data]);
  const [mode, setMode] = useState<Mode>(() =>
    isIos() || !webSerial() ? "keyboard" : "sl500"
  );
  const [result, setResult] = useState<Result | null>(null);
  const [history, setHistory] = useState<Result[]>([]);
  useEffect(() => setHistory(loadHistory()), []);

  const record = useCallback((r: Result) => {
    setResult(r);
    setHistory((h) => {
      const next = [r, ...h].slice(0, HISTORY_MAX);
      saveHistory(next);
      return next;
    });
  }, []);

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Leitor de cartões</h3>
            <p className="text-muted-foreground text-sm">
              Aproxime um cartão do Wine Monitor para ver o UID, o tipo e abrir
              o cartão (saldo e histórico). Só leitura: nada é gravado no
              cartão.
            </p>
          </div>
          <div className="flex gap-1 rounded-full border p-1">
            {(
              [
                ["sl500", "SL500A (USB)"],
                ["keyboard", "Leitor teclado"],
              ] as const
            ).map(([id, label]) => (
              <button
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm",
                  mode === id
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-muted"
                )}
                key={id}
                onClick={() => setMode(id)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <Compatibility mode={mode} />
      </section>

      {mode === "sl500" ? (
        <Sl500Panel cards={cards} onResult={record} />
      ) : (
        <KeyboardPanel cards={cards} onResult={record} />
      )}

      {result ? <ResultCard onCard={onCard} result={result} /> : null}

      <HistoryList
        history={history}
        onClear={() => {
          setHistory([]);
          saveHistory([]);
        }}
        onPick={setResult}
      />
    </div>
  );
}

function Compatibility({ mode }: { mode: Mode }) {
  const ios = isIos();
  const serial = Boolean(webSerial());
  if (mode === "sl500") {
    return (
      <div
        className={cn(
          "mt-3 rounded-xl px-3 py-2 text-sm",
          serial
            ? "bg-muted/60"
            : "bg-amber-500/10 text-amber-900 dark:text-amber-200"
        )}
      >
        {serial ? (
          <>
            O SL500A-USB é um leitor serial (porta COM virtual). Ligue-o no
            computador, instale o driver USB do fabricante se o sistema pedir,
            toque em <b>Conectar</b> e escolha a porta do leitor (19200 bps).
          </>
        ) : ios ? (
          <>
            <b>No iPhone/iPad o SL500A não funciona.</b> O iOS só deixa apps
            falarem com acessórios certificados pela Apple (MFi) e o Safari não
            tem acesso a portas seriais/USB; o SL500A usa uma ponte USB‑serial
            que o iPhone não reconhece. No iPhone use um leitor do tipo teclado
            (aba ao lado) ou o SL500A no Chrome de um computador.
          </>
        ) : (
          <>
            Este navegador não tem Web Serial. Use o Chrome ou o Edge num
            computador (Windows, Mac ou Linux) para o SL500A.
          </>
        )}
      </div>
    );
  }
  return (
    <div className="mt-3 rounded-xl bg-muted/60 px-3 py-2 text-sm">
      Leitores de 13,56 MHz no modo <b>teclado (HID)</b> funcionam no iPhone e
      no iPad com o adaptador Lightning/USB‑C para USB: o leitor “digita” o
      número do cartão. Toque no campo abaixo e aproxime o cartão. O SL500A não
      tem esse modo.
    </div>
  );
}

/* --------------------------------- SL500 --------------------------------- */

function Sl500Panel({
  cards,
  onResult,
}: {
  cards: Card[];
  onResult: (r: Result) => void;
}) {
  const [state, setState] = useState<State>("disconnected");
  const [message, setMessage] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [usb, setUsb] = useState<{
    usbVendorId?: number;
    usbProductId?: number;
  }>({});
  const [log, setLog] = useState<LogLine[]>([]);
  const [current, setCurrent] = useState<CardRead | null>(null);
  const reader = useRef<Sl500Reader | null>(null);
  const polling = useRef(false);
  const lastUid = useRef<string | null>(null);
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  const addLog = useCallback(
    (l: LogLine) => setLog((x) => [...x.slice(-149), l]),
    []
  );

  const stopPolling = () => {
    polling.current = false;
  };

  const disconnect = useCallback(async (why?: string) => {
    polling.current = false;
    const r = reader.current;
    reader.current = null;
    await r?.transport.close();
    setState(why ? "error" : "disconnected");
    setMessage(why ?? null);
  }, []);

  useEffect(
    () => () => {
      void disconnect();
    },
    [disconnect]
  );

  const connect = async () => {
    setMessage(null);
    const transport = new WebSerialTransport();
    try {
      await transport.open();
    } catch (e) {
      setState(
        e instanceof ReaderError && e.code === "cancelled"
          ? "disconnected"
          : "error"
      );
      setMessage((e as Error).message);
      return;
    }
    setState("detected");
    setUsb(transport.info());
    const r = new Sl500Reader(transport, addLog);
    transport.onClose((why) => {
      void disconnect(why);
    });
    reader.current = r;
    setState("initializing");
    try {
      setModel(await r.init());
      setState("connected");
    } catch (e) {
      addLog({ at: Date.now(), dir: "!", text: (e as Error).message });
      await disconnect((e as Error).message);
    }
  };

  const start = async () => {
    const r = reader.current;
    if (!r || polling.current) {
      return;
    }
    polling.current = true;
    setState("waiting");
    lastUid.current = null;
    while (polling.current && reader.current === r) {
      try {
        const card = await r.poll();
        if (!card) {
          if (lastUid.current) {
            lastUid.current = null; // card left: the next one is a new read
            await r.idle();
          }
          setState("waiting");
        } else {
          const uid = hex(card.uid);
          if (uid !== lastUid.current) {
            lastUid.current = uid;
            setState("reading");
            setCurrent(card);
            await r.feedback();
            const hit = matchCard(cardsRef.current, [card.uid]);
            onResult({
              at: Date.now(),
              source: "SL500A",
              uid,
              size: card.uid.length,
              family: card.family,
              atqa: hex(card.atqa),
              sak: card.sak === null ? undefined : hex([card.sak]),
              card: hit
                ? { cardId: hit.cardId, label: hit.label, balance: hit.balance }
                : null,
            });
            setState("done");
          }
          await r.send(0x0402).catch(() => undefined); // halt
        }
      } catch (e) {
        addLog({ at: Date.now(), dir: "!", text: (e as Error).message });
        if (
          e instanceof ReaderError &&
          (e.code === "io" || e.code === "invalid")
        ) {
          setMessage((e as Error).message);
        }
      }
      await new Promise((ok) => setTimeout(ok, 250));
    }
    if (reader.current === r) {
      setState("connected");
    }
  };

  const connected =
    reader.current !== null &&
    !["disconnected", "error", "detected", "initializing"].includes(state);

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="grid gap-2 text-sm sm:grid-cols-4">
        <Fact label="Dispositivo" value="StrongLink SL500A-USB" />
        <Fact label="Modelo (do leitor)" value={model || "—"} />
        <Fact label="Frequência" value="13,56 MHz · ISO14443A" />
        <Fact
          label="USB"
          value={
            usb.usbVendorId
              ? `VID ${usb.usbVendorId.toString(16).toUpperCase().padStart(4, "0")} · PID ${(usb.usbProductId ?? 0).toString(16).toUpperCase().padStart(4, "0")}`
              : "—"
          }
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
          <span className={cn("size-2 rounded-full", STATE_DOT[state])} />
          {STATE_LABEL[state]}
        </span>
        {reader.current ? (
          <Button onClick={() => void disconnect()} size="sm" variant="outline">
            Desconectar
          </Button>
        ) : (
          <Button
            disabled={!webSerial()}
            onClick={() => void connect()}
            size="sm"
          >
            Conectar
          </Button>
        )}
        {connected ? (
          polling.current ? (
            <Button onClick={stopPolling} size="sm" variant="outline">
              Parar leitura
            </Button>
          ) : (
            <Button onClick={() => void start()} size="sm">
              Iniciar leitura
            </Button>
          )
        ) : null}
      </div>
      {state === "waiting" ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm">
          <span className="relative flex size-3">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-emerald-500" />
          </span>
          Aproxime o cartão do leitor…
        </div>
      ) : null}
      {message ? <p className="text-destructive text-sm">{message}</p> : null}

      {current && reader.current ? (
        <MemoryReader card={current} reader={reader.current} />
      ) : null}

      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">
          Registro técnico ({log.length})
        </summary>
        <pre
          className="mt-2 max-h-48 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] leading-relaxed"
          translate="no"
        >
          {log
            .map(
              (l) =>
                `${new Date(l.at).toLocaleTimeString(appLocale())} ${l.dir} ${l.text}`
            )
            .join("\n") || "—"}
        </pre>
      </details>
    </section>
  );
}

/** Step 2: MIFARE Classic blocks with a key the person types (not kept). */
function MemoryReader({
  reader,
  card,
}: {
  reader: Sl500Reader;
  card: CardRead;
}) {
  const [key, setKey] = useState("");
  const [keyType, setKeyType] = useState<number>(KEY_A);
  const [blocks, setBlocks] = useState<BlockRead[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const classic = card.sak === 0x08 || card.sak === 0x18 || card.sak === 0x09;
  if (!classic) {
    return (
      <p className="text-muted-foreground text-xs">
        Leitura de memória: disponível para MIFARE Classic. Este cartão (
        {card.family}) não é lido nesta versão.
      </p>
    );
  }
  const read = async () => {
    const k = fromHex(key);
    setError(null);
    if (!k || k.length !== 6) {
      setError("A chave precisa ter 12 dígitos hexadecimais (6 bytes).");
      return;
    }
    setBusy(true);
    try {
      setBlocks(
        await reader.readClassic(
          card.uid,
          k,
          card.sak === 0x09 ? 5 : 16,
          keyType
        )
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setKey("");
    }
  };
  return (
    <div className="space-y-2 rounded-xl border p-3">
      <p className="font-medium text-sm">Memória do cartão (MIFARE Classic)</p>
      <p className="text-muted-foreground text-xs">
        Os setores só abrem com a chave do sistema do cartão. Digite a chave
        (não fica salva); setores que ela não abre aparecem como não
        autorizados. Leitura experimental: ainda não testada com o leitor real.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <SelectField
          className="h-8 rounded-md border bg-background px-2 text-sm"
          onChange={(e) => setKeyType(Number(e.target.value))}
          value={keyType}
        >
          <option value={KEY_A}>Chave A</option>
          <option value={KEY_B}>Chave B</option>
        </SelectField>
        <Input
          autoComplete="off"
          className="h-8 w-48 font-mono"
          onChange={(e) => setKey(e.target.value)}
          placeholder="12 dígitos hex"
          type="password"
          value={key}
        />
        <Button
          disabled={busy}
          onClick={() => void read()}
          size="sm"
          variant="outline"
        >
          {busy ? "Lendo…" : "Ler memória"}
        </Button>
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      {blocks ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full font-mono text-[11px]" translate="no">
            <thead className="text-muted-foreground">
              <tr>
                <th className="text-left font-normal">Setor</th>
                <th className="text-left font-normal">Bloco</th>
                <th className="text-left font-normal">Hex</th>
                <th className="text-left font-normal">Texto</th>
              </tr>
            </thead>
            <tbody>
              {blocks.map((b) => (
                <tr className="border-t" key={b.block}>
                  <td className="py-0.5 pr-2">{b.sector}</td>
                  <td className="py-0.5 pr-2">{b.block}</td>
                  <td className="py-0.5 pr-2">
                    {b.data ? (
                      hex(b.data, " ")
                    ) : (
                      <span className="text-amber-600">{b.error}</span>
                    )}
                  </td>
                  <td className="py-0.5">{b.data ? ascii(b.data) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------- keyboard -------------------------------- */

function KeyboardPanel({
  cards,
  onResult,
}: {
  cards: Card[];
  onResult: (r: Result) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const submit = () => {
    const parsed = parseKeyboardUid(text);
    setError(null);
    if (!parsed) {
      if (text.trim()) {
        setError(
          `"${text.trim()}" não parece um UID (hexadecimal ou número do cartão).`
        );
      }
      setText("");
      return;
    }
    const hit = matchCard(cards, parsed.candidates);
    // Show the byte order that matched the Wine Monitor card, else as typed
    const uidBytes =
      (hit &&
        parsed.candidates.find(
          (c) => hex(c, "") === hit.cardId.toUpperCase()
        )) ??
      parsed.candidates[0] ??
      new Uint8Array();
    onResult({
      at: Date.now(),
      source: "Leitor teclado",
      uid: hex(uidBytes),
      size: uidBytes.length,
      family: "Não informado pelo leitor teclado",
      typed: `${text.trim()} (${parsed.label})`,
      card: hit
        ? { cardId: hit.cardId, label: hit.label, balance: hit.balance }
        : null,
    });
    setText("");
  };
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          autoComplete="off"
          className="max-w-xs font-mono"
          onChange={(e) => setText(e.target.value)}
          placeholder="Toque aqui e aproxime o cartão"
          ref={input}
          value={text}
        />
        <Button size="sm" type="submit" variant="outline">
          Buscar
        </Button>
      </form>
      <p className="text-muted-foreground text-xs">
        Também dá para digitar o número do cartão e tocar em Buscar.
      </p>
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
    </section>
  );
}

/* -------------------------------- results -------------------------------- */

function ResultCard({
  result,
  onCard,
}: {
  result: Result;
  onCard: (id: string) => void;
}) {
  const money = new Intl.NumberFormat(appLocale(), {
    style: "currency",
    currency: "EUR",
  });
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Cartão lido</h3>
        <span className="text-muted-foreground text-xs">
          {result.source} · {new Date(result.at).toLocaleString(appLocale())}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <code
          className="rounded-lg bg-muted px-3 py-2 font-mono text-lg tracking-wide"
          translate="no"
        >
          {result.uid}
        </code>
        <Button
          onClick={() => void copy(result.uid)}
          size="sm"
          variant="outline"
        >
          Copiar UID
        </Button>
      </div>
      <div className="grid gap-2 text-sm sm:grid-cols-4">
        <Fact label="Tamanho do UID" value={`${result.size} bytes`} />
        <Fact label="Tipo de cartão" value={result.family} />
        <Fact
          label="ATQA / SAK"
          value={result.atqa ? `${result.atqa} / ${result.sak ?? "—"}` : "—"}
        />
        <Fact label="Leitura" value={result.typed ?? "OK"} />
      </div>
      {result.card ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-500/10 p-3">
          <div className="text-sm">
            <p className="font-medium">
              Cartão do Wine Monitor: {result.card.label} ·{" "}
              <span translate="no">{result.card.cardId}</span>
            </p>
            <p className="text-muted-foreground">
              Saldo {money.format(result.card.balance)}
            </p>
          </div>
          <Button onClick={() => onCard(result.card?.cardId ?? "")} size="sm">
            Abrir cartão
          </Button>
        </div>
      ) : (
        <p className="rounded-xl bg-muted/60 p-3 text-sm">
          Este UID não está entre os cartões do Wine Monitor (pode ser um cartão
          novo, de outro sistema, ou a lista ainda não foi atualizada).
        </p>
      )}
    </section>
  );
}

function HistoryList({
  history,
  onPick,
  onClear,
}: {
  history: Result[];
  onPick: (r: Result) => void;
  onClear: () => void;
}) {
  if (!history.length) {
    return null;
  }
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">Histórico de leituras</h3>
        <Button onClick={onClear} size="sm" variant="ghost">
          Limpar
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        Guardado só neste aparelho (últimas {HISTORY_MAX}).
      </p>
      <ul className="divide-y text-sm">
        {history.map((h) => (
          <li
            className="flex flex-wrap items-center justify-between gap-2 py-2"
            key={`${h.at}-${h.uid}`}
          >
            <button
              className="min-w-0 flex-1 text-left"
              onClick={() => onPick(h)}
              type="button"
            >
              <span className="font-mono" translate="no">
                {h.uid}
              </span>
              <span className="block text-muted-foreground text-xs">
                {new Date(h.at).toLocaleString(appLocale())} · {h.source} ·{" "}
                {h.family}
                {h.card
                  ? ` · ${h.card.label}`
                  : " · sem cartão no Wine Monitor"}
              </span>
            </button>
            <Button
              onClick={() =>
                void copy(
                  [
                    h.uid,
                    h.family,
                    new Date(h.at).toISOString(),
                    h.card?.label ?? "",
                  ].join("\t")
                )
              }
              size="sm"
              variant="ghost"
            >
              Copiar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="truncate font-medium">{value}</p>
    </div>
  );
}
