import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeLanguage, isMermaid } from "../code-lang";

const known = (id: string) =>
  [
    "python",
    "csharp",
    "cpp",
    "go",
    "jsx",
    "shellscript",
    "vb",
    "java",
  ].includes(id);

describe("codeLanguage", () => {
  it("maps Notion names to grammars and labels", () => {
    assert.deepEqual(codeLanguage("Python", known), {
      id: "python",
      label: "Python",
    });
    assert.deepEqual(codeLanguage("C#", known), { id: "csharp", label: "C#" });
    assert.deepEqual(codeLanguage("c++", known), { id: "cpp", label: "C++" });
    assert.deepEqual(codeLanguage("Shell", known), {
      id: "shellscript",
      label: "Shell",
    });
    assert.deepEqual(codeLanguage("VB.Net", known), {
      id: "vb",
      label: "VB.Net",
    });
    assert.equal(codeLanguage("Java/C/C++/C#", known).id, "java");
  });

  it("falls back to plain text", () => {
    assert.deepEqual(codeLanguage("", known), {
      id: "text",
      label: "Plain Text",
    });
    assert.deepEqual(codeLanguage("plain text", known), {
      id: "text",
      label: "Plain Text",
    });
    assert.equal(codeLanguage("Dhall", known).id, "text");
    assert.equal(codeLanguage("Dhall", known).label, "Dhall");
  });

  it("spots mermaid", () => {
    assert.ok(isMermaid("Mermaid"));
    assert.ok(!isMermaid("markdown"));
  });
});
