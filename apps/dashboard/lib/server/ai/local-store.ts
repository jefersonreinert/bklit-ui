import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ConvexHttpClient } from "convex/browser";
import { type FunctionReference, getFunctionName } from "convex/server";

/**
 * Local stand-in for convex/ai.ts, used when this server can't sign the
 * Convex token (no PANEL_JWT_PRIVATE_KEY: the desktop app's local server).
 * Same functions, same data, in ~/.casabrasa/ai-providers.json, outside
 * the repository. Keys stay sealed with CONNECTORS_SECRET as in Convex.
 */

const FILE = join(homedir(), ".casabrasa", "ai-providers.json");
const MAX_LOG = 300;

type Row = Record<string, unknown> & { _id: string };

interface Data {
  providers: Row[];
  settings: Row | null;
  requests: Row[];
}

function load(): Data {
  try {
    const d = JSON.parse(readFileSync(FILE, "utf8")) as Partial<Data>;
    return { providers: d.providers ?? [], settings: d.settings ?? null, requests: d.requests ?? [] };
  } catch {
    return { providers: [], settings: null, requests: [] };
  }
}

function save(d: Data) {
  mkdirSync(join(homedir(), ".casabrasa"), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(d), { mode: 0o600 });
  renameSync(tmp, FILE);
}

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

type Args = Record<string, unknown>;

const QUERIES: Record<string, (d: Data, a: Args) => unknown> = {
  "ai:config": (d) => ({ providers: d.providers, settings: d.settings }),
  "ai:log": (d, a) =>
    [...d.requests]
      .sort((x, y) => Number(y.createdAt) - Number(x.createdAt))
      .slice(0, Math.min(Number(a.limit ?? 30), 100)),
};

const MUTATIONS: Record<string, (d: Data, a: Args) => unknown> = {
  "ai:saveSettings": (d, a) => {
    d.settings = { _id: d.settings?._id ?? randomUUID(), ...a, key: "router", updatedAt: Date.now() };
  },
  "ai:saveProvider": (d, a) => {
    const { provider, keySealed, keyLast4, cooldownUntil, ...rest } = a;
    let row = d.providers.find((p) => p.provider === provider);
    if (!row) {
      row = { _id: randomUUID(), provider, enabled: false, model: "", status: { state: "unknown" } };
      d.providers.push(row);
    }
    Object.assign(row, clean(rest), { updatedAt: Date.now() });
    // null removes (key, last 4, pause), as in convex/ai.ts
    for (const [k, v] of Object.entries({ keySealed, keyLast4, cooldownUntil })) {
      if (v === null) {
        delete row[k];
      } else if (v !== undefined) {
        row[k] = v;
      }
    }
  },
  "ai:claim": (d, a) => {
    const now = Date.now();
    const same = d.requests.find((r) => r.requestId === a.requestId);
    if (same) {
      if (same.status === "running" && now - Number(same.createdAt) < 120_000) {
        return { state: "running" };
      }
      if (same.status === "ok") {
        return { state: "done", doc: same };
      }
      d.requests = d.requests.filter((r) => r !== same);
    }
    const recent = d.requests
      .filter((r) => r.hash === a.hash && Number(r.createdAt) >= now - Number(a.dedupeMs))
      .sort((x, y) => Number(y.createdAt) - Number(x.createdAt))[0];
    if (recent?.status === "ok" && recent.task === a.task) {
      return { state: "done", doc: recent };
    }
    if (recent?.status === "running" && recent.task === a.task && now - Number(recent.createdAt) < 120_000) {
      return { state: "running" };
    }
    d.requests.push({
      _id: randomUUID(),
      requestId: a.requestId,
      hash: a.hash,
      task: a.task,
      status: "running",
      attempts: [],
      createdAt: now,
    });
    d.requests = d.requests
      .filter((r) => Number(r.createdAt) > now - 30 * 86_400_000)
      .slice(-MAX_LOG);
    return { state: "new" };
  },
  "ai:finish": (d, a) => {
    const { requestId, ok, ...rest } = a;
    const row = d.requests.find((r) => r.requestId === requestId);
    if (row) {
      Object.assign(row, clean(rest), { status: ok ? "ok" : "failed", finishedAt: Date.now() });
    }
  },
  "ai:logCached": (d, a) => {
    const src = d.requests.find((r) => r._id === a.from);
    if (!src || src.requestId === a.requestId) {
      return;
    }
    const now = Date.now();
    d.requests.push({
      _id: randomUUID(),
      requestId: a.requestId,
      hash: a.hash,
      task: a.task,
      status: "ok",
      provider: src.provider,
      model: src.model,
      attempts: [],
      result: src.result,
      cached: true,
      createdAt: now,
      finishedAt: now,
    });
  },
};

// One write at a time (the router writes while a test runs)
let chain: Promise<unknown> = Promise.resolve();

const local = {
  query(ref: FunctionReference<"query">, args: Args = {}) {
    const fn = QUERIES[getFunctionName(ref)];
    if (!fn) {
      return Promise.reject(new Error(`Função local desconhecida: ${getFunctionName(ref)}`));
    }
    return Promise.resolve(fn(load(), args));
  },
  mutation(ref: FunctionReference<"mutation">, args: Args = {}) {
    const fn = MUTATIONS[getFunctionName(ref)];
    if (!fn) {
      return Promise.reject(new Error(`Função local desconhecida: ${getFunctionName(ref)}`));
    }
    const run = chain.then(() => {
      const d = load();
      const out = fn(d, args);
      save(d);
      return out;
    });
    chain = run.catch(() => null);
    return run;
  },
};

/** The local store with the Convex client's query/mutation shape. */
export const localAiDb = local as unknown as ConvexHttpClient;
