"use client";

import { type ReactNode, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { wmKey } from "@/lib/inventory/match";
import { sendPos, useCompany, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { PosErrorNote } from "./flyers/flyer-page";
import { FlyersOf } from "./flyers/gallery";
import { CARD, useOverview } from "./inventory/shared";
import { MediaPicker } from "./media-picker";
import { useCan } from "./pos-auth";

/**
 * A dispenser wine opened from the Wine Monitor: its photo (sent or taken
 * with the phone), what is known about it and its flyers. The photo lives on
 * the stock item, so the wine is first tied to one.
 */

export interface OpenWine {
  name: string;
  sku?: string;
  /** Where it is and what it sells for, already written for the screen. */
  details: { label: string; value: ReactNode }[];
}

export function WinePage({
  wine,
  onClose,
}: {
  wine: OpenWine;
  onClose: () => void;
}) {
  const company = useCompany();
  const key = wmKey(wine.sku, wine.name);
  const rows = usePosQuery(api.barcodes.context, { company, sku: key });
  const allowed = useCan()(["products", "stock"]);
  const row = rows?.find((r) => r.sku === key);
  const facts = [
    ...wine.details,
    { label: "Uva", value: row?.grape },
    { label: "Origem", value: row?.origin },
    { label: "Safra", value: row?.vintage },
    { label: "Importador", value: row?.producer },
    {
      label: "Código de barras",
      value: row?.linked ? row.barcodes.join(", ") : "",
    },
  ].filter((f) => f.value);

  let photo: ReactNode;
  if (rows === undefined) {
    photo = <Spinner />;
  } else if (row?.linked && row.itemId) {
    photo = (
      <div className="space-y-2">
        <div className="mx-auto max-w-72">
          <MediaPicker
            company={company}
            id={row.itemId}
            image={row.image ?? undefined}
            key={row.itemId}
            kinds={["image"]}
            target="item"
          />
        </div>
        <p className="text-center text-muted-foreground text-xs">
          {`Item de estoque: ${row.itemName ?? ""}`}
        </p>
      </div>
    );
  } else if (row) {
    photo = (
      <LinkItem
        candidates={row.candidates}
        guess={
          row.itemId ? { id: row.itemId, name: row.itemName ?? "" } : undefined
        }
        sku={key}
      />
    );
  } else {
    let text = "Este vinho não está mais na lista do Wine Monitor.";
    if (!allowed) {
      text = "Seu usuário não pode mudar fotos nem flyers.";
    } else if (rows === null) {
      text = "Não deu para carregar este vinho. Feche e abra de novo.";
    }
    photo = (
      <p className="text-muted-foreground text-sm">{text}</p>
    );
  }

  return (
    <FullPage
      onClose={onClose}
      open
      subtitle={wine.sku ? `#${wine.sku}` : undefined}
      title={wine.name}
    >
      <div className="mx-auto max-w-xl space-y-4 p-4">
        <PosErrorNote />
        <section className={CARD}>{photo}</section>
        <section className={CARD}>
          <dl className="divide-y text-sm">
            {facts.map((f) => (
              <div className="flex gap-4 py-2" key={f.label}>
                <dt className="w-32 shrink-0 text-muted-foreground">
                  {f.label}
                </dt>
                <dd className="min-w-0 flex-1">{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
        {row ? (
          <FlyersOf
            itemId={row.linked ? (row.itemId ?? undefined) : undefined}
            wmKey={key}
          />
        ) : null}
      </div>
    </FullPage>
  );
}

/** Which bottle of the stock this is; the photo and the barcode go there. */
function LinkItem({
  sku,
  guess,
  candidates,
}: {
  sku: string;
  guess?: { id: string; name: string };
  candidates: { id: string; name: string }[];
}) {
  const company = useCompany();
  const stock = useOverview(company);
  const [busy, setBusy] = useState(false);
  const link = async (itemId?: string) => {
    setBusy(true);
    await sendPos(api.barcodes.link, {
      company,
      sku,
      itemId: itemId as Id<"invItems"> | undefined,
    });
    setBusy(false);
  };
  const near = [
    ...(guess ? [guess] : []),
    ...candidates.filter((c) => c.id !== guess?.id),
  ].slice(0, 4);
  const wines = (stock?.items ?? []).filter(
    (i) => i.active && (i.category === "wine" || i.category === "sparkling")
  );
  return (
    <div className={cn("space-y-3", busy && "pointer-events-none opacity-60")}>
      <div>
        <h3 className="font-semibold text-sm">
          Qual item do estoque é este vinho?
        </h3>
        <p className="text-muted-foreground text-xs">
          Escolha uma vez só. A foto fica guardada no item. A mesma ligação
          serve para a baixa automática das doses no estoque, quando ela for
          ligada.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {near.map((c) => (
          <Button
            className="h-auto justify-start whitespace-normal py-2.5 text-left"
            key={c.id}
            onClick={() => link(c.id)}
            variant="outline"
          >
            {c.name}
          </Button>
        ))}
      </div>
      {wines.length ? (
        <SelectField
          aria-label="Outro item do estoque"
          onChange={(e) => e.target.value && link(e.target.value)}
          value=""
        >
          <option value="">Outro item do estoque…</option>
          {wines.map((i) => (
            <option key={i._id} value={i._id}>
              {i.name}
            </option>
          ))}
        </SelectField>
      ) : null}
      <Button className="w-full" onClick={() => link()} variant="secondary">
        Não está no estoque: criar item novo
      </Button>
    </div>
  );
}
