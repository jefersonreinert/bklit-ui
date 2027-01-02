"use client";

import type { FunctionReturnType } from "convex/server";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { FullPage } from "@/components/dashboard/full-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { FACTS, type FactKey, SOURCE_LABEL } from "@/lib/flyers/facts";
import {
  drawFlyer,
  flyerFile,
  flyerLayout,
  flyerPdf,
  lookOf,
  printFlyer,
  useFlyerFonts,
} from "@/lib/flyers/render";
import { Icon, type IconName } from "@/lib/icons";
import { sharePdf } from "@/lib/pos/print";
import { storageUrl } from "@/lib/pos/storage-url";
import {
  errorText,
  sendPos,
  useCompany,
  usePosError,
  usePosQuery,
} from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { useVenueMap, venueLogo } from "@/lib/venues";
import { CARD, Pill } from "../inventory/shared";
import { shrink } from "../media-picker";
import { type AiJob, AiPanel, type PhotoSlot } from "./ai-panel";
import { runAiJob } from "@/lib/flyers/run";

/** One flyer: preview, texts, pictures, approval, printing and PDF. */

export type Flyer = FunctionReturnType<typeof api.flyers.list>[number];

/** What the server refused; the POS banner is hidden behind full pages. */
export function PosErrorNote() {
  const error = usePosError();
  return error ? (
    <p className="text-destructive text-sm" role="alert">
      {error}
    </p>
  ) : null;
}

export function useFlyers() {
  const company = useCompany();
  return usePosQuery(api.flyers.list, { company });
}

/** The drawn page; its texts are the flyer's own, never translated. */
export function FlyerSheet({
  flyer,
  className,
}: {
  flyer: Flyer;
  className?: string;
}) {
  const ready = useFlyerFonts();
  const logo = venueLogo(useVenueMap()[flyer.company]);
  const svg = useMemo(
    () => (ready ? drawFlyer(flyer.facts, lookOf(flyer, logo)).svg : ""),
    [ready, flyer, logo]
  );
  if (!ready) {
    return (
      <div
        className={cn(
          "flex aspect-[210/297] items-center justify-center bg-muted",
          className
        )}
      >
        <Spinner />
      </div>
    );
  }
  return (
    <div
      aria-label={flyer.facts.name}
      className={cn(
        "aspect-[210/297] overflow-hidden [&>svg]:block [&>svg]:h-auto [&>svg]:w-full",
        className
      )}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: our own SVG, every text and link is escaped in template.ts
      dangerouslySetInnerHTML={{ __html: svg }}
      role="img"
      translate="no"
    />
  );
}

export function FlyerPage({
  id,
  onClose,
}: {
  id: Id<"flyers">;
  onClose: () => void;
}) {
  const list = useFlyers();
  const flyer = list?.find((f) => f._id === id);
  if (flyer) {
    return <Editor flyer={flyer} key={flyer._id} onClose={onClose} />;
  }
  return (
    <FullPage onClose={onClose} open title="Flyer">
      <div className="flex justify-center py-16 text-muted-foreground text-sm">
        {list ? "Este flyer não existe mais." : <Spinner />}
      </div>
    </FullPage>
  );
}

const CRESTS = [
  { id: "grapes", label: "Uvas" },
  { id: "bar", label: "Logo do bar" },
  { id: "image", label: "Brasão enviado" },
  { id: "none", label: "Nada" },
] as const;
const ARTS = [
  { id: "vineyard", label: "Vinhedo" },
  { id: "photo", label: "Garrafa" },
  { id: "image", label: "Imagem enviada" },
  { id: "none", label: "Nada" },
] as const;

const HINT: Partial<Record<FactKey, string>> = {
  text: "Uma linha em branco separa os parágrafos.",
  producedBy: "Copie do rótulo. O Wine Monitor mostra o importador, não a vinícola.",
  ean: "Só números. Um código errado não é aceito.",
  editionTitle: "Ex.: Limited edition. Só se estiver no rótulo.",
};

