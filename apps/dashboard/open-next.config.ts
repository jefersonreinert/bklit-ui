import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/**
 * Every page is prerendered at build time (client components, no ISR):
 * serve them from Workers Static Assets and answer before the Next.js
 * server even loads (cache interception), instead of rendering each visit.
 * Read-only cache: `fetch(..., { next: { revalidate } })` simply fetches.
 */
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
