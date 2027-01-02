"use client";

import { useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Icon } from "@/lib/icons";
import { normalizeName } from "@/lib/inventory/match";
import { sendPos, useCompany, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { CARD, Pill } from "../inventory/shared";
import {
  type Flyer,
  FlyerPage,
  FlyerSheet,
  PosErrorNote,
  useFlyers,
} from "./flyer-page";

/** Every flyer of the bar in one place, and a new one from any wine. */

function Card({ flyer, onOpen }: { flyer: Flyer; onOpen: () => void }) {
  return (
    <button
      className="group space-y-2 text-left"
      onClick={onOpen}
      type="button"
    >
      <FlyerSheet
        className="w-full rounded-sm shadow-md ring-1 ring-black/5 transition-transform group-hover:-translate-y-0.5"
        flyer={flyer}
      />
      <span className="block truncate font-medium text-sm" translate="no">
        {flyer.facts.name}
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <span
          className={cn(
            "size-2 rounded-full",
            flyer.status === "approved" ? "bg-emerald-500" : "bg-amber-500"
          )}
        />
        {flyer.status === "approved" ? "Aprovado" : "Rascunho"}
      </span>
    </button>
  );
}

const GRID =
  "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6";

type Filter = "all" | "draft" | "approved";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "draft", label: "Rascunhos" },
  { id: "approved", label: "Aprovados" },
];

export function FlyersSection() {
  const list = useFlyers();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<Id<"flyers"> | null>(null);
  const [adding, setAdding] = useState(false);
  const s = normalizeName(q);
  const shown = (list ?? []).filter(
    (f) =>
      (filter === "all" || f.status === filter) &&
      (!s || normalizeName(f.facts.name ?? "").includes(s))
  );
  return (
    <div className="w-full space-y-4 p-3 sm:p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="h-10 min-w-48 flex-1"
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar flyer…"
          value={q}
        />
        {FILTERS.map((f) => (
          <Pill
            active={filter === f.id}
            key={f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </Pill>
        ))}
        <Button onClick={() => setAdding(true)}>
          <Icon className="size-4" name="IconPlusMedium" />
          Novo flyer
        </Button>
      </div>
      {list === undefined ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : null}
      {list && !shown.length ? (
        <p className={cn(CARD, "text-center text-muted-foreground text-sm")}>
          {list.length
            ? "Nenhum flyer com esse filtro."
            : "Nenhum flyer ainda. Toque em Novo flyer e escolha o vinho."}
        </p>
      ) : null}
      <div className={GRID}>
        {shown.map((f) => (
          <Card flyer={f} key={f._id} onOpen={() => setOpen(f._id)} />
        ))}
      </div>
      {adding ? (
        <PickWine
          onClose={() => setAdding(false)}
          onCreated={(id) => {
            setAdding(false);
            setOpen(id);
          }}
        />
      ) : null}
      {open ? <FlyerPage id={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function PickWine({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (id: Id<"flyers">) => void;
}) {
  const company = useCompany();
  const all = usePosQuery(api.flyers.subjects, { company });
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"wm" | "item">("wm");
  const [busy, setBusy] = useState(false);
  const s = normalizeName(q);
  // A bar without dispensers only has stock items
  const hasWm = all?.some((x) => x.kind === "wm") ?? true;
  const kind = hasWm ? only : "item";
  const list = (all ?? []).filter(
    (x) => x.kind === kind && (!s || normalizeName(x.name).includes(s))
  );
  /** Without a wine: a bottle the AI will read from the photo. */
  const create = async (x?: (typeof list)[number]) => {
    setBusy(true);
    let subject: { wmKey?: string; itemId?: Id<"invItems">; blank?: boolean } =
      { blank: true };
    if (x) {
      subject =
        x.kind === "wm"
          ? { wmKey: x.id }
          : { itemId: x.id as Id<"invItems"> };
    }
    const id = await sendPos(api.flyers.create, { company, ...subject });
    setBusy(false);
    if (id) {
      onCreated(id);
    }
  };
  return (
    <FullPage onClose={onClose} open title="Novo flyer">
      <div className="mx-auto max-w-xl space-y-3 p-4">
        <PosErrorNote />
        <Button
          className="w-full"
          disabled={busy}
          onClick={() => create()}
          size="lg"
        >
          <Icon className="size-4" name="IconCamera1" />
          Começar pela foto da garrafa
        </Button>
        <p className="text-center text-muted-foreground text-xs">
          ou escolha um vinho que o bar já tem
        </p>
        <Input
          autoFocus
          className="h-10"
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar vinho ou bebida…"
          value={q}
        />
        {hasWm ? (
          <div className="flex gap-2">
            <Pill active={kind === "wm"} onClick={() => setOnly("wm")}>
              Wine Monitor
            </Pill>
            <Pill active={kind === "item"} onClick={() => setOnly("item")}>
              Itens de estoque
            </Pill>
          </div>
        ) : null}
        {all === undefined ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : null}
        <ul className="divide-y rounded-2xl border bg-card">
          {list.map((x) => (
            <li key={`${x.kind}-${x.id}`}>
              <button
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50 disabled:opacity-50"
                disabled={busy}
                onClick={() => create(x)}
                type="button"
              >
                <span className="min-w-0 flex-1 truncate" translate="no">
                  {x.name}
                </span>
                {x.flyers ? (
                  <span className="text-muted-foreground text-xs">
                    {`Já tem ${x.flyers}`}
                  </span>
                ) : null}
                <Icon
                  className="size-4 text-muted-foreground"
                  name="IconChevronRight"
                />
              </button>
            </li>
          ))}
        </ul>
        {all && !list.length ? (
          <p className="text-center text-muted-foreground text-sm">
            Nada encontrado.
          </p>
        ) : null}
      </div>
    </FullPage>
  );
}

/** The flyers of one wine, item or product, with the button for a new one. */
export function FlyersOf({
  wmKey,
  itemId,
  productId,
}: {
  wmKey?: string;
  itemId?: Id<"invItems">;
  productId?: string;
}) {
  const company = useCompany();
  const list = useFlyers();
  const [open, setOpen] = useState<Id<"flyers"> | null>(null);
  const [busy, setBusy] = useState(false);
  // No permission for flyers: nothing to show
  if (!list) {
    return null;
  }
  const mine = list.filter(
    (f) =>
      (wmKey && f.wmKey === wmKey) ||
      (itemId && f.itemId === itemId) ||
      (productId && f.productId === productId)
  );
  const create = async () => {
    setBusy(true);
    const id = await sendPos(api.flyers.create, {
      company,
      wmKey,
      itemId,
      productId,
    });
    setBusy(false);
    if (id) {
      setOpen(id);
    }
  };
  return (
    <section className={cn(CARD, "space-y-3")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm">Flyers</h3>
        <Button
          disabled={busy}
          onClick={create}
          size="sm"
          type="button"
          variant="outline"
        >
          <Icon className="size-4" name="IconNewspaper" />
          {busy ? "Gerando…" : "Gerar flyer"}
        </Button>
      </div>
      {mine.length ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {mine.map((f) => (
            <Card flyer={f} key={f._id} onOpen={() => setOpen(f._id)} />
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">
          Nenhum flyer ainda. Ele já sai preenchido com o que o bar sabe.
        </p>
      )}
      {open ? <FlyerPage id={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
