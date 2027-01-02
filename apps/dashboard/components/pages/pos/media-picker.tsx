"use client";

import { type ChangeEvent, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { runAiJob } from "@/lib/flyers/run";
import { Icon } from "@/lib/icons";
import { storageUrl } from "@/lib/pos/storage-url";
import { errorText, getSession, sendPos, usePosQuery } from "@/lib/pos/store";
import { convexClient } from "@/lib/sync/convex-client";
import { cn } from "@/lib/utils";

/**
 * Bottle photo and brand logo of a POS product or stock item. The picture
 * is shrunk in the browser (photos 1200 px, logos 600 px, WebP/PNG), sent
 * straight to Convex storage and attached to the product, the stock item
 * and every same-name product of the group's bars (convex/media.ts).
 */

type Kind = "image" | "logo";

const MAX_SIDE: Record<Kind, number> = { image: 1200, logo: 600 };

const SIDES: { id: "photo" | "drawn"; label: string }[] = [
  { id: "photo", label: "Foto" },
  { id: "drawn", label: "Ilustração" },
];

/** Shrinks a picture; keeps transparency (logos) as WebP or PNG. */
export async function shrink(
  file: File,
  kind: Kind,
  maxSide = MAX_SIDE[kind]
): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(
    1,
    maxSide / Math.max(bitmap.width, bitmap.height)
  );
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) {
    return file;
  }
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const encode = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, quality)
    );
  // WebP keeps transparency and is small; Safari may hand back PNG instead
  const webp = await encode("image/webp", 0.88);
  if (webp && webp.type === "image/webp") {
    return webp;
  }
  if (kind === "logo") {
    return (await encode("image/png")) ?? file;
  }
  return (await encode("image/jpeg", 0.88)) ?? file;
}

type Side = "photo" | "drawn";
interface Art {
  photo: string | null;
  drawn: string | null;
  use: Side | null;
}

