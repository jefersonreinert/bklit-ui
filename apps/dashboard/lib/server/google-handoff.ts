/**
 * Google refuses to sign in inside embedded browsers such as the desktop
 * app (Electron), so the app opens the Google login in the system browser
 * with a one-time code. When the login finishes there, the sealed
 * connection waits here (in memory, 10 minutes) until the app claims it
 * with the same code and stores it as its own cookie.
 *
 * In memory only: fine for the desktop app's local server (one process).
 */

const TTL = 10 * 60 * 1000;
export const HANDOFF_CODE = /^[a-f0-9]{32,64}$/;

interface Entry {
  value: string;
  maxAge: number;
  at: number;
}

const store: Map<string, Entry> = ((
  globalThis as { __cbGoogleHandoff?: Map<string, Entry> }
).__cbGoogleHandoff ??= new Map());

function sweep() {
  const now = Date.now();
  for (const [k, v] of store) {
    if (now - v.at > TTL) {
      store.delete(k);
    }
  }
}

export function putHandoff(code: string, sealed: { value: string; maxAge: number }) {
  sweep();
  store.set(code, { ...sealed, at: Date.now() });
}

/** The sealed connection for this code, once (then it is gone). */
export function takeHandoff(code: string) {
  sweep();
  const entry = store.get(code);
  store.delete(code);
  return entry ?? null;
}
