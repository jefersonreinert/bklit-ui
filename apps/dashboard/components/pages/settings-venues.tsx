"use client";

import { ConvexError } from "convex/values";
import { useState } from "react";
import { VenueMark } from "@/components/dashboard/scope-switcher";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/convex/_generated/api";
import { Icon } from "@/lib/icons";
import { getSession } from "@/lib/pos/store";
import { convexClient } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";
import { useVenues, type Venue } from "@/lib/venues";

/**
 * Settings → Bares: the venue registry every page reads (name, logo,
 * colour, legal data, brand, region, integrations). Adding a bar here makes
 * it appear in the bar selector, Operations, Reservas, contracts and PDFs.
 */

type Draft = Omit<Venue, "updatedAt" | "footer"> & { footer: string };

const MODULES: { key: keyof Venue["modules"]; label: string }[] = [
  { key: "wine", label: "Carta de vinhos (taça)" },
  { key: "tableo", label: "Reservas Tableo" },
  { key: "lightspeed", label: "Lightspeed" },
  { key: "wineMonitor", label: "Wine Monitor" },
];

const blank = (order: number): Draft => ({
  key: "",
  name: "",
  active: true,
  color: "#c96442",
  modules: {},
  currency: "EUR",
  timezone: "Europe/Malta",
  footer: "",
  order,
});

const toDraft = (v: Venue): Draft => ({
  ...v,
  footer: (v.footer ?? []).join("\n"),
});

const opt = (s: string | undefined) => {
  const t = (s ?? "").trim();
  return t ? t : undefined;
};

function errText(e: unknown) {
  if (e instanceof ConvexError) {
    return String(e.data);
  }
  return "Não foi possível salvar.";
}

