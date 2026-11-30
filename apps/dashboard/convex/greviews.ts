import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
  query,
} from "./_generated/server";
import { requireStaff } from "./access";

/**
 * Google reviews of the bars (Dashboard → "Avaliações do Google"), from the
 * official Places API (New) with GOOGLE_PLACES_API_KEY (Convex env):
 * rating, review count, address, phone, opening hours, Maps link and the
 * reviews Google returns (at most 5 per request). Every 30 minutes; the
 * reviews are kept, so the list grows with every new one Google shows.
 * A bar's place is found once by a text search and then kept by id.
 */

const PERMS = ["reports"] as const;
const PLACES = "https://places.googleapis.com/v1";

/** How each bar is found on Google the first time. */
const SEARCH: Record<string, string> = {
  vinomad: "VINOMAD Wine Grill Gather Valletta Waterfront Floriana Malta",
  "the-brew": "The Brew Sliema Malta",
  "ribs-house": "Ribs House by The Brew Naxxar Malta",
};

const DETAIL_FIELDS = [
  "id",
  "displayName",
  "rating",
  "userRatingCount",
  "formattedAddress",
  "nationalPhoneNumber",
  "internationalPhoneNumber",
  "websiteUri",
  "googleMapsUri",
  "regularOpeningHours",
  "currentOpeningHours",
  "businessStatus",
  "reviews",
].join(",");

/* -------------------------------- storage -------------------------------- */

export const configs = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("gPlaces").collect();
    const known = new Map(rows.map((r) => [r.company, r]));
    return Object.entries(SEARCH).map(([company, search]) => ({
      company,
      search: known.get(company)?.search ?? search,
      placeId: known.get(company)?.placeId ?? null,
    }));
  },
});