function Editor({ flyer, onClose }: { flyer: Flyer; onClose: () => void }) {
  const company = useCompany();
  const logo = venueLogo(useVenueMap()[flyer.company]);
  const [edit, setEdit] = useState<Partial<
    Pick<Flyer, "facts" | "unsure" | "crest" | "art" | "paper" | "tone" | "design">
  > | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const dirty = edit !== null;
  const now: Flyer = {
    ...flyer,
    ...edit,
    // What was not saved yet was not approved either
    status: dirty ? "draft" : flyer.status,
  };
  const change = (patch: NonNullable<typeof edit>) =>
    setEdit((e) => ({ ...e, ...patch }));
  const setFact = (k: FactKey, text: string) =>
    // Typed by a person: nothing left to confirm
    change({
      facts: { ...now.facts, [k]: text },
      unsure: now.unsure.filter((u) => u !== k),
    });

  const run = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    setError("");
    try {
      await job();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  };

  const save = async () => {
    const id = await sendPos(api.flyers.save, {
      company,
      id: flyer._id,
      facts: now.facts,
      unsure: now.unsure,
      crest: now.crest,
      art: now.art,
      paper: now.paper,
      tone: now.tone,
      design: now.design,
    });
    if (id) {
      setEdit(null);
    }
    return Boolean(id);
  };
  const approve = async () => {
    if (!dirty || (await save())) {
      await sendPos(api.flyers.approve, { company, id: flyer._id });
    }
  };
  const upload = async (slot: "crest" | "art" | PhotoSlot, file: File) => {
    if (!file.type.startsWith("image/")) {
      throw new Error("Escolha uma imagem (JPG, PNG, WebP ou HEIC).");
    }
    // The AI reads the small print of the label: bottle photos stay bigger
    const shot = slot === "photo" || slot === "back";
    const blob = await shrink(
      file,
      slot === "crest" ? "logo" : "image",
      shot ? 2000 : undefined
    );
    const url = await sendPos(api.flyers.uploadUrl, { company });
    if (!url) {
      throw new Error("Sem permissão para enviar imagens.");
    }
    const res = await fetch(storageUrl(url), {
      method: "POST",
      headers: { "Content-Type": blob.type || file.type },
      body: blob,
    });
    if (!res.ok) {
      throw new Error("O envio falhou. Tente de novo.");
    }
    const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
    const done = await sendPos(api.flyers.setImage, {
      company,
      id: flyer._id,
      slot,
      storageId,
    });
    if (done && edit && !shot) {
      change(slot === "crest" ? { crest: "image" } : { art: "image" });
    }
  };
  const ai = async (kind: AiJob, note: string) => {
    // The server works on what is saved
    if (dirty && !(await save())) {
      return;
    }
    await runAiJob({
      company,
      id: flyer._id,
      kind,
      note: note.trim() || undefined,
      layout:
        kind === "page"
          ? await flyerLayout(now.facts, lookOf(now, logo))
          : undefined,
    });
  };
  const close = () => {
    if (!dirty || window.confirm("Sair sem salvar as mudanças?")) {
      onClose();
    }
  };
  const remove = async () => {
    if (
      window.confirm("Excluir este flyer? Não dá para desfazer.") &&
      (await sendPos(api.flyers.remove, { company, id: flyer._id }))
    ) {
      onClose();
    }
  };

  const look = lookOf(now, logo);
  const approved = now.status === "approved";
  // The page is a picture: words changed later are not on it
  const words = (f: Record<string, string> | undefined) =>
    JSON.stringify(
      FACTS.filter((x) => x.key !== "ean").map((x) => f?.[x.key] ?? "")
    );
  const stale = words(now.facts) !== words(flyer.pageFacts);

  return (
    <FullPage
      actions={
        <button
          aria-label="Excluir flyer"
          className="flex size-11 items-center justify-center rounded-lg text-destructive"
          onClick={remove}
          type="button"
        >
          <Icon className="size-5" name="IconTrashCan" />
        </button>
      }
      footer={
        <div className="mx-auto flex max-w-6xl flex-wrap gap-2">
          <Button
            disabled={Boolean(busy)}
            onClick={() =>
              run("print", () => printFlyer(now.facts, look, now.paper))
            }
            variant="outline"
          >
            <Icon className="size-4" name="IconPrinter" />
            Imprimir
          </Button>
          <Button
            disabled={Boolean(busy)}
            onClick={() =>
              run("pdf", async () =>
                sharePdf(
                  await flyerPdf(now.facts, look, now.paper),
                  flyerFile(now.facts.name ?? "")
                )
              )
            }
            variant="outline"
          >
            <Icon className="size-4" name="IconFileDownload" />
            {busy === "pdf" ? "Gerando…" : "PDF"}
          </Button>
          <span className="flex-1" />
          {dirty ? (
            <Button
              disabled={Boolean(busy)}
              onClick={() => run("save", save)}
              variant={now.unsure.length ? "default" : "outline"}
            >
              Salvar
            </Button>
          ) : null}
          {approved ? null : (
            <Button
              disabled={Boolean(busy) || now.unsure.length > 0}
              onClick={() => run("approve", approve)}
            >
              <Icon className="size-4" name="IconCheckmark1" />
              Aprovar
            </Button>
          )}
        </div>
      }
      onClose={close}
      open
      subtitle={approved ? "Aprovado" : "Rascunho"}
      title={now.facts.name || "Flyer"}
    >
      <div className="mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="space-y-2 lg:sticky lg:top-4 lg:self-start">
          <FlyerSheet
            className="mx-auto max-w-2xl rounded-sm shadow-lg ring-1 ring-black/5"
            flyer={now}
          />
          <p className="text-center text-muted-foreground text-xs">
            {approved
              ? `Aprovado por ${flyer.approvedBy ?? ""}`
              : "Enquanto for rascunho, sai com a marca DRAFT."}
          </p>
        </div>

        <div className="space-y-4">
          <PosErrorNote />
          {error ? <p className="text-destructive text-sm">{error}</p> : null}
          {now.unsure.length ? (
            <p className="rounded-xl bg-amber-500/10 p-3 text-sm">
              Confira no rótulo os dados marcados “a confirmar”. Só depois dá
              para aprovar.
            </p>
          ) : null}
          <AiPanel
            backUrl={flyer.backUrl}
            busy={busy}
            hasPhoto={Boolean(flyer.photoUrl)}
            onPhoto={(slot, f) => run(slot, () => upload(slot, f))}
            onRun={(kind, note) => run(kind, () => ai(kind, note))}
            researched={Boolean(flyer.concept)}
            shotUrl={flyer.shotUrl}
          />
          <section className={cn(CARD, "space-y-4")}>
            {flyer.pageUrl ? (
              <Row label="Desenho da folha">
                <Pill
                  active={now.design === "page"}
                  onClick={() => change({ design: "page" })}
                >
                  Feito pela IA
                </Pill>
                <Pill
                  active={now.design !== "page"}
                  onClick={() => change({ design: "sheet" })}
                >
                  Modelo do aplicativo
                </Pill>
              </Row>
            ) : null}
            {now.design === "page" && flyer.pageUrl ? (
              <p className="rounded-xl bg-amber-500/10 p-3 text-sm">
                {stale
                  ? "Os textos mudaram depois deste desenho. Gere o flyer completo de novo."
                  : "A IA pode errar letras e mudar o rótulo. Leia a folha inteira antes de aprovar."}
              </p>
            ) : null}
            <Choice
              busy={busy === "crest"}
              label="No topo"
              onFile={(f) => run("crest", () => upload("crest", f))}
              onPick={(crest) => change({ crest })}
              options={CRESTS.filter(
                (c) =>
                  (c.id !== "image" || flyer.crestUrl) &&
                  (c.id !== "bar" || logo)
              )}
              upload="Enviar brasão"
              value={now.crest}
            />
            <Choice
              busy={busy === "art"}
              label="No meio"
              onFile={(f) => run("art", () => upload("art", f))}
              onPick={(art) => change({ art })}
              options={ARTS.filter(
                (a) =>
                  (a.id !== "image" || flyer.artUrl) &&
                  (a.id !== "photo" || flyer.photoUrl)
              )}
              upload="Enviar mapa ou imagem"
              value={now.art}
            />
            <Row label="Papel">
              {(["A4", "A5"] as const).map((p) => (
                <Pill
                  active={now.paper === p}
                  key={p}
                  onClick={() => change({ paper: p })}
                >
                  {p}
                </Pill>
              ))}
              <Pill
                active={now.tone === "cream"}
                onClick={() => change({ tone: "cream" })}
              >
                Fundo creme
              </Pill>
              <Pill
                active={now.tone === "white"}
                onClick={() => change({ tone: "white" })}
              >
                Fundo branco
              </Pill>
            </Row>
          </section>

          <section className={cn(CARD, "space-y-3")}>
            <p className="text-muted-foreground text-xs">
              O flyer é em inglês. Campo vazio não aparece na folha.
            </p>
            {FACTS.map((f) => (
              <FactField
                hint={HINT[f.key]}
                key={f.key}
                label={f.label}
                long={f.max > 160}
                max={f.max}
                onChange={(t) => setFact(f.key, t)}
                onConfirm={
                  now.unsure.includes(f.key)
                    ? () =>
                        change({
                          unsure: now.unsure.filter((u) => u !== f.key),
                        })
                    : undefined
                }
                link={
                  now.facts[f.key] === flyer.facts[f.key]
                    ? flyer.links?.[f.key]
                    : undefined
                }
                source={
                  now.facts[f.key] && now.facts[f.key] === flyer.facts[f.key]
                    ? flyer.sources[f.key]
                    : undefined
                }
                value={now.facts[f.key] ?? ""}
              />
            ))}
          </section>
        </div>
      </div>
    </FullPage>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="font-medium text-sm">{label}</p>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onPick,
  onFile,
  upload,
  busy,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
  onFile: (f: File) => void;
  upload: string;
  busy: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Row label={label}>
      {options.map((o) => (
        <Pill
          active={value === o.id}
          key={o.id}
          onClick={() => onPick(o.id)}
        >
          {o.label}
        </Pill>
      ))}
      <button
        className="flex items-center gap-1 rounded-full border border-dashed px-3 py-1.5 text-sm"
        disabled={busy}
        onClick={() => input.current?.click()}
        type="button"
      >
        <Icon className="size-4" name={"IconImages1" as IconName} />
        {busy ? "Enviando…" : upload}
      </button>
      <input
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) {
            onFile(file);
          }
        }}
        ref={input}
        type="file"
      />
    </Row>
  );
}

function FactField({
  label,
  value,
  onChange,
  onConfirm,
  source,
  link,
  hint,
  long,
  max,
}: {
  label: string;
  value: string;
  onChange: (t: string) => void;
  /** Set while nobody confirmed the fact. */
  onConfirm?: () => void;
  source?: string;
  /** Page where the fact was found. */
  link?: string;
  hint?: string;
  long: boolean;
  max: number;
}) {
  const from = source ? SOURCE_LABEL[source] : undefined;
  const props = {
    "aria-label": label,
    maxLength: max,
    value,
  };
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-sm">{label}</span>
        {from ? (
          <span className="text-muted-foreground text-xs">{from}</span>
        ) : null}
        {link && /^https?:\/\//.test(link) ? (
          <a
            className="text-xs underline"
            href={link}
            rel="noopener noreferrer"
            target="_blank"
          >
            Ver a fonte
          </a>
        ) : null}
        {onConfirm ? (
          <button
            className="ml-auto flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 font-medium text-xs"
            onClick={onConfirm}
            type="button"
          >
            <Icon className="size-3.5" name="IconCheckmark1" />
            A confirmar: está certo
          </button>
        ) : null}
      </div>
      {long ? (
        <Textarea {...props} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...props} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}
