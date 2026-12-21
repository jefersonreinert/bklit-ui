"use client";


import { useMemo, useState } from "react";
import { ChartCard } from "@/components/dashboard/chart-card";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import { appLocale } from "@/lib/i18n/locale";
import { usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";

/**
 * Dashboard → Avaliações do Google (convex/greviews.ts): rating, reviews,
 * opening hours, address and Maps link of one bar or of every bar, and the
 * latest reviews with filters and sorting.
 */

type Place = {
  name: string;
  rating: number | null;
  count: number;
  address: string;
  phone: string;
  website: string;
  mapsUri: string;
  status: string;
  openNow: boolean | null;
  hours: string[];
};
type PlaceRow = {
  company: string;
  placeId: string | null;
  place: Place | null;
  updatedAt: number | null;
  error: string | null;
};
type Review = {
  company: string;
  reviewId: string;
  rating: number;
  text: string;
  lang: string;
  original?: string;
  originalLang?: string;
  author: string;
  authorUri?: string;
  authorPhoto?: string;
  mapsUri?: string;
  publishedAt: number;
};
type Data = { configured: boolean; places: PlaceRow[]; reviews: Review[] };

type Sort = "new" | "low" | "high";
type Stars = "all" | "low" | "1" | "2" | "3" | "4" | "5";

function StarRow({ value, className }: { value: number; className?: string }) {
  return (
    <span
      aria-label={`${value} de 5`}
      className={cn("inline-flex text-amber-500", className)}
      role="img"
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <svg
          aria-hidden="true"
          className="size-[1em]"
          key={i}
          viewBox="0 0 20 20"
        >
          <defs>
            <linearGradient id={`s${i}-${value}`}>
              <stop
                offset={`${Math.max(0, Math.min(1, value - i + 1)) * 100}%`}
                stopColor="currentColor"
              />
              <stop offset="0" stopColor="currentColor" stopOpacity="0.2" />
            </linearGradient>
          </defs>
          <path
            d="M10 1.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 14.9l-5.2 2.8 1-5.9L1.5 7.7l5.9-.8z"
            fill={`url(#s${i}-${value})`}
          />
        </svg>
      ))}
    </span>
  );
}

const ago = (ms: number) => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  if (d < 1) {
    const h = Math.max(1, Math.floor((Date.now() - ms) / 3_600_000));
    return `há ${h} h`;
  }
  if (d < 31) {
    return d === 1 ? "ontem" : `há ${d} dias`;
  }
  const m = Math.floor(d / 30);
  return m < 12 ? `há ${m} meses` : `há ${Math.floor(m / 12)} anos`;
};

/** Today's line of Google's "Monday: 12:00 – 23:00" list. */
const todayHours = (hours: string[]) => {
  const idx = (new Date().getDay() + 6) % 7; // Google starts on Monday
  return hours[idx] ?? "";
};

