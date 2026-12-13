/**
 * Safari gives a site about 5 MB of localStorage. When it is full, any
 * setItem throws QuotaExceededError and the screen that called it breaks.
 * This wraps setItem once: on a full storage it drops the caches that can
 * be fetched again and retries; if it still doesn't fit, the value is just
 * not saved (a warning instead of a broken page).
 */

/** Keys that are only caches (re-downloaded when missing). */
const EVICTABLE = ["cb:broker-catalog", "cb:logo-keys", "cb:logo-exchanges"];
const CACHE_HINT = /cache/i;

const isQuota = (e: unknown) =>
  e instanceof DOMException &&
  (e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22);

function evict(storage: Storage, keep: string) {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k !== keep && (EVICTABLE.includes(k) || CACHE_HINT.test(k))) {
      keys.push(k);
    }
  }
  for (const k of keys) {
    storage.removeItem(k);
  }
}

declare global {
  interface Window {
    __cbStorageGuard?: boolean;
  }
}

if (typeof window !== "undefined" && !window.__cbStorageGuard) {
  window.__cbStorageGuard = true;
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function guardedSetItem(key, value) {
    try {
      setItem.call(this, key, value);
    } catch (e) {
      if (!isQuota(e)) {
        throw e;
      }
      evict(this, key);
      try {
        setItem.call(this, key, value);
      } catch (again) {
        if (!isQuota(again)) {
          throw again;
        }
        console.warn(`Armazenamento cheio: "${key}" não foi guardado`);
      }
    }
  };
  // The broker catalog moved to Cache Storage: free its old copy (~2 MB)
  try {
    localStorage.removeItem("cb:broker-catalog");
  } catch {
    // storage blocked (private mode)
  }
}

export {};
