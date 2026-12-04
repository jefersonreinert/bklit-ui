import type { NextRequest } from "next/server";
import {
  CHART_FILL_MODES,
  type ChartFillPrefs,
  FONTS,
  MAX_RADIUS,
} from "@/lib/preferences-fonts";
import { isCrossSite } from "@/lib/server/same-site";
import {
  readSettings,
  readSettingsSafe,
  storeAvailable,
  writeSettings,
} from "@/lib/server/settings-store";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Saved profile/look, or `settings: null` when nothing was saved yet. */
export async function GET() {
  try {
    return Response.json(
      { available: storeAvailable(), settings: await readSettings() },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "store_error" },
      { status: 502, headers: NO_STORE }
    );
  }
}

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : fallback;

/** Validated chart fill look, or undefined when absent/invalid. */
function chartFillOf(v: unknown): ChartFillPrefs | undefined {
  if (!v || typeof v !== "object") {
    return undefined;
  }
  const o = v as Record<string, unknown>;
  const mode = CHART_FILL_MODES.find((m) => m === o.mode);
  if (!mode) {
    return undefined;
  }
  return {
    mode,
    pattern: text(o.pattern, 40) || "diagonal-up",
    scale: clamp(o.scale, 0.5, 4, 1),
    opacity: clamp(o.opacity, 0.1, 1, 0.8),
    tint: o.tint !== false,
  };
}

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** Saves name, role, font, roundness and app name; keeps the uploaded images. */
export async function POST(request: NextRequest) {
  if (isCrossSite(request)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  if (!storeAvailable()) {
    return Response.json({ error: "store_unavailable" }, { status: 503 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const name = text(body.name, 60);
  const font = text(body.font, 40);
  if (!(name && FONTS.some((f) => f.id === font))) {
    return Response.json({ error: "invalid_settings" }, { status: 400 });
  }
  try {
    const current = await readSettingsSafe();
    const saved = await writeSettings({
      ...current,
      name,
      role: text(body.role, 60),
      font,
      radius:
        typeof body.radius === "number" && Number.isFinite(body.radius)
          ? Math.min(MAX_RADIUS, Math.max(0, Math.round(body.radius)))
          : current?.radius,
      chartFill:
        body.chartFill === undefined
          ? current?.chartFill
          : chartFillOf(body.chartFill),
      calendarFill:
        body.calendarFill === undefined
          ? current?.calendarFill
          : chartFillOf(body.calendarFill),
      appName: text(body.appName, 40) || undefined,
      tagline: text(body.tagline, 60) || undefined,
      updatedAt: Date.now(),
    });
    return Response.json({ settings: saved }, { headers: NO_STORE });
  } catch {
    return Response.json({ error: "save_failed" }, { status: 502 });
  }
}
