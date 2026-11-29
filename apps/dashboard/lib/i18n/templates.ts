/**
 * Texts built with values ("15 pedidos", "Atualizado há 5 min") are on
 * screen as one string that is not in the catalog as such. The extractor
 * keeps them as templates with numbered slots ("{0} pedidos"), translated
 * like any other text; here a text on screen is matched against those
 * templates and rebuilt in the language with the same values (each value
 * translated too when it is itself an interface text, e.g. "há {0} min").
 */

type Template = { re: RegExp; key: string; slots: number[]; fixed: number };

const SLOT = /\{(\d+)\}/g;
const WORD = /\p{L}{2,}/gu;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Index of templates by the words they contain (fast candidate lookup). */
export class TemplateIndex {
  private byWord = new Map<string, Template[]>();
  size = 0;

  constructor(keys: Iterable<string>) {
    for (const key of keys) {
      if (!key.includes("{")) {
        continue;
      }
      const slots = [...key.matchAll(SLOT)].map((m) => Number(m[1]));
      if (!slots.length) {
        continue;
      }
      const statics = key.split(SLOT).filter((_, i) => i % 2 === 0);
      const words = statics.join(" ").toLowerCase().match(WORD);
      if (!words?.length) {
        continue;
      }
      let pattern = "^";
      key.split(SLOT).forEach((part, i) => {
        pattern += i % 2 === 0 ? escape(part) : "(.+?)";
      });
      const t: Template = {
        re: new RegExp(`${pattern}$`, "su"),
        key,
        slots,
        // Letters outside the slots: the more, the more specific
        fixed: statics.join("").replace(/\s+/g, "").length,
      };
      // File under its longest word: rare words keep buckets small
      const word = [...words].sort((a, b) => b.length - a.length)[0] as string;
      const list = this.byWord.get(word) ?? [];
      list.push(t);
      this.byWord.set(word, list);
      this.size++;
    }
  }

  /** The translated text, or null when no template fits. */
  match(
    text: string,
    lookup: (key: string) => string | undefined,
    depth = 0
  ): string | null {
    if (depth > 2 || this.size === 0) {
      return null;
    }
    const words = new Set(text.toLowerCase().match(WORD) ?? []);
    // Every template that fits, most specific first ("Margem líquida {0}"
    // before "Margem {0}")
    const fits: { t: Template; m: RegExpExecArray }[] = [];
    for (const w of words) {
      for (const t of this.byWord.get(w) ?? []) {
        const m = t.re.exec(text);
        if (m) {
          fits.push({ t, m });
        }
      }
    }
    fits.sort((a, b) => b.t.fixed - a.t.fixed);
    for (const { t, m } of fits) {
      {
        const out = lookup(t.key);
        if (!out || out === t.key) {
          continue;
        }
        const values = new Map<number, string>();
        t.slots.forEach((slot, i) => {
          const v = m[i + 1] ?? "";
          values.set(
            slot,
            lookup(v.trim()) ?? this.match(v, lookup, depth + 1) ?? v
          );
        });
        return out.replace(SLOT, (s, n: string) => values.get(Number(n)) ?? s);
      }
    }
    return null;
  }
}
