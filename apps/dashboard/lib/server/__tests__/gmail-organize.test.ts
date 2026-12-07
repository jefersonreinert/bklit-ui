import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { runGoogleTool } from "../google-tools";

interface Call {
  method: string;
  url: string;
  body?: unknown;
}
const realFetch = globalThis.fetch;

/** Fake Gmail: `total` messages match any search; labels "Fornecedores". */
function fakeGmail(total: number) {
  const calls: Call[] = [];
  globalThis.fetch = ((input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const json = (v: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(v), { status }));
    if (url.includes("/messages/batchModify")) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.includes("/messages?")) {
      return json({
        messages: Array.from({ length: total }, (_, i) => ({ id: `m${i}` })),
      });
    }
    if (url.includes("/threads/")) {
      return json({ messages: [{ id: "t1a" }, { id: "t1b" }] });
    }
    if (url.endsWith("/labels") && method === "GET") {
      return json({
        labels: [
          { id: "INBOX", name: "INBOX", type: "system" },
          { id: "Label_1", name: "Fornecedores", type: "user" },
        ],
      });
    }
    if (url.endsWith("/labels") && method === "POST") {
      return json({ id: "Label_2", name: body.name, type: "user" });
    }
    if (url.includes("/labels/") && method === "PATCH") {
      return json({ id: "Label_1", name: body.name, type: "user" });
    }
    return json({ error: { message: "unexpected" } }, 500);
  }) as typeof fetch;
  return calls;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("gmail_organize", () => {
  it("trashes a small search right away", async () => {
    const calls = fakeGmail(12);
    const r = await runGoogleTool("tok", "gmail_organize", {
      action: "trash",
      query: 'subject:"Falha no deploy"',
    });
    assert.equal(r.isError, false, r.content);
    assert.ok(r.content.startsWith("12 mensagens movidas para a Lixeira"));
    const batch = calls.find((c) => c.url.includes("batchModify"));
    assert.deepEqual(batch?.body, {
      ids: Array.from({ length: 12 }, (_, i) => `m${i}`),
      addLabelIds: ["TRASH"],
    });
  });

  it("asks for confirmation on a big search and changes nothing", async () => {
    const calls = fakeGmail(120);
    const r = await runGoogleTool("tok", "gmail_organize", {
      action: "trash",
      query: "from:github.com",
    });
    assert.ok(r.content.includes("120 mensagens. NADA foi alterado"));
    assert.equal(calls.filter((c) => c.method !== "GET").length, 0);
    const ok = await runGoogleTool("tok", "gmail_organize", {
      action: "trash",
      query: "from:github.com",
      confirm: true,
    });
    assert.ok(ok.content.startsWith("120 mensagens movidas"));
  });

  it("moves threads to a new label, out of the inbox", async () => {
    const calls = fakeGmail(0);
    const r = await runGoogleTool("tok", "gmail_organize", {
      action: "move",
      thread_ids: ["t1"],
      label: "Reservas",
    });
    assert.equal(r.isError, false, r.content);
    assert.ok(r.content.includes('2 mensagens movidas para "Reservas"'));
    const batch = calls.find((c) => c.url.includes("batchModify"));
    assert.deepEqual(batch?.body, {
      ids: ["t1a", "t1b"],
      addLabelIds: ["Label_2"],
      removeLabelIds: ["INBOX"],
    });
  });

  it("needs thread_ids or a query", async () => {
    fakeGmail(0);
    const r = await runGoogleTool("tok", "gmail_organize", {
      action: "archive",
    });
    assert.equal(r.isError, true);
  });
});

describe("gmail_labels", () => {
  it("renames a label by name", async () => {
    fakeGmail(0);
    const r = await runGoogleTool("tok", "gmail_labels", {
      action: "rename",
      name: "fornecedores",
      new_name: "Fornecedores 2027",
    });
    assert.equal(r.content, 'Marcador renomeado para "Fornecedores 2027".');
  });

  it("refuses to rename system labels", async () => {
    fakeGmail(0);
    const r = await runGoogleTool("tok", "gmail_labels", {
      action: "rename",
      name: "inbox",
      new_name: "x",
    });
    assert.equal(r.isError, true);
  });
});