function Slot({
  kind,
  url,
  disabled,
  onPick,
  onRemove,
  onClean,
  busy,
  art,
  onDraw,
  onUse,
  fromName,
  large,
}: {
  kind: Kind;
  url?: string;
  disabled: boolean;
  busy: string | null;
  onPick: (file: File) => void;
  onRemove: () => void;
  onClean: () => void;
  /** The photo and the AI's illustration, when the bottle has both. */
  art: Art | null;
  onDraw: () => void;
  onUse: (side: Side) => void;
  /** The AI knows what it looks like without a photo (fruit, cocktails). */
  fromName: boolean;
  /** The main picture of a page: bigger, on a soft light. */
  large: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      onPick(file);
    }
  };
  const photo = fromName ? "Foto ou ilustração" : "Foto da garrafa / produto";
  const label = kind === "image" ? photo : "Logo da marca";
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="text-muted-foreground text-xs">{label}</span>
      <button
        className={cn(
          "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border bg-muted/40 transition-colors hover:bg-muted",
          kind === "logo" && "aspect-[4/3]",
          large &&
            "max-h-[62vh] rounded-3xl bg-[radial-gradient(circle_at_50%_35%,var(--card),var(--muted))] lg:aspect-[4/5]",
          url && large && "border-solid",
          url && !large
            ? "border-solid bg-[conic-gradient(var(--muted)_25%,transparent_0_50%,var(--muted)_0_75%,transparent_0)] bg-[length:16px_16px]"
            : !url && "border-dashed",
          disabled && "opacity-50"
        )}
        disabled={disabled || Boolean(busy)}
        onClick={() => input.current?.click()}
        type="button"
      >
        {url ? (
          // biome-ignore lint/performance/noImgElement: storage URL, any size
          <img
            alt={label}
            height={400}
            width={400}
            className={cn(
              "size-full",
              kind === "image" ? "object-contain p-2" : "object-contain p-4",
              large && "p-5 lg:p-8"
            )}
            src={storageUrl(url)}
          />
        ) : (
          <span className="flex flex-col items-center gap-1 px-2 text-center text-muted-foreground text-xs">
            <Icon
              className="size-6"
              name={
                kind === "image" && !fromName
                  ? "IconBottle"
                  : "IconSparklesSoft"
              }
            />
            {busy ?? "Toque para enviar"}
          </span>
        )}
        {busy && url ? (
          <span className="absolute inset-0 flex items-center justify-center bg-background/70 px-2 text-center text-xs">
            {busy}
          </span>
        ) : null}
      </button>
      <input
        accept="image/*"
        className="hidden"
        onChange={pick}
        ref={input}
        type="file"
      />
      {kind === "image" && !disabled ? (
        <>
          <input
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={pick}
            ref={camera}
            type="file"
          />
          <button
            className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border bg-background text-sm disabled:opacity-50"
            disabled={Boolean(busy)}
            onClick={() => camera.current?.click()}
            type="button"
          >
            <Icon className="size-4" name="IconCamera1" />
            Tirar foto
          </button>
          {url || art?.photo || fromName ? (
            <button
              className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border bg-background px-2 text-sm disabled:opacity-50"
              disabled={Boolean(busy)}
              onClick={onDraw}
              type="button"
            >
              <Icon className="size-4 shrink-0" name="IconSparklesSoft" />
              {art?.drawn ? "Refazer ilustração" : "Criar ilustração"}
            </button>
          ) : null}
          {art?.drawn ? (
            <fieldset className="flex flex-wrap gap-1">
              <legend className="sr-only">Imagem usada</legend>
              {SIDES.filter((s) => art[s.id]).map((s) => (
                <button
                  aria-pressed={art.use === s.id}
                  className={cn(
                    "min-h-9 flex-1 rounded-full border px-2 text-xs",
                    art.use === s.id && "bg-foreground text-background"
                  )}
                  disabled={Boolean(busy)}
                  key={s.id}
                  onClick={() => onUse(s.id)}
                  type="button"
                >
                  {s.label}
                </button>
              ))}
            </fieldset>
          ) : null}
        </>
      ) : null}
      {url && !disabled ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          <button
            className="flex items-center gap-1 font-medium underline"
            disabled={Boolean(busy)}
            onClick={onClean}
            type="button"
          >
            <Icon className="size-3.5" name="IconSparklesSoft" />
            Remover fundo
          </button>
          <button
            className="text-muted-foreground underline"
            disabled={Boolean(busy)}
            onClick={() => input.current?.click()}
            type="button"
          >
            Trocar
          </button>
          <button
            className="text-destructive underline"
            disabled={Boolean(busy)}
            onClick={onRemove}
            type="button"
          >
            Remover
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function MediaPicker({
  company,
  target,
  id,
  image,
  logo,
  disabled,
  note,
  kinds = ["image", "logo"],
  fromName = false,
  large = false,
}: {
  company: string;
  target: "product" | "item" | "recipe";
  /** POS product id (cid) or stock item id; empty while not saved yet. */
  id: string;
  image?: string;
  logo?: string;
  disabled?: boolean;
  note?: string;
  /** Which pictures to offer (stock items show only the photo). */
  kinds?: readonly Kind[];
  /** Can be illustrated without a photo. */
  fromName?: boolean;
  /** The main picture of a page. */
  large?: boolean;
}) {
  const [busy, setBusy] = useState<{ kind: Kind; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<{ image?: string; logo?: string }>({});
  const art = usePosQuery(api.media.artOf, { company, target, id }) ?? null;
  const urlOf = (kind: Kind) => {
    // Live: the screen around may hold the item as it was when it opened
    if (kind === "image" && art) {
      return (art.use && art[art.use]) || undefined;
    }
    if (kind in shown) {
      return shown[kind];
    }
    return kind === "image" ? image : logo;
  };

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: shrink, upload and attach in one go
  const put = async (kind: Kind, file: File | null) => {
    setError(null);
    setBusy({ kind, text: file ? "Enviando…" : "Removendo…" });
    try {
      let storageId: string | undefined;
      if (file) {
        if (!file.type.startsWith("image/")) {
          throw new Error("Escolha uma imagem (JPG, PNG, WebP ou HEIC).");
        }
        const blob = await shrink(file, kind);
        const url = await sendPos(api.media.uploadUrl, { company });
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
        storageId = ((await res.json()) as { storageId: string }).storageId;
      }
      const done = await sendPos(api.media.attach, {
        company,
        target,
        id,
        kind,
        storageId: storageId as Id<"_storage"> | undefined,
      });
      if (done) {
        setShown((s) => ({ ...s, [kind]: done.url ?? undefined }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  /** Transparent background (self-hosted rembg, convex/media.ts). */
  const clean = async (kind: Kind) => {
    setError(null);
    setBusy({ kind, text: "Removendo o fundo… (alguns segundos)" });
    try {
      const client = convexClient();
      if (!client) {
        throw new Error("Sem conexão com o servidor.");
      }
      const r = await client.action(api.media.removeBackground, {
        session: getSession() ?? undefined,
        company,
        target,
        id,
        kind,
      });
      setShown((s) => ({ ...s, [kind]: r.url ?? undefined }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  /** The live picture again, instead of the one just sent. */
  const live = () =>
    setShown(({ image: _, ...rest }) => rest);
  const work = async (text: string, job: () => Promise<unknown>) => {
    setError(null);
    setBusy({ kind: "image", text });
    try {
      await job();
      live();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const off = disabled || !id;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-3">
        {kinds.map((kind) => (
          <Slot
            art={kind === "image" ? art : null}
            fromName={fromName}
            large={large}
            busy={busy?.kind === kind ? busy.text : null}
            disabled={off}
            key={kind}
            kind={kind}
            onPick={(f) => put(kind, f)}
            onClean={() => clean(kind)}
            onDraw={() =>
              work("Ilustrando… pode levar alguns minutos", () =>
                runAiJob({ company, target, id })
              )
            }
            onUse={(side) =>
              work("Trocando…", () =>
                sendPos(api.media.useArt, { company, target, id, side })
              )
            }
            onRemove={() => put(kind, null)}
            url={urlOf(kind)}
          />
        ))}
      </div>
      {id ? null : (
        <p className="text-muted-foreground text-xs">
          {kinds.length > 1
            ? "Salve primeiro; depois envie a foto e o logo."
            : "Salve primeiro; depois envie a foto."}
        </p>
      )}
      {note ? <p className="text-muted-foreground text-xs">{note}</p> : null}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </div>
  );
}

/** Small square thumbnail for lists (photo, else logo, else nothing). */
export function MediaThumb({
  image,
  logo,
  className,
}: {
  image?: string;
  logo?: string;
  className?: string;
}) {
  const src = image || logo;
  if (!src) {
    return null;
  }
  return (
    // biome-ignore lint/performance/noImgElement: storage URL, any size
    <img
      alt=""
      height={48}
      width={48}
      className={cn(
        "shrink-0 rounded-lg bg-muted/40 object-contain",
        className
      )}
      loading="lazy"
      src={storageUrl(src)}
    />
  );
}