export function GoogleReviews({
  bars,
}: {
  bars: { company: string; name: string }[];
}) {
  const companies = bars.map((b) => b.company);
  const data = usePosQuery(api.greviews.overview, { companies }) as
    | Data
    | null
    | undefined;
  const [bar, setBar] = useState("all");
  const [stars, setStars] = useState<Stars>("all");
  const [onlyText, setOnlyText] = useState(false);
  const [sort, setSort] = useState<Sort>("new");
  const [shown, setShown] = useState(10);
  const nameOf = useMemo(
    () => new Map(bars.map((b) => [b.company, b.name])),
    [bars]
  );

  const list = useMemo(() => {
    let r = data?.reviews ?? [];
    if (bar !== "all") {
      r = r.filter((x) => x.company === bar);
    }
    if (stars === "low") {
      r = r.filter((x) => x.rating <= 3);
    } else if (stars !== "all") {
      r = r.filter((x) => x.rating === Number(stars));
    }
    if (onlyText) {
      r = r.filter((x) => x.text.trim());
    }
    return [...r].sort((a, b) =>
      sort === "low"
        ? a.rating - b.rating || b.publishedAt - a.publishedAt
        : sort === "high"
          ? b.rating - a.rating || b.publishedAt - a.publishedAt
          : b.publishedAt - a.publishedAt
    );
  }, [data, bar, stars, onlyText, sort]);

  const places = (data?.places ?? []).filter((p) => p.place);
  const total = places.reduce((a, p) => a + (p.place?.count ?? 0), 0);
  const combined = total
    ? places.reduce(
        (a, p) => a + (p.place?.rating ?? 0) * (p.place?.count ?? 0),
        0
      ) / total
    : null;
  const multi = bars.length > 1;

  return (
    <ChartCard
      description={
        multi
          ? "Nota combinada dos bares, informações de cada um e as últimas avaliações"
          : "Nota, informações do bar e as últimas avaliações"
      }
      title="Avaliações do Google"
    >
      {data === undefined ? (
        <p className="text-muted-foreground text-sm">Carregando…</p>
      ) : !data?.configured ? (
        <p className="rounded-xl bg-muted/60 p-4 text-sm">
          Aguardando a chave da API do Google (Places API) para buscar as
          avaliações. Assim que ela for ligada, a nota, os horários e as
          avaliações de cada bar aparecem aqui.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          {multi && combined !== null ? (
            <div className="flex flex-wrap items-center gap-4 rounded-xl bg-muted/50 p-4">
              <span className="font-semibold text-4xl tabular-nums">
                {combined.toFixed(1)}
              </span>
              <div>
                <StarRow className="text-xl" value={combined} />
                <p className="text-muted-foreground text-sm">
                  {total.toLocaleString(appLocale())} avaliações nos{" "}
                  {places.length} bares (média ponderada)
                </p>
              </div>
            </div>
          ) : null}

          <div className={cn("grid gap-3", multi && "md:grid-cols-3")}>
            {(data.places ?? []).map((p) => (
              <PlaceCard
                key={p.company}
                name={nameOf.get(p.company) ?? p.company}
                row={p}
                wide={!multi}
              />
            ))}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {multi ? (
                <SelectField
                  className="h-8 rounded-md border bg-background px-2"
                  onChange={(e) => setBar(e.target.value)}
                  value={bar}
                >
                  <option value="all">Todos os bares</option>
                  {bars.map((b) => (
                    <option key={b.company} value={b.company}>
                      {b.name}
                    </option>
                  ))}
                </SelectField>
              ) : null}
              <SelectField
                className="h-8 rounded-md border bg-background px-2"
                onChange={(e) => setStars(e.target.value as Stars)}
                value={stars}
              >
                <option value="all">Todas as notas</option>
                <option value="low">1 a 3 estrelas</option>
                <option value="5">5 estrelas</option>
                <option value="4">4 estrelas</option>
                <option value="3">3 estrelas</option>
                <option value="2">2 estrelas</option>
                <option value="1">1 estrela</option>
              </SelectField>
              <SelectField
                className="h-8 rounded-md border bg-background px-2"
                onChange={(e) => setSort(e.target.value as Sort)}
                value={sort}
              >
                <option value="new">Mais recentes</option>
                <option value="low">Piores primeiro</option>
                <option value="high">Melhores primeiro</option>
              </SelectField>
              <label className="flex items-center gap-1.5">
                <input
                  checked={onlyText}
                  onChange={(e) => setOnlyText(e.target.checked)}
                  type="checkbox"
                />
                Só com comentário
              </label>
            </div>

            {list.length ? (
              <ul className="flex flex-col divide-y">
                {list.slice(0, shown).map((r) => (
                  <ReviewItem
                    bar={multi ? nameOf.get(r.company) : undefined}
                    key={r.reviewId}
                    review={r}
                  />
                ))}
              </ul>
            ) : (
              <p className="py-4 text-center text-muted-foreground text-sm">
                Nenhuma avaliação com estes filtros.
              </p>
            )}
            {list.length > shown ? (
              <button
                className="self-start text-muted-foreground text-sm underline-offset-2 hover:underline"
                onClick={() => setShown((n) => n + 20)}
                type="button"
              >
                Ver mais avaliações ({list.length - shown})
              </button>
            ) : null}
            <p className="text-muted-foreground text-xs">
              Dados do Google. O Google mostra até 5 avaliações por consulta; o
              app consulta a cada 30 minutos e guarda cada avaliação nova, então
              a lista cresce com o tempo.
            </p>
          </div>
        </div>
      )}
    </ChartCard>
  );
}

