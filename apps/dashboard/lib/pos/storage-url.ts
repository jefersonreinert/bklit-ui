/**
 * The database runs on the owner's PC and writes its own local address in
 * every file link (http://127.0.0.1:3210/api/storage/…). A phone or the
 * online app reaches the same files through NEXT_PUBLIC_CONVEX_URL.
 */
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?=\/api\/storage\/)/;

export function storageUrl(
  url: string,
  base = process.env.NEXT_PUBLIC_CONVEX_URL ?? ""
) {
  return base ? url.replace(LOCAL, base.replace(/\/+$/, "")) : url;
}