export function VenuesCard() {
  const venues = useVenues();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [isNew, setIsNew] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Bares</CardTitle>
        <CardDescription>
          O cadastro de bares e restaurantes que todo o app usa: seletor de bar,
          Operations, Reservas, contratos e PDFs. Para abrir um bar novo,
          adicione aqui.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {venues === undefined ? (
          <p className="text-muted-foreground text-sm">Carregando…</p>
        ) : null}
        {venues === null ? (
          <p className="text-muted-foreground text-sm">
            Digite o código de acesso do painel para ver os bares.
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          {(venues ?? []).map((v) => (
            <button
              className={cn(
                "flex min-w-0 items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted",
                !v.active && "opacity-60",
                editing?.key === v.key && !isNew && "ring-2 ring-brand"
              )}
              key={v.key}
              onClick={() => {
                setIsNew(false);
                setEditing(toDraft(v));
              }}
              type="button"
            >
              <span
                className="h-10 w-1 shrink-0 rounded-full"
                style={{ background: v.color }}
              />
              <VenueMark className="size-10" venue={v} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <span className="truncate font-medium text-sm">{v.name}</span>
                <span className="truncate text-muted-foreground text-xs">
                  {[v.brand, v.region, v.active ? null : "inativo"]
                    .filter(Boolean)
                    .join(" · ") || v.key}
                </span>
              </span>
              <Icon
                className="size-4 text-muted-foreground"
                name="IconPencil"
              />
            </button>
          ))}
        </div>
        {venues ? (
          <div>
            <Button
              onClick={() => {
                setIsNew(true);
                setEditing(blank((venues?.length ?? 0) + 1));
              }}
              size="sm"
              variant="outline"
            >
              <Icon className="size-4" name="IconPlusSmall" />
              Adicionar bar
            </Button>
          </div>
        ) : null}
        {editing ? (
          <VenueForm
            draft={editing}
            isNew={isNew}
            key={`${isNew ? "new" : editing.key}`}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

function Field({
  id,
  label,
  hint,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

function VenueForm({
  draft,
  isNew,
  onClose,
}: {
  draft: Draft;
  isNew: boolean;
  onClose: () => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set =
    <K extends keyof Draft>(k: K) =>
    (value: Draft[K]) =>
      setD((p) => ({ ...p, [k]: value }));
  const text = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setD((p) => ({ ...p, [k]: e.target.value }));

  const save = async () => {
    const client = convexClient();
    if (!client) {
      setError("Banco de dados não configurado.");
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await client.mutation(api.venues.save, {
        session: getSession() ?? undefined,
        key: d.key.trim().toLowerCase(),
        name: d.name,
        active: d.active,
        color: d.color,
        tagline: opt(d.tagline),
        logo: opt(d.logo),
        logoDark: opt(d.logoDark),
        brand: opt(d.brand),
        region: opt(d.region),
        legalName: opt(d.legalName),
        address: opt(d.address),
        footer: d.footer
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean),
        currency: opt(d.currency),
        timezone: opt(d.timezone),
        tableoSlug: opt(d.tableoSlug),
        googleQuery: opt(d.googleQuery),
        modules: d.modules,
        order: Number.isFinite(Number(d.order)) ? Number(d.order) : undefined,
      });
      setSaved(true);
      if (isNew) {
        onClose();
      }
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-muted/30 p-4">
      <div className="flex items-center gap-3">
        <VenueMark className="size-10" venue={d} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {isNew ? "Novo bar" : d.name || d.key}
          </p>
          <p className="text-muted-foreground text-xs">
            {isNew
              ? "O código não muda depois: é como os dados se ligam ao bar."
              : `Código: ${d.key}`}
          </p>
        </div>
        <Button onClick={onClose} size="sm" variant="ghost">
          Fechar
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {isNew ? (
          <Field
            hint="Letras minúsculas, números e hífen (ex.: vinomad-sliema)."
            id="v-key"
            label="Código"
          >
            <Input id="v-key" onChange={text("key")} value={d.key} />
          </Field>
        ) : null}
        <Field id="v-name" label="Nome">
          <Input id="v-name" onChange={text("name")} value={d.name} />
        </Field>
        <Field id="v-tagline" label="Subtítulo">
          <Input
            id="v-tagline"
            onChange={text("tagline")}
            placeholder="Wine · Grill · Gather"
            value={d.tagline ?? ""}
          />
        </Field>
        <Field id="v-color" label="Cor">
          <div className="flex items-center gap-2">
            <input
              aria-label="Escolher cor"
              className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent"
              id="v-color"
              onChange={(e) => set("color")(e.target.value)}
              type="color"
              value={d.color}
            />
            <Input
              aria-label="Cor em hexadecimal"
              onChange={text("color")}
              value={d.color}
            />
          </div>
        </Field>
        <Field
          hint="Caminho ou link da imagem (ex.: /brands/vinomad.png)."
          id="v-logo"
          label="Logo"
        >
          <Input id="v-logo" onChange={text("logo")} value={d.logo ?? ""} />
        </Field>
        <Field
          hint="Opcional, para o tema escuro."
          id="v-logo-dark"
          label="Logo (tema escuro)"
        >
          <Input
            id="v-logo-dark"
            onChange={text("logoDark")}
            value={d.logoDark ?? ""}
          />
        </Field>
        <Field hint="Agrupa bares da mesma marca." id="v-brand" label="Marca">
          <Input
            id="v-brand"
            onChange={text("brand")}
            placeholder="The Brew"
            value={d.brand ?? ""}
          />
        </Field>
        <Field id="v-region" label="Região">
          <Input
            id="v-region"
            onChange={text("region")}
            placeholder="Malta"
            value={d.region ?? ""}
          />
        </Field>
        <Field id="v-legal" label="Razão social">
          <Input
            id="v-legal"
            onChange={text("legalName")}
            value={d.legalName ?? ""}
          />
        </Field>
        <Field id="v-address" label="Endereço">
          <Input
            id="v-address"
            onChange={text("address")}
            value={d.address ?? ""}
          />
        </Field>
        <Field id="v-currency" label="Moeda">
          <Input
            id="v-currency"
            onChange={text("currency")}
            value={d.currency ?? ""}
          />
        </Field>
        <Field id="v-tz" label="Fuso horário">
          <Input
            id="v-tz"
            onChange={text("timezone")}
            value={d.timezone ?? ""}
          />
        </Field>
        <Field hint="app.tableo.com/…" id="v-tableo" label="Tableo (slug)">
          <Input
            id="v-tableo"
            onChange={text("tableoSlug")}
            value={d.tableoSlug ?? ""}
          />
        </Field>
        <Field
          hint="Como achar o bar no Google (avaliações)."
          id="v-google"
          label="Busca no Google"
        >
          <Input
            id="v-google"
            onChange={text("googleQuery")}
            value={d.googleQuery ?? ""}
          />
        </Field>
        <Field id="v-order" label="Ordem na lista">
          <Input
            id="v-order"
            inputMode="numeric"
            onChange={(e) => set("order")(Number(e.target.value) || undefined)}
            value={d.order ?? ""}
          />
        </Field>
        <Field
          className="sm:col-span-2"
          hint="Uma linha por linha do rodapé dos PDFs (contatos)."
          id="v-footer"
          label="Rodapé do papel timbrado"
        >
          <textarea
            className="min-h-16 rounded-md border bg-transparent px-3 py-2 text-sm"
            id="v-footer"
            onChange={(e) => set("footer")(e.target.value)}
            value={d.footer}
          />
        </Field>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {MODULES.map((m) => (
          <div
            className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-sm"
            key={m.key}
          >
            {m.label}
            <Switch
              aria-label={m.label}
              checked={Boolean(d.modules[m.key])}
              onCheckedChange={(on) =>
                set("modules")({ ...d.modules, [m.key]: on })
              }
            />
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-sm">
          Bar ativo
          <Switch
            aria-label="Bar ativo"
            checked={d.active}
            onCheckedChange={(on) => set("active")(on)}
          />
        </div>
      </div>

      {error ? <p className="text-destructive text-sm">{error}</p> : null}
      {saved ? <p className="text-sm text-success">Salvo.</p> : null}
      <div className="flex gap-2">
        <Button disabled={busy} onClick={save}>
          {busy ? "Salvando…" : "Salvar"}
        </Button>
        <Button onClick={onClose} variant="outline">
          Cancelar
        </Button>
      </div>
    </div>
  );
}
