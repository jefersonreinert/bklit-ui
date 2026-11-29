import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TemplateIndex } from "../i18n/templates";

const EN: Record<string, string> = {
  "{0} pedidos": "{0} orders",
  "Atualizado {0}": "Updated {0}",
  "há {0} min": "{0} min ago",
  "{0} de {1} produtos vendidos": "{0} of {1} products sold",
  "Remover a área {0}?": "Remove the area {0}?",
};
const index = new TemplateIndex(Object.keys(EN));
const look = (k: string) => EN[k];

describe("TemplateIndex", () => {
  it("rebuilds texts with values in the language", () => {
    assert.equal(index.match("15 pedidos", look), "15 orders");
    assert.equal(
      index.match("29 de 91 produtos vendidos", look),
      "29 of 91 products sold"
    );
    assert.equal(
      index.match("Remover a área Bar?", look),
      "Remove the area Bar?"
    );
  });
  it("translates values that are texts themselves", () => {
    assert.equal(index.match("Atualizado há 5 min", look), "Updated 5 min ago");
  });
  it("leaves unknown texts alone", () => {
    assert.equal(index.match("Wine Experience", look), null);
    assert.equal(index.match("pedidos", look), null);
  });
});

describe("TemplateIndex specificity", () => {
  it("prefers the most specific template", () => {
    const dict: Record<string, string> = {
      "Margem {0}": "Margin {0}",
      "Margem líquida {0}": "Net margin {0}",
    };
    const ix = new TemplateIndex(Object.keys(dict));
    assert.equal(
      ix.match("Margem líquida 11,4%", (k) => dict[k]),
      "Net margin 11,4%"
    );
    assert.equal(
      ix.match("Margem 9%", (k) => dict[k]),
      "Margin 9%"
    );
  });
});