export const savePlace = internalMutation({
  args: {
    company: v.string(),
    search: v.string(),
    placeId: v.string(),
    place: v.any(),
    reviews: v.array(v.any()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    const old = await ctx.db
      .query("gPlaces")
      .withIndex("by_company", (q) => q.eq("company", a.company))
      .unique();
    const doc = {
      company: a.company,
      search: a.search,
      placeId: a.placeId,
      place: a.place,
      updatedAt: now,
      error: a.error,
    };
    if (old) {
      await ctx.db.replace(old._id, doc);
    } else {
      await ctx.db.insert("gPlaces", doc);
    }
    let added = 0;
    for (const r of a.reviews as Record<string, unknown>[]) {
      const id = String(r.id ?? "");
      if (!id) {
        continue;
      }
      const row = {
        company: a.company,
        placeId: a.placeId,
        reviewId: id,
        rating: Number(r.rating) || 0,
        text: String(r.text ?? ""),
        lang: String(r.lang ?? ""),
        original: r.original ? String(r.original) : undefined,
        originalLang: r.originalLang ? String(r.originalLang) : undefined,
        author: String(r.author ?? ""),
        authorUri: r.authorUri ? String(r.authorUri) : undefined,
        authorPhoto: r.authorPhoto ? String(r.authorPhoto) : undefined,
        mapsUri: r.mapsUri ? String(r.mapsUri) : undefined,
        publishedAt: Number(r.publishedAt) || now,
        seenAt: now,
      };
      const prev = await ctx.db
        .query("gReviews")
        .withIndex("by_review", (q) => q.eq("reviewId", id))
        .unique();
      if (prev) {
        // Text or stars edited by the author
        if (prev.rating !== row.rating || prev.text !== row.text) {
          await ctx.db.patch(prev._id, {
            rating: row.rating,
            text: row.text,
            seenAt: now,
          });
        }
      } else {
        await ctx.db.insert("gReviews", row);
        added++;
      }
    }
    return { added };
  },
});

export const saveError = internalMutation({
  args: { company: v.string(), search: v.string(), error: v.string() },
  handler: async (ctx, a) => {
    const old = await ctx.db
      .query("gPlaces")
      .withIndex("by_company", (q) => q.eq("company", a.company))
      .unique();
    if (old) {
      await ctx.db.patch(old._id, { error: a.error, updatedAt: Date.now() });
    } else {
      await ctx.db.insert("gPlaces", {
        company: a.company,
        search: a.search,
        placeId: "",
        place: null,
        updatedAt: Date.now(),
        error: a.error,
      });
    }
  },
});

/* ---------------------------------- sync --------------------------------- */

async function google(path: string, key: string, mask: string, body?: unknown) {
  const res = await fetch(`${PLACES}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": mask,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 200);
    try {
      msg = JSON.parse(text)?.error?.message ?? msg;
    } catch {
      // not JSON
    }
    throw new Error(`Google ${res.status}: ${msg}`);
  }
  return JSON.parse(text);
}

/** Cron: every bar's place details and reviews. Needs the API key. */
export const syncAll = internalAction({
  args: {},
  handler: async (ctx) => {
    const key = process.env.GOOGLE_PLACES_API_KEY ?? "";
    if (!key) {
      return { skipped: "no GOOGLE_PLACES_API_KEY" };
    }
    const out: Record<string, unknown> = {};
    for (const c of await ctx.runQuery(internal.greviews.configs, {})) {
      try {
        let placeId = c.placeId;
        if (!placeId) {
          const found = await google(
            "/places:searchText",
            key,
            "places.id,places.displayName,places.formattedAddress",
            {
              textQuery: c.search,
              maxResultCount: 1,
            }
          );
          placeId = found?.places?.[0]?.id ?? null;
          if (!placeId) {
            throw new Error(`Nada encontrado no Google para "${c.search}".`);
          }
        }
        const p = await google(
          `/places/${placeId}?languageCode=en`,
          key,
          DETAIL_FIELDS
        );
        const reviews = ((p.reviews ?? []) as Record<string, any>[]).map(
          (r) => ({
            id: r.name,
            rating: r.rating,
            text: r.text?.text ?? "",
            lang: r.text?.languageCode ?? "",
            original: r.originalText?.text,
            originalLang: r.originalText?.languageCode,
            author: r.authorAttribution?.displayName ?? "",
            authorUri: r.authorAttribution?.uri,
            authorPhoto: r.authorAttribution?.photoUri,
            mapsUri: r.googleMapsUri,
            publishedAt: Date.parse(r.publishTime ?? "") || Date.now(),
          })
        );
        const place = {
          name: p.displayName?.text ?? "",
          rating: p.rating ?? null,
          count: p.userRatingCount ?? 0,
          address: p.formattedAddress ?? "",
          phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? "",
          website: p.websiteUri ?? "",
          mapsUri: p.googleMapsUri ?? "",
          status: p.businessStatus ?? "",
          openNow:
            p.currentOpeningHours?.openNow ??
            p.regularOpeningHours?.openNow ??
            null,
          hours: p.regularOpeningHours?.weekdayDescriptions ?? [],
          periods: p.regularOpeningHours?.periods ?? [],
        };
        out[c.company] = await ctx.runMutation(internal.greviews.savePlace, {
          company: c.company,
          search: c.search,
          placeId,
          place,
          reviews,
        });
      } catch (e) {
        await ctx.runMutation(internal.greviews.saveError, {
          company: c.company,
          search: c.search,
          error: (e as Error).message.slice(0, 300),
        });
        out[c.company] = { error: (e as Error).message };
      }
    }
    return out;
  },
});

/* --------------------------------- screen -------------------------------- */

async function canSee(
  ctx: QueryCtx,
  session: string | undefined,
  company: string
) {
  try {
    await requireStaff(ctx, session, [...PERMS], company);
    return true;
  } catch {
    return false;
  }
}

/** Places and the latest reviews of the given bars the user can see. */
export const overview = query({
  args: {
    session: v.optional(v.string()),
    companies: v.array(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { session, companies, limit }) => {
    const places: unknown[] = [];
    const reviews: unknown[] = [];
    for (const company of companies.slice(0, 10)) {
      if (!(await canSee(ctx, session, company))) {
        continue;
      }
      const p = await ctx.db
        .query("gPlaces")
        .withIndex("by_company", (q) => q.eq("company", company))
        .unique();
      places.push({
        company,
        placeId: p?.placeId || null,
        place: p?.place ?? null,
        updatedAt: p?.updatedAt ?? null,
        error: p?.error ?? null,
      });
      const rows = await ctx.db
        .query("gReviews")
        .withIndex("by_company_time", (q) => q.eq("company", company))
        .order("desc")
        .take(Math.min(500, limit ?? 300));
      for (const { _id, _creationTime, ...r } of rows) {
        reviews.push(r);
      }
    }
    return {
      configured: Boolean(process.env.GOOGLE_PLACES_API_KEY),
      places,
      reviews,
    };
  },
});
