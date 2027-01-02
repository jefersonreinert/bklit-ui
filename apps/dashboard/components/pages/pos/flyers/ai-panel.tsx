"use client";

import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { ArtKind } from "@/lib/flyers/ai";
import { Icon } from "@/lib/icons";
import { storageUrl } from "@/lib/pos/storage-url";
import { useCompany, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { CARD } from "../inventory/shared";

/** Photo of the bottle → research → drawings, in three steps. */

export type PhotoSlot = "photo" | "back";
export type AiJob = "research" | ArtKind;

const WAIT: Record<AiJob, string> = {
  research: "Lendo o rótulo e pesquisando na internet…",
  page: "Desenhando o flyer completo…",
  crest: "Desenhando o logo…",
  art: "Desenhando a ilustração…",
  drawn: "Ilustrando a garrafa…",
  bottle: "Recortando a garrafa…",
};

export function AiPanel({
  shotUrl,
  backUrl,
  hasPhoto,
  researched,
  busy,
  onPhoto,
  onRun,
}: {
  shotUrl: string | null;
  backUrl: string | null;
  /** Taken for this flyer, or already on the stock item. */
  hasPhoto: boolean;
  researched: boolean;
  /** Name of what is running now, "" when nothing is. */
  busy: string;
  onPhoto: (slot: PhotoSlot, file: File) => void;
  onRun: (kind: AiJob, note: string) => void;
}) {
  const company = useCompany();
  const s = usePosQuery(api.flyers.aiSettings, { company });
  const [note, setNote] = useState("");
  const off = Boolean(busy);
  const wait = WAIT[busy as AiJob];
  return (
    <section className={cn(CARD, "space-y-4")}>
      <div>
        <h3 className="font-semibold">Criar com IA</h3>
        {s ? (
          <p className="text-muted-foreground text-xs">
            {`Hoje: ${s.usedText} de ${s.textLimit} pesquisas e ${s.usedImages} de ${s.imageLimit} desenhos.`}
          </p>
        ) : null}
      </div>

      <Step n={1} title="Foto da garrafa">
        <div className="grid grid-cols-2 gap-3">
          <Shot
            busy={busy === "photo"}
            disabled={off}
            label="Frente"
            onFile={(f) => onPhoto("photo", f)}
            url={shotUrl}
          />
          <Shot
            busy={busy === "back"}
            disabled={off}
            label="Verso (ajuda muito)"
            onFile={(f) => onPhoto("back", f)}
            url={backUrl}
          />
        </div>
        {hasPhoto && !shotUrl ? (
          <p className="text-muted-foreground text-xs">
            Sem foto nova, a IA usa a foto do item de estoque.
          </p>
        ) : null}
      </Step>

      <Step n={2} title="Informações do vinho">
        <Button
          className="w-full"
          disabled={off || !hasPhoto}
          onClick={() => onRun("research", "")}
          variant={researched ? "outline" : "default"}
        >
          <Icon className="size-4" name="IconSparklesSoft" />
          {researched ? "Pesquisar de novo" : "Ler o rótulo e pesquisar"}
        </Button>
        <p className="text-muted-foreground text-xs">
          Depois confira cada dado marcado “a confirmar”, mais abaixo.
        </p>
      </Step>

      <Step n={3} title="Desenhos">
        <Textarea
          aria-label="Pedido para o desenho"
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Opcional. Ex.: estilo vintage, com um castelo e um prato de carne"
          value={note}
        />
        <Button
          className="w-full"
          disabled={off || !hasPhoto}
          onClick={() => onRun("page", note)}
        >
          <Icon className="size-4" name="IconNewspaper" />
          Flyer completo
        </Button>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            disabled={off || !hasPhoto}
            onClick={() => onRun("drawn", note)}
            variant="outline"
          >
            Garrafa ilustrada
          </Button>
          <Button
            disabled={off || !hasPhoto}
            onClick={() => onRun("crest", note)}
            variant="outline"
          >
            Logo do rótulo
          </Button>
          <Button
            disabled={off}
            onClick={() => onRun("art", note)}
            variant="outline"
          >
            Ilustração
          </Button>
          <Button
            disabled={off || !hasPhoto}
            onClick={() => onRun("bottle", note)}
            variant="outline"
          >
            Foto recortada
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          A foto serve de referência: a IA desenha uma garrafa nova. Só “Foto
          recortada” usa a própria foto.
        </p>
        <p className="text-muted-foreground text-xs">
          Cada botão faz um desenho e é cobrado na sua conta da IA.
        </p>
      </Step>

      {wait ? (
        <p
          className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm"
          role="status"
        >
          <Spinner />
          <span>
            {wait}{" "}
            <span className="text-muted-foreground">
              Pode levar alguns minutos.
            </span>
          </span>
        </p>
      ) : null}
    </section>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-2 font-medium text-sm">
        <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-background text-xs">
          {n}
        </span>
        <span>{title}</span>
      </p>
      {children}
    </div>
  );
}

function Shot({
  label,
  url,
  onFile,
  busy,
  disabled,
}: {
  label: string;
  url: string | null;
  onFile: (f: File) => void;
  busy: boolean;
  disabled: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const input = (ref: typeof file, capture?: "environment") => (
    <input
      accept="image/*"
      capture={capture}
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) {
          onFile(f);
        }
      }}
      ref={ref}
      type="file"
    />
  );
  return (
    <div className="space-y-1.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <button
        aria-label={label}
        className="flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-xl border border-dashed bg-muted/40"
        disabled={disabled}
        onClick={() => file.current?.click()}
        type="button"
      >
        {busy ? <Spinner /> : null}
        {!busy && url ? (
          // biome-ignore lint/performance/noImgElement: storage URL, any size
          <img
            alt={label}
            className="size-full object-contain"
            height={320}
            src={storageUrl(url)}
            width={240}
          />
        ) : null}
        {busy || url ? null : (
          <Icon className="size-6 text-muted-foreground" name="IconBottle" />
        )}
      </button>
      {input(file)}
      {input(camera, "environment")}
      <Button
        className="w-full"
        disabled={disabled}
        onClick={() => camera.current?.click()}
        variant="outline"
      >
        <Icon className="size-4" name="IconCamera1" />
        Tirar foto
      </Button>
    </div>
  );
}
