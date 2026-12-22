"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { PanelUnlock } from "@/components/dashboard/panel-unlock";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { savePdf } from "@/lib/hr/contract-pdf";
import { Icon, type IconName } from "@/lib/icons";
import { blankSheetPdf, fillingPdf, kitPdf } from "@/lib/ops/sheet-pdf";
import { FREQUENCY_LABEL, type Frequency } from "@/lib/ops/templates";
import { useScopePick } from "@/lib/scope";
import { cn } from "@/lib/utils";
import {
  sheetVenue,
  useActiveVenues,
  useVenueMap,
  venueLogo,
} from "@/lib/venues";
import { Notice, TelegramProvider } from "../telegram/telegram-shared";
import { ContractsTab } from "./ops-contracts";

/**
 * Operations: per venue, departments, cleaning and closing checklists
 * (filled in the app or printed with the venue's colour logo), their
 * history, and department documents.
 */

type Overview = NonNullable<FunctionReturnType<typeof api.ops.overview>>;
type Form = Overview["forms"][number];
type Dept = Overview["departments"][number];

const today = () => new Date().toISOString().slice(0, 10);
const fileName = (s: string) =>
  `${s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.pdf`;

export function OpsPage() {
  return (
    <TelegramProvider
      fallback={
        <Notice>
          Operations usa o banco central do painel, indisponível agora.
        </Notice>
      }
    >
      <Ops />
    </TelegramProvider>
  );
}

type Tab = "forms" | "history" | "docs" | "depts" | "contracts";

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: "forms", label: "Formulários", icon: "IconChecklist" },
  { id: "history", label: "Histórico", icon: "IconHistory" },
  { id: "docs", label: "Documentos", icon: "IconFileText" },
  { id: "depts", label: "Departamentos", icon: "IconFolders" },
  { id: "contracts", label: "Contratos", icon: "IconPeople" },
];