function PlaceCard({
  row,
  name,
  wide,
}: {
  row: PlaceRow;
  name: string;
  wide: boolean;
}) {
  const [open, setOpen] = useState(false);
  const p = row.place;
  if (!p) {
    return (
      <div className="rounded-xl border p-4 text-sm">
        <p className="font-medium">{name}</p>
        <p className="text-muted-foreground">
          {row.error ?? "Ainda buscando no Google…"}
        </p>
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border p-4 text-sm",
        wide && "md:flex-row md:items-start md:justify-between"
      )}
    >
      <div className="flex flex-col gap-1">
        <p className="font-medium">{p.name || name}</p>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-2xl tabular-nums">
            {p.rating?.toFixed(1) ?? "—"}
          </span>
          <StarRow className="text-base" value={p.rating ?? 0} />
          <span className="text-muted-foreground">
            ({p.count.toLocaleString(appLocale())})
          </span>
        </div>
        {p.openNow === null ? null : (
          <p
            className={cn(
              "font-medium",
              p.openNow ? "text-success" : "text-destructive"
            )}
          >
            {p.openNow ? "Aberto agora" : "Fechado agora"}
            {p.hours.length ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {todayHours(p.hours).replace(/^[^:]+:\s*/, "")}
              </span>
            ) : null}
          </p>
        )}
        {p.address ? (
          <p className="text-muted-foreground">{p.address}</p>
        ) : null}
        {p.phone ? (
          <a
            className="text-muted-foreground underline-offset-2 hover:underline"
            href={`tel:${p.phone.replace(/\s+/g, "")}`}
          >
            {p.phone}
          </a>
        ) : null}
        {p.hours.length ? (
          <button
            className="self-start text-muted-foreground text-xs underline-offset-2 hover:underline"
            onClick={() => setOpen((o) => !o)}
            type="button"
          >
            {open ? "Esconder horários" : "Ver horários da semana"}
          </button>
        ) : null}
        {open ? (
          <ul className="text-muted-foreground text-xs" translate="no">
            {p.hours.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {p.mapsUri ? (
          <a
            className="rounded-full border px-3 py-1.5 text-xs hover:bg-muted"
            href={p.mapsUri}
            rel="noopener"
            target="_blank"
          >
            Abrir no Google Maps
          </a>
        ) : null}
        {p.website ? (
          <a
            className="rounded-full border px-3 py-1.5 text-xs hover:bg-muted"
            href={p.website}
            rel="noopener"
            target="_blank"
          >
            Site
          </a>
        ) : null}
      </div>
    </div>
  );
}

function ReviewItem({ review: r, bar }: { review: Review; bar?: string }) {
  const [original, setOriginal] = useState(false);
  const low = r.rating <= 3;
  const text = original && r.original ? r.original : r.text;
  return (
    <li
      className={cn(
        "flex gap-3 py-3",
        low && "-mx-2 rounded-lg bg-destructive/5 px-2"
      )}
    >
      {r.authorPhoto ? (
        // biome-ignore lint/performance/noImgElement: Google author photo
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt=""
          className="size-9 shrink-0 rounded-full"
          referrerPolicy="no-referrer"
          src={r.authorPhoto}
        />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted font-medium text-sm">
          {r.author.slice(0, 1).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          {r.authorUri ? (
            <a
              className="font-medium hover:underline"
              href={r.authorUri}
              rel="noopener"
              target="_blank"
              translate="no"
            >
              {r.author}
            </a>
          ) : (
            <span className="font-medium" translate="no">
              {r.author}
            </span>
          )}
          <StarRow value={r.rating} />
          <span
            className="text-muted-foreground text-xs"
            title={new Date(r.publishedAt).toLocaleString(appLocale())}
          >
            {ago(r.publishedAt)}
          </span>
          {bar ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
              {bar}
            </span>
          ) : null}
        </div>
        {text ? (
          <p className="mt-1 whitespace-pre-line text-sm" translate="no">
            {text}
          </p>
        ) : (
          <p className="mt-1 text-muted-foreground text-sm">Sem comentário.</p>
        )}
        <div className="mt-1 flex gap-3 text-muted-foreground text-xs">
          {r.original && r.original !== r.text ? (
            <button
              className="underline-offset-2 hover:underline"
              onClick={() => setOriginal((o) => !o)}
              type="button"
            >
              {original
                ? "Ver traduzido"
                : `Ver original (${r.originalLang || "?"})`}
            </button>
          ) : null}
          {r.mapsUri ? (
            <a
              className="underline-offset-2 hover:underline"
              href={r.mapsUri}
              rel="noopener"
              target="_blank"
            >
              Ver no Google
            </a>
          ) : null}
        </div>
      </div>
    </li>
  );
}
