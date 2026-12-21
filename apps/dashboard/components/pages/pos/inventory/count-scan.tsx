"use client";

import { useCallback, useEffect, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { TimeInput } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  type BarHours,
  barStatus,
  type DayHours,
  WEEKDAYS_PT,
} from "@/lib/inventory/bar-hours";
import { sendPos, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { BigStepper } from "./count-ui";
import { CARD, dateText } from "./shared";

/**
 * Add-ons of the count screen (convex/invscan.ts), on top of the count:
 * the bar open/closed by its hours, "Bipar" mode (a scan registers an item
 * once; more is added only when confirmed) and the scan history per code.
 */

/* ---------------------------------- hours --------------------------------- */

/** Re-renders every minute so open/closed follows the clock. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function BarHoursStatus({ company }: { company: string }) {
  const data = usePosQuery(api.invscan.barHours, { company });
  const now = useNow();
  const [editing, setEditing] = useState(false);
  if (!data) {
    return null;
  }
  const s = barStatus(data.hours, now);
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-2xl border px-3 py-2",
        s.open
          ? "border-amber-500/40 bg-amber-500/5"
          : "border-emerald-500/40 bg-emerald-500/5"
      )}
    >
      <span
        className={cn(
          "size-2.5 shrink-0 rounded-full",
          s.open ? "bg-amber-500" : "bg-emerald-500"
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-sm">
          {s.open ? "Bar aberto" : "Bar fechado"} · {s.label}
        </p>
        <p className="truncate text-muted-foreground text-xs">
          {s.open
            ? "As vendas ainda saem do estoque."
            : "Bom momento para contar."}
          {data.configured ? "" : " Horário padrão: ajuste o do bar."}
        </p>
      </div>
      <Button
        className="shrink-0"
        onClick={() => setEditing(true)}
        size="sm"
        variant="ghost"
      >
        Horário
      </Button>
      {editing ? (
        <HoursEditor
          company={company}
          hours={data.hours}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </div>
  );
}

function HoursEditor({
  company,
  hours,
  onClose,
}: {
  company: string;
  hours: BarHours;
  onClose: () => void;
}) {
  const [days, setDays] = useState<DayHours[]>(
    hours.days.map((d) => ({ ...d }))
  );
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<DayHours>) =>
    setDays((all) => all.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  // Monday first, as on a roster
  const order = [1, 2, 3, 4, 5, 6, 0];
  const save = async () => {
    setBusy(true);
    const ok = await sendPos(api.invscan.saveBarHours, {
      company,
      days,
      timeZone: hours.timeZone,
    });
    setBusy(false);
    if (ok !== undefined) {
      onClose();
    }
  };
  return (
    <FullPage
      footer={
        <Button className="w-full" disabled={busy} onClick={save}>
          {busy ? "Salvando…" : "Salvar horário"}
        </Button>
      }
      onClose={onClose}
      open
      subtitle="Hora de Malta. Fechar às 02:00 depois de abrir às 18:00 vira o dia."
      title="Horário do bar"
    >
      <div className="mx-auto max-w-md space-y-2 p-4">
        {order.map((i) => {
          const d = days[i];
          if (!d) {
            return null;
          }
          return (
            <div className={cn(CARD, "flex items-center gap-3 py-3")} key={i}>
              <p className="w-20 shrink-0 font-medium text-sm">
                {WEEKDAYS_PT[i]}
              </p>
              {d.closed ? (
                <p className="flex-1 text-muted-foreground text-sm">Fechado</p>
              ) : (
                <div className="flex flex-1 items-center gap-2">
                  <TimeInput
                    aria-label={`${WEEKDAYS_PT[i]} abre`}
                    className="h-9 w-24"
                    onChange={(e) => set(i, { open: e.target.value })}
                    value={d.open}
                  />
                  <span className="text-muted-foreground">–</span>
                  <TimeInput
                    aria-label={`${WEEKDAYS_PT[i]} fecha`}
                    className="h-9 w-24"
                    onChange={(e) => set(i, { close: e.target.value })}
                    value={d.close}
                  />
                </div>
              )}
              <label className="flex shrink-0 items-center gap-1.5 text-xs">
                <input
                  checked={d.closed}
                  onChange={(e) => set(i, { closed: e.target.checked })}
                  type="checkbox"
                />
                fechado
              </label>
            </div>
          );
        })}
      </div>
    </FullPage>
  );
}

/* ---------------------------------- bipar --------------------------------- */

type ScanResult = NonNullable<
  Awaited<ReturnType<typeof sendPos<typeof api.invscan.scan>>>
>;
type Duplicate = Extract<ScanResult, { status: "duplicate" }>;

const unitWord = (container: string, n: number) =>
  n === 1 ? container : `${container}s`;

function resultText(r: ScanResult) {
  if (r.status === "registered") {
    return `✓ ${r.name}: registrado com 1 ${r.container}.`;
  }
  if (r.status === "unknown") {
    return `O código ${r.code} não está em nenhum item. Cadastre-o na aba Itens.`;
  }
  return `${r.name}: já contado.`;
}

/**
 * "Bipar" mode: scan() registers a code; a repeated code opens the
 * confirmation to add more. Returns the panel to show above the list.
 */
export function useBipar(
  countId: Id<"invCounts">,
  areaId: Id<"invAreas"> | undefined
) {
  const [last, setLast] = useState<ScanResult | null>(null);
  const [dup, setDup] = useState<Duplicate | null>(null);
  const [extra, setExtra] = useState(1);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const scan = useCallback(
    async (code: string) => {
      const r = await sendPos(api.invscan.scan, { countId, areaId, code });
      if (!r) {
        return;
      }
      setLast(r);
      setNote(null);
      if (r.status === "duplicate") {
        setDup(r);
        setExtra(1);
      }
    },
    [countId, areaId]
  );

  const confirm = async () => {
    if (!dup) {
      return;
    }
    setBusy(true);
    const r = await sendPos(api.invscan.addExtra, {
      countId,
      areaId,
      itemId: dup.itemId,
      code: dup.code,
      extra,
      expectedFull: dup.full,
    });
    setBusy(false);
    if (r) {
      setNote(
        `${dup.name}: +${extra} → ${r.full} ${unitWord(dup.container, r.full)}.`
      );
      setDup(null);
    }
  };
  const skip = async () => {
    if (!dup) {
      return;
    }
    await sendPos(api.invscan.ignoreDuplicate, {
      countId,
      areaId,
      itemId: dup.itemId,
      code: dup.code,
    });
    setNote(`${dup.name}: nada somado, continua ${dup.full}.`);
    setDup(null);
  };

  const panel = (
    <div className="space-y-2">
      {dup ? (
        <div className={cn(CARD, "space-y-3 border-amber-500/50")}>
          <div>
            <p className="font-medium">{dup.name} já foi contado</p>
            <p className="text-muted-foreground text-sm">
              Está com {dup.full} {unitWord(dup.container, dup.full)} nesta
              área. O bipe repetido não somou nada. Quer adicionar mais?
            </p>
          </div>
          <BigStepper
            autoFocus
            min={1}
            onChange={setExtra}
            onEnter={() => {
              confirm().catch(() => null);
            }}
            value={extra}
          />
          <div className="flex gap-2">
            <Button className="h-12 flex-1" disabled={busy} onClick={confirm}>
              Adicionar +{extra} → {dup.full + extra}
            </Button>
            <Button className="h-12" onClick={skip} variant="outline">
              Não somar
            </Button>
          </div>
        </div>
      ) : null}
      {!dup && last ? (
        <p className={cn(CARD, "py-3 text-sm")}>{note ?? resultText(last)}</p>
      ) : null}
    </div>
  );

  return { scan, panel, waiting: Boolean(dup) };
}

/* --------------------------------- history -------------------------------- */

const KIND: Record<string, { label: string; tone: string }> = {
  registered: {
    label: "registrado",
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  duplicate: {
    label: "repetido, não somou",
    tone: "text-amber-600 dark:text-amber-400",
  },
  added: { label: "somado", tone: "text-sky-600 dark:text-sky-400" },
  ignored: { label: "não somar", tone: "text-muted-foreground" },
  unknown: { label: "código desconhecido", tone: "text-destructive" },
};

export function ScanHistory({
  countId,
  onClose,
}: {
  countId: Id<"invCounts">;
  onClose: () => void;
}) {
  const groups = usePosQuery(api.invscan.history, { countId });
  const [q, setQ] = useState("");
  const [confirmAll, setConfirmAll] = useState(false);
  const clear = (code?: string) =>
    sendPos(api.invscan.clearHistory, { countId, ...(code ? { code } : {}) });
  const s = q.trim().toLowerCase();
  const shown = (groups ?? []).filter(
    (g) => !s || g.code.includes(s) || (g.name ?? "").toLowerCase().includes(s)
  );
  return (
    <FullPage
      footer={
        groups?.length ? (
          <ClearAll
            confirming={confirmAll}
            onAsk={setConfirmAll}
            onClear={async () => {
              await clear();
              setConfirmAll(false);
            }}
          />
        ) : null
      }
      onClose={onClose}
      open
      subtitle="Limpar o histórico não muda nada do que já foi contado."
      title="Histórico de bipes"
    >
      <div className="mx-auto max-w-md space-y-3 p-4">
        <Input
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar código ou item…"
          value={q}
        />
        {groups !== undefined && shown.length === 0 ? (
          <p className="text-center text-muted-foreground text-sm">
            Nenhum bipe ainda.
          </p>
        ) : null}
        {shown.map((g) => (
          <div className={cn(CARD, "space-y-2")} key={g.code}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-sm">
                  {g.name ?? "Código sem item"}
                </p>
                <p className="font-mono text-muted-foreground text-xs">
                  {g.code}
                </p>
              </div>
              <div className="shrink-0 text-right text-xs">
                <p className="font-medium tabular-nums">
                  {g.counted
                    ? `${g.counted.full} ${unitWord(g.container ?? "un", g.counted.full)}`
                    : "—"}
                </p>
                <p className="text-muted-foreground">contado agora</p>
              </div>
            </div>
            <ul className="space-y-1 text-xs">
              {g.scans.map((x) => {
                const k = KIND[x.kind] ?? { label: x.kind, tone: "" };
                return (
                  <li
                    className="flex items-center justify-between gap-2"
                    key={x.id}
                  >
                    <span className={k.tone}>
                      {k.label}
                      {x.extra ? ` +${x.extra}` : ""}
                      {x.fullAfter !== null && x.kind !== "unknown"
                        ? ` → ${x.fullAfter}`
                        : ""}
                    </span>
                    <span className="text-muted-foreground">
                      {dateText(x.at)} · {x.userName}
                      {x.barOpen ? " · bar aberto" : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
            <Button onClick={() => clear(g.code)} size="sm" variant="ghost">
              Limpar histórico deste código
            </Button>
          </div>
        ))}
      </div>
    </FullPage>
  );
}

function ClearAll({
  confirming,
  onAsk,
  onClear,
}: {
  confirming: boolean;
  onAsk: (v: boolean) => void;
  onClear: () => void;
}) {
  if (!confirming) {
    return (
      <Button className="w-full" onClick={() => onAsk(true)} variant="outline">
        Limpar todo o histórico
      </Button>
    );
  }
  return (
    <div className="flex gap-2">
      <Button className="flex-1" onClick={onClear} variant="destructive">
        Limpar todo o histórico
      </Button>
      <Button onClick={() => onAsk(false)} variant="ghost">
        Cancelar
      </Button>
    </div>
  );
}
