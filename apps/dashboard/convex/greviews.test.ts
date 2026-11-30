import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const panel = { subject: "panel", issuer: "https://panel.test" };

const review = (id: string, rating: number, at: number, text = "ok") => ({
  id: `places/P1/reviews/${id}`,
  rating,
  text,
  lang: "en",
  author: `Guest ${id}`,
  publishedAt: at,
});

describe("Google reviews", () => {
  it("keeps each review once, follows edits, and lists the newest first", async () => {
    const t = convexTest(schema, modules);
    const { token } = await t
      .withIdentity(panel)
      .mutation(api.staff.setup, { name: "Admin", pin: "1234", device: "t" });
    const place = { name: "Bar", rating: 4.6, count: 120, address: "Malta", phone: "", website: "", mapsUri: "", status: "OPERATIONAL", openNow: true, hours: [] };
    await t.mutation(internal.greviews.savePlace, {
      company: "main",
      search: "Bar Malta",
      placeId: "P1",
      place,
      reviews: [review("a", 5, 1000), review("b", 2, 3000)],
    });
    const second = await t.mutation(internal.greviews.savePlace, {
      company: "main",
      search: "Bar Malta",
      placeId: "P1",
      place,
      reviews: [review("b", 3, 3000, "better now"), review("c", 4, 2000)],
    });
    expect(second.added).toBe(1);
    const o = await t.query(api.greviews.overview, { session: token, companies: ["main"] });
    expect((o.reviews as { reviewId: string }[]).map((r) => r.reviewId.split("/").pop())).toEqual(["b", "c", "a"]);
    expect(o.reviews[0]).toMatchObject({ rating: 3, text: "better now" });
    expect(o.places[0]).toMatchObject({ company: "main", placeId: "P1" });
  });
});