function VenueLogo({
  company,
  className,
}: {
  company: string;
  className?: string;
}) {
  const venue = sheetVenue(useVenueMap()[company], company);
  const logo = venueLogo(venue);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-foreground/10",
        className
      )}
    >
      {logo ? (
        // biome-ignore lint/performance/noImgElement: static brand file
        <img
          alt=""
          className="max-h-full max-w-full object-contain"
          height={32}
          src={logo}
          width={32}
        />
      ) : (
        <span
          className="font-semibold text-sm"
          style={{ color: venue?.accent }}
        >
          {(venue?.name ?? company).slice(0, 2).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function Stat({
  icon,
  label,
  value,
  hint,
}: {
  icon: IconName;
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-card p-3 sm:p-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
        <Icon className="size-5" name={icon} />
      </span>
      <div className="min-w-0">
        <p className="truncate text-muted-foreground text-xs">{label}</p>
        <p className="font-semibold text-xl tabular-nums leading-tight">
          {value}
        </p>
        {hint ? (
          <p className="truncate text-muted-foreground text-xs">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}

function Ops() {
  const venues = useActiveVenues() ?? [];
  // The bar chosen at the top of the sidebar (global for the whole app)
  const [picked, setCompany] = useScopePick("");
  const company =
    picked && venues.some((v) => v.key === picked)
      ? picked
      : (venues[0]?.key ?? "main");
  const [tab, setTab] = useState<Tab>("forms");
  const data = useQuery(api.ops.overview, { company });
  const history = useQuery(api.ops.history, { company });
  if (data === null) {
    return <PanelUnlock what="usar Operations" />;
  }
  const day = today();
  const filledToday = history?.filter((s) => s.day === day) ?? [];
  const complete = filledToday.filter(
    (s) => s.done.length >= s.items.length
  ).length;
  const counts: Partial<Record<Tab, number>> = data
    ? {
        forms: data.forms.length,
        history: history?.length,
        docs: data.documents.length,
        depts: data.departments.length,
      }
    : {};

  return (
    <div className="flex w-full flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h2 className="font-semibold text-2xl tracking-tight">Operations</h2>
        <p className="max-w-3xl text-muted-foreground text-sm">
          Checklists de limpeza e fechamento, departamentos, documentos e
          contratos de trabalho de cada bar. Preencha no app ou imprima em PDF
          com o logo do bar.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {venues.map(({ key: c, color, name }) => {
          const active = company === c;
          return (
            <button
              aria-pressed={active}
              className={cn(
                "group relative flex items-center gap-3 overflow-hidden rounded-2xl border bg-card p-2.5 text-left transition-all sm:p-3",
                active
                  ? "border-foreground/40 shadow-sm ring-2 ring-foreground/80"
                  : "hover:border-foreground/20 hover:bg-muted/40"
              )}
              key={c}
              onClick={() => setCompany(c)}
              type="button"
            >
              <span
                className="absolute inset-y-0 left-0 w-1"
                style={{ background: color }}
              />
              <VenueLogo className="size-10 sm:size-11" company={c} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-sm">
                  {name}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  {active ? "Selecionado" : "Abrir"}
                </span>
              </span>
              {active ? (
                <Icon className="size-4 shrink-0" name="IconCheckmark2Small" />
              ) : null}
            </button>
          );
        })}
      </div>

      {data ? (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Stat
            hint={`${data.departments.length} departamentos`}
            icon="IconChecklist"
            label="Formulários"
            value={data.forms.length}
          />
          <Stat
            hint={`${complete} completos`}
            icon="IconCheckCircle2"
            label="Preenchidos hoje"
            value={history ? filledToday.length : "…"}
          />
          <Stat
            hint="últimos registros"
            icon="IconHistory"
            label="Histórico"
            value={history ? history.length : "…"}
          />
          <Stat
            hint="manuais, licenças, guias"
            icon="IconFileText"
            label="Documentos"
            value={data.documents.length}
          />
        </div>
      ) : null}

      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div className="flex w-max gap-1 rounded-xl border bg-muted/40 p-1">
          {TABS.map((t) => {
            const active = tab === t.id;
            const n = counts[t.id];
            return (
              <button
                className={cn(
                  "flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors",
                  active
                    ? "bg-background font-medium shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
                key={t.id}
                onClick={() => setTab(t.id)}
                type="button"
              >
                <Icon className="size-4" name={t.icon} />
                {t.label}
                {n ? (
                  <span className="rounded-full bg-foreground/10 px-1.5 text-[11px] tabular-nums">
                    {n}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {data === undefined ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          {tab === "forms" ? <FormsTab company={company} data={data} /> : null}
          {tab === "history" ? (
            <HistoryTab company={company} data={data} />
          ) : null}
          {tab === "docs" ? <DocsTab company={company} data={data} /> : null}
          {tab === "depts" ? <DeptsTab company={company} data={data} /> : null}
          {tab === "contracts" ? <ContractsTab company={company} /> : null}
        </>
      )}
    </div>
  );
}

/* --------------------------------- forms ---------------------------------- */

function deptName(data: Overview, id: Id<"opsDepartments">) {
  return data.departments.find((d) => d.id === id)?.name ?? "";
}

function FormsTab({ company, data }: { company: string; data: Overview }) {
  const seed = useMutation(api.ops.seed);
  const [filling, setFilling] = useState<Form | null>(null);
  const [editing, setEditing] = useState<Form | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const venue = sheetVenue(useVenueMap()[company], company);
  const history = useQuery(api.ops.history, { company });
  const lastOf = useMemo(() => {
    const m = new Map<string, NonNullable<typeof history>[number]>();
    for (const h of history ?? []) {
      const prev = m.get(h.formId as string);
      if (!prev || h.day > prev.day) {
        m.set(h.formId as string, h);
      }
    }
    return m;
  }, [history]);

  const print = async (f: Form) => {
    setBusy(f.id);
    try {
      const blob = await blankSheetPdf(
        { ...f, department: deptName(data, f.departmentId) },
        venue
      );
      await savePdf(blob, fileName(`${venue.name} ${f.title}`));
    } finally {
      setBusy(null);
    }
  };

  const printKit = async () => {
    setBusy("kit");
    try {
      const sections = data.departments.map((d) => ({
        department: d.name,
        forms: data.forms
          .filter((f) => f.departmentId === d.id)
          .map((f) => ({ ...f, department: d.name })),
      }));
      await savePdf(
        await kitPdf(sections, venue),
        fileName(`${venue.name} operations kit`)
      );
    } finally {
      setBusy(null);
    }
  };

  if (data.forms.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-muted">
          <Icon className="size-7" name="IconChecklist" />
        </span>
        <div className="max-w-md space-y-1">
          <p className="font-semibold">Nenhum formulário em {venue.name}</p>
          <p className="text-muted-foreground text-sm">
            Crie os modelos prontos (banheiros, cozinha, bar, salão e
            fechamentos do gerente) e depois ajuste como quiser.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => seed({ company })}>
            <Icon className="size-4" name="IconSparklesSoft" />
            Criar modelos prontos
          </Button>
          {data.departments.length ? (
            <Button onClick={() => setEditing("new")} variant="outline">
              Formulário em branco
            </Button>
          ) : null}
        </div>
        {editing ? (
          <FormEditor
            company={company}
            data={data}
            form={null}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setEditing("new")} size="sm">
          <Icon className="size-4" name="IconPlusSmall" />
          Novo formulário
        </Button>
        <Button
          disabled={busy === "kit"}
          onClick={printKit}
          size="sm"
          variant="outline"
        >
          <Icon className="size-4" name="IconPrinter" />
          {busy === "kit" ? "Montando o kit…" : "Kit completo (PDF)"}
        </Button>
        <Button onClick={() => seed({ company })} size="sm" variant="ghost">
          Adicionar modelos que faltam
        </Button>
      </div>
      {data.departments.map((d) => {
        const forms = data.forms.filter((f) => f.departmentId === d.id);
        if (forms.length === 0) {
          return null;
        }
        return (
          <section className="flex flex-col gap-3" key={d.id}>
            <div className="flex items-center gap-2">
              <span
                className="size-2 rounded-full"
                style={{ background: venue.accent }}
              />
              <p className="font-semibold">{d.name}</p>
              <span className="text-muted-foreground text-xs">
                {forms.length}{" "}
                {forms.length === 1 ? "formulário" : "formulários"}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {forms.map((f) => {
                const last = lastOf.get(f.id as string);
                return (
                  <div
                    className="group flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md"
                    key={f.id}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          background: `color-mix(in oklab, ${venue.accent} 14%, transparent)`,
                          color: venue.accent,
                        }}
                      >
                        <Icon className="size-5" name="IconChecklist" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-sm leading-snug">
                          {f.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded-full bg-muted px-2 py-0.5">
                            {FREQUENCY_LABEL[f.frequency]}
                          </span>
                          <span className="text-muted-foreground">
                            {f.items.length} itens
                          </span>
                        </div>
                      </div>
                      <Button
                        aria-label="Editar formulário"
                        className="opacity-60 group-hover:opacity-100"
                        onClick={() => setEditing(f)}
                        size="icon-sm"
                        variant="ghost"
                      >
                        <Icon className="size-4" name="IconPencil" />
                      </Button>
                    </div>
                    <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
                      <Icon className="size-3.5" name="IconClock" />
                      {last
                        ? `Último: ${last.day.split("-").reverse().join("/")}${last.slot ? ` ${last.slot}` : ""} · ${last.by}`
                        : "Ainda não preenchido"}
                    </p>
                    <div className="mt-auto flex gap-2">
                      <Button
                        className="flex-1"
                        onClick={() => setFilling(f)}
                        size="sm"
                      >
                        <Icon className="size-4" name="IconCheckCircle2" />
                        Preencher
                      </Button>
                      <Button
                        disabled={busy === f.id}
                        onClick={() => print(f)}
                        size="sm"
                        variant="outline"
                      >
                        <Icon className="size-4" name="IconFilePdf" />
                        {busy === f.id ? "Gerando…" : "PDF"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
      {filling ? (
        <FillSheet
          company={company}
          form={filling}
          onClose={() => setFilling(null)}
        />
      ) : null}
      {editing ? (
        <FormEditor
          company={company}
          data={data}
          form={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

const NAME_KEY = "ops:by";
const readName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
};

function FillSheet({
  company,
  form,
  onClose,
}: {
  company: string;
  form: Form;
  onClose: () => void;
}) {
  const submit = useMutation(api.ops.submit);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [by, setBy] = useState(readName);
  const [day, setDay] = useState(today);
  const [slot, setSlot] = useState(() => {
    const h = `${String(new Date().getHours()).padStart(2, "0")}:00`;
    return form.slots.includes(h) ? h : (form.slots[0] ?? "");
  });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const toggle = (id: string) => {
    const next = new Set(done);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setDone(next);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await submit({
        company,
        formId: form.id,
        by,
        day,
        slot: form.frequency === "log" ? slot : undefined,
        done: [...done],
        notes: notes || undefined,
      });
      try {
        localStorage.setItem(NAME_KEY, by);
      } catch {
        // private mode
      }
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não salvou.");
    }
  };

  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open>
      <SheetContent
        className="acrylic w-full! gap-0 overflow-y-auto bg-popover sm:max-w-lg!"
        side="right"
      >
        <SheetHeader className="border-b p-5">
          <SheetTitle>{form.title}</SheetTitle>
          <SheetDescription>{FREQUENCY_LABEL[form.frequency]}</SheetDescription>
        </SheetHeader>
        {saved ? (
          <div className="flex flex-col gap-3 p-5">
            <p className="rounded-xl bg-emerald-500/10 p-3 text-sm">
              Salvo: {done.size} de {form.items.length} itens feitos.
            </p>
            <Button onClick={onClose}>Fechar</Button>
          </div>
        ) : (
          <form className="flex flex-col gap-4 p-5" onSubmit={save}>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-sm" htmlFor="op-day">
                Data
                <DateInput
                  id="op-day"
                  onChange={(e) => setDay(e.target.value)}
                  value={day}
                />
              </label>
              {form.frequency === "log" ? (
                <label
                  className="flex flex-col gap-1 text-sm"
                  htmlFor="op-slot"
                >
                  Horário
                  <SelectField
                    className="h-9 rounded-md border bg-transparent px-2"
                    id="op-slot"
                    onChange={(e) => setSlot(e.target.value)}
                    value={slot}
                  >
                    {form.slots.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </SelectField>
                </label>
              ) : null}
            </div>
            <ul className="flex flex-col divide-y rounded-2xl border">
              {form.items.map((it) => (
                <li key={it.id}>
                  <label className="flex items-start gap-3 p-3 text-sm">
                    <input
                      checked={done.has(it.id)}
                      className="mt-0.5 size-5"
                      onChange={() => toggle(it.id)}
                      type="checkbox"
                    />
                    {it.text}
                  </label>
                </li>
              ))}
            </ul>
            <Button
              onClick={() => setDone(new Set(form.items.map((i) => i.id)))}
              size="sm"
              type="button"
              variant="ghost"
            >
              Marcar tudo
            </Button>
            <label className="flex flex-col gap-1 text-sm" htmlFor="op-by">
              Quem fez
              <Input
                id="op-by"
                onChange={(e) => setBy(e.target.value)}
                placeholder="Nome"
                value={by}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm" htmlFor="op-notes">
              Observações (opcional)
              <textarea
                className="min-h-20 rounded-md border bg-transparent p-2"
                id="op-notes"
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: acabou o sabonete, torneira pingando…"
                value={notes}
              />
            </label>
            {error ? <p className="text-destructive text-sm">{error}</p> : null}
            <Button type="submit">Salvar</Button>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}

const ITEM_ID = /^i(\d+)$/;

/** Items from text lines, keeping the ids of lines that already existed. */
function itemsFrom(lines: string[], old: Form["items"]) {
  let next = Math.max(
    0,
    ...old.map((i) => Number(ITEM_ID.exec(i.id)?.[1] ?? 0))
  );
  return lines.map((text) => {
    const same = old.find((i) => i.text === text);
    if (same) {
      return same;
    }
    next += 1;
    return { id: `i${next}`, text };
  });
}

function FormEditor({
  company,
  data,
  form,
  onClose,
}: {
  company: string;
  data: Overview;
  form: Form | null;
  onClose: () => void;
}) {
  const save = useMutation(api.ops.saveForm);
  const remove = useMutation(api.ops.deleteForm);
  const [title, setTitle] = useState(form?.title ?? "");
  const [departmentId, setDept] = useState<string>(
    form?.departmentId ?? data.departments[0]?.id ?? ""
  );
  const [frequency, setFrequency] = useState<Frequency>(
    form?.frequency ?? "daily"
  );
  const [items, setItems] = useState(
    (form?.items ?? []).map((i) => i.text).join("\n")
  );
  const [slots, setSlots] = useState((form?.slots ?? []).join(", "));
  const [note, setNote] = useState(form?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const lines = items
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      await save({
        company,
        id: form?.id,
        departmentId: departmentId as Id<"opsDepartments">,
        title,
        frequency,
        items: itemsFrom(lines, form?.items ?? []),
        slots:
          frequency === "log"
            ? slots
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined,
        note,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não salvou.");
    }
  };

  return (
    <Sheet onOpenChange={(o) => (o ? null : onClose())} open>
      <SheetContent
        className="acrylic w-full! gap-0 overflow-y-auto bg-popover sm:max-w-lg!"
        side="right"
      >
        <SheetHeader className="border-b p-5">
          <SheetTitle>
            {form ? "Editar formulário" : "Novo formulário"}
          </SheetTitle>
          <SheetDescription>
            Um item por linha. Os textos saem no PDF.
          </SheetDescription>
        </SheetHeader>
        <form className="flex flex-col gap-4 p-5 text-sm" onSubmit={submit}>
          <label className="flex flex-col gap-1" htmlFor="fe-title">
            Título
            <Input
              id="fe-title"
              onChange={(e) => setTitle(e.target.value)}
              value={title}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1" htmlFor="fe-dept">
              Departamento
              <SelectField
                className="h-9 rounded-md border bg-transparent px-2"
                id="fe-dept"
                onChange={(e) => setDept(e.target.value)}
                value={departmentId}
              >
                {data.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </SelectField>
            </label>
            <label className="flex flex-col gap-1" htmlFor="fe-freq">
              Frequência
              <SelectField
                className="h-9 rounded-md border bg-transparent px-2"
                id="fe-freq"
                onChange={(e) => setFrequency(e.target.value as Frequency)}
                value={frequency}
              >
                {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => (
                  <option key={f} value={f}>
                    {FREQUENCY_LABEL[f]}
                  </option>
                ))}
              </SelectField>
            </label>
          </div>
          <label className="flex flex-col gap-1" htmlFor="fe-items">
            Itens (um por linha)
            <textarea
              className="min-h-48 rounded-md border bg-transparent p-2"
              id="fe-items"
              onChange={(e) => setItems(e.target.value)}
              value={items}
            />
          </label>
          {frequency === "log" ? (
            <label className="flex flex-col gap-1" htmlFor="fe-slots">
              Horários (separados por vírgula)
              <Input
                id="fe-slots"
                onChange={(e) => setSlots(e.target.value)}
                placeholder="10:00, 11:00, 12:00"
                value={slots}
              />
            </label>
          ) : null}
          <label className="flex flex-col gap-1" htmlFor="fe-note">
            Instrução no rodapé (opcional)
            <Input
              id="fe-note"
              onChange={(e) => setNote(e.target.value)}
              value={note}
            />
          </label>
          {error ? <p className="text-destructive">{error}</p> : null}
          <Button type="submit">Salvar</Button>
          {form ? (
            <Button
              onClick={async () => {
                if (confirm) {
                  await remove({ company, id: form.id });
                  onClose();
                }
                setConfirm(true);
              }}
              type="button"
              variant={confirm ? "destructive" : "ghost"}
            >
              {confirm
                ? "Toque de novo para apagar (o histórico fica)"
                : "Apagar formulário"}
            </Button>
          ) : null}
        </form>
      </SheetContent>
    </Sheet>
  );
}

/* -------------------------------- history --------------------------------- */

function HistoryTab({ company, data }: { company: string; data: Overview }) {
  const rows = useQuery(api.ops.history, { company });
  const [open, setOpen] = useState<string | null>(null);
  const venue = sheetVenue(useVenueMap()[company], company);
  const deptOf = useMemo(() => {
    const m = new Map(
      data.forms.map((f) => [f.id as string, deptName(data, f.departmentId)])
    );
    return (formId: string) => m.get(formId) ?? "";
  }, [data]);
  if (!rows) {
    return <p className="text-muted-foreground text-sm">Carregando…</p>;
  }
  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/60 px-6 py-12 text-center">
        <Icon className="size-7 text-muted-foreground" name="IconHistory" />
        <p className="text-muted-foreground text-sm">
          Nenhum formulário preenchido ainda.
        </p>
      </div>
    );
  }
  return (
    <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
      {rows.map((s) => {
        const total = s.items.length;
        const missing = s.items.filter((i) => !s.done.includes(i.id));
        return (
          <li
            className="p-3 text-sm transition-colors hover:bg-muted/30 sm:px-4"
            key={s.id}
          >
            <button
              className="flex w-full items-center justify-between gap-3 text-left"
              onClick={() => setOpen(open === s.id ? null : s.id)}
              type="button"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.title}</span>
                <span className="block truncate text-muted-foreground text-xs">
                  {s.day.split("-").reverse().join("/")}
                  {s.slot ? ` ${s.slot}` : ""} · {s.by}
                  {deptOf(s.formId) ? ` · ${deptOf(s.formId)}` : ""}
                </span>
              </span>
              <span className="hidden h-1.5 w-32 overflow-hidden rounded-full bg-muted sm:block">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    missing.length ? "bg-amber-500" : "bg-emerald-500"
                  )}
                  style={{
                    width: `${total ? (s.done.length / total) * 100 : 0}%`,
                  }}
                />
              </span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-xs",
                  missing.length
                    ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                )}
              >
                {s.done.length}/{total}
              </span>
            </button>
            {open === s.id ? (
              <div className="mt-2 flex flex-col gap-2">
                {missing.length ? (
                  <p className="text-amber-800 dark:text-amber-200">
                    Não feito: {missing.map((m) => m.text).join("; ")}
                  </p>
                ) : null}
                {s.notes ? (
                  <p className="text-muted-foreground">Obs.: {s.notes}</p>
                ) : null}
                <Button
                  className="self-start"
                  onClick={async () =>
                    savePdf(
                      await fillingPdf(s, venue, deptOf(s.formId)),
                      fileName(`${s.title} ${s.day}`)
                    )
                  }
                  size="sm"
                  variant="outline"
                >
                  PDF deste registro
                </Button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------- documents -------------------------------- */

function HandbookCard({ company }: { company: string }) {
  const [busy, setBusy] = useState(false);
  const venue = sheetVenue(useVenueMap()[company], company);
  const download = async () => {
    setBusy(true);
    try {
      const { handbookPdf } = await import("@/lib/ops/handbook-pdf");
      await savePdf(
        await handbookPdf(venue, venue.legal ?? venue.name),
        fileName(`${venue.name} employee handbook`)
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4 sm:flex-row sm:items-center">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted">
        <Icon className="size-6" name="IconFilePdf" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Employee Handbook · {venue.name}</p>
        <p className="text-muted-foreground text-sm">
          Manual do funcionário em inglês (~28 páginas): valores, regras de
          ouro, emprego e leis de Malta, passos do serviço, álcool, alergênicos,
          segurança, caixa e gorjetas, uniforme, conduta, disciplina e página de
          ciência para assinar.
        </p>
      </div>
      <Button disabled={busy} onClick={download}>
        {busy ? "Montando…" : "Baixar manual (PDF)"}
      </Button>
    </div>
  );
}

function DocsTab({ company, data }: { company: string; data: Overview }) {
  const uploadUrl = useMutation(api.ops.uploadUrl);
  const add = useMutation(api.ops.addDocument);
  const remove = useMutation(api.ops.deleteDocument);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dept, setDept] = useState<string>(data.departments[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!(file && dept)) {
      setStatus("Escolha o departamento e o arquivo.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setStatus("Arquivo maior que 20 MB.");
      return;
    }
    setStatus("Enviando…");
    try {
      const mimeType = file.type || "application/octet-stream";
      const res = await fetch(await uploadUrl({}), {
        method: "POST",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await add({
        company,
        departmentId: dept as Id<"opsDepartments">,
        title: title || file.name,
        storageId,
        fileName: file.name,
        mimeType,
      });
      setTitle("");
      if (fileRef.current) {
        fileRef.current.value = "";
      }
      setStatus("Enviado.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Falhou.");
    }
  };

  if (data.departments.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <HandbookCard company={company} />
        <p className="text-muted-foreground text-sm">
          Crie um departamento para guardar documentos.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <HandbookCard company={company} />
        <form
          className="flex flex-col gap-3 rounded-2xl border bg-card p-4 text-sm"
          onSubmit={upload}
        >
          <p className="font-medium">Adicionar documento</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <SelectField
              aria-label="Departamento"
              className="h-9 rounded-md border bg-transparent px-2"
              onChange={(e) => setDept(e.target.value)}
              value={dept}
            >
              {data.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>
            <Input
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título (ex.: Manual de alergênicos)"
              value={title}
            />
          </div>
          <input
            accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx"
            ref={fileRef}
            type="file"
          />
          <div className="flex items-center gap-3">
            <Button size="sm" type="submit">
              Enviar
            </Button>
            {status ? (
              <span className="text-muted-foreground">{status}</span>
            ) : null}
          </div>
        </form>
      </div>
      {data.departments.map((d) => {
        const docs = data.documents.filter((x) => x.departmentId === d.id);
        if (docs.length === 0) {
          return null;
        }
        return (
          <section className="flex flex-col gap-2" key={d.id}>
            <p className="font-semibold">{d.name}</p>
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {docs.map((doc) => (
                <li
                  className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm"
                  key={doc.id}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
                    <Icon className="size-4" name="IconFileText" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {doc.title}
                  </span>
                  {doc.url ? (
                    <a
                      className="underline"
                      href={doc.url}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      Abrir
                    </a>
                  ) : null}
                  <Button
                    onClick={() => {
                      if (confirm === doc.id) {
                        remove({ company, id: doc.id });
                        setConfirm(null);
                      } else {
                        setConfirm(doc.id);
                      }
                    }}
                    size="sm"
                    variant={confirm === doc.id ? "destructive" : "ghost"}
                  >
                    {confirm === doc.id ? "Confirmar" : "Apagar"}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ------------------------------ departments ------------------------------- */

function DeptRow({ company, d }: { company: string; d: Dept }) {
  const save = useMutation(api.ops.saveDepartment);
  const remove = useMutation(api.ops.deleteDepartment);
  const [name, setName] = useState(d.name);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="flex flex-col gap-1 rounded-2xl border bg-card p-3">
      <div className="flex items-center gap-2">
        <Input onChange={(e) => setName(e.target.value)} value={name} />
        <Button
          disabled={name.trim() === d.name || !name.trim()}
          onClick={() => save({ company, id: d.id, name })}
          size="sm"
          variant="outline"
        >
          Renomear
        </Button>
        <Button
          onClick={async () => {
            if (!confirm) {
              setConfirm(true);
              return;
            }
            setError(null);
            try {
              await remove({ company, id: d.id });
            } catch (err) {
              setError(err instanceof Error ? err.message : "Falhou.");
              setConfirm(false);
            }
          }}
          size="sm"
          variant={confirm ? "destructive" : "ghost"}
        >
          {confirm ? "Confirmar" : "Apagar"}
        </Button>
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </li>
  );
}

function DeptsTab({ company, data }: { company: string; data: Overview }) {
  const save = useMutation(api.ops.saveDepartment);
  const [name, setName] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex max-w-xl gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim()) {
            await save({ company, name });
            setName("");
          }
        }}
      >
        <Input
          onChange={(e) => setName(e.target.value)}
          placeholder="Novo departamento (ex.: Events)"
          value={name}
        />
        <Button type="submit">Adicionar</Button>
      </form>
      <ul className="grid gap-2 text-sm lg:grid-cols-2 2xl:grid-cols-3">
        {data.departments.map((d) => (
          <DeptRow company={company} d={d} key={d.id} />
        ))}
      </ul>
    </div>
  );
}
