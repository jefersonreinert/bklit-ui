/**
 * Notion-style formulas for database columns, evaluated safely (a small
 * parser, never eval): prop("Preço") * prop("Qtd"), if(prop("Pago"), "✓", ""),
 * round(prop("Total") / 3, 2), dateBetween(prop("Fim"), prop("Início"), "days")…
 */

export type FormulaValue = number | string | boolean | Date | null;

type Node =
  | { k: "lit"; v: FormulaValue }
  | { k: "prop"; name: string }
  | { k: "call"; name: string; args: Node[] }
  | { k: "un"; op: string; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node };

type Tok = { t: "num" | "str" | "id" | "op"; v: string };

const SPACE = /\s/;
const DIGIT = /[0-9.]/;
const IDENT = /[A-Za-z_À-ÿ]/;
const IDENT_REST = /[A-Za-z0-9_À-ÿ]/;
const OPS = ["==", "!=", ">=", "<=", "&&", "||", ">", "<", "+", "-", "*", "/", "%", "^", "!", "(", ")", ",", "?", ":"];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i] ?? "";
    if (SPACE.test(c)) {
      i++;
      continue;
    }
    if (DIGIT.test(c)) {
      let j = i;
      while (j < src.length && DIGIT.test(src[j] ?? "")) {
        j++;
      }
      out.push({ t: "num", v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '"' || c === "'" || c === "“") {
      const close = c === "“" ? "”" : c;
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== close) {
        if (src[j] === "\\" && j + 1 < src.length) {
          j++;
        }
        s += src[j];
        j++;
      }
      out.push({ t: "str", v: s });
      i = j + 1;
      continue;
    }
    if (IDENT.test(c)) {
      let j = i;
      while (j < src.length && IDENT_REST.test(src[j] ?? "")) {
        j++;
      }
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) {
      throw new Error(`Caractere inesperado: ${c}`);
    }
    out.push({ t: "op", v: op });
    i += op.length;
  }
  return out;
}

const PREC: Record<string, number> = {
  "||": 1,
  or: 1,
  "&&": 2,
  and: 2,
  "==": 3,
  "!=": 3,
  ">": 4,
  "<": 4,
  ">=": 4,
  "<=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
  "%": 6,
  "^": 7,
};

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const take = () => {
    const t = toks[p++];
    if (!t) {
      throw new Error("Fórmula incompleta");
    }
    return t;
  };
  const expect = (v: string) => {
    const t = take();
    if (t.v !== v) {
      throw new Error(`Esperava "${v}"`);
    }
  };
  const primary = (): Node => {
    const t = take();
    if (t.t === "num") {
      return { k: "lit", v: Number(t.v) };
    }
    if (t.t === "str") {
      return { k: "lit", v: t.v };
    }
    if (t.t === "op" && t.v === "(") {
      const e = ternary();
      expect(")");
      return e;
    }
    if (t.t === "op" && (t.v === "-" || t.v === "!")) {
      return { k: "un", op: t.v, a: unary() };
    }
    if (t.t === "id") {
      const low = t.v.toLowerCase();
      if (low === "true" || low === "false") {
        return { k: "lit", v: low === "true" };
      }
      if (low === "not") {
        return { k: "un", op: "!", a: unary() };
      }
      if (peek()?.v === "(") {
        take();
        const args: Node[] = [];
        if (peek()?.v !== ")") {
          args.push(ternary());
          while (peek()?.v === ",") {
            take();
            args.push(ternary());
          }
        }
        expect(")");
        if (low === "prop") {
          const a = args[0];
          if (a?.k !== "lit" || typeof a.v !== "string") {
            throw new Error('Use prop("Nome da coluna")');
          }
          return { k: "prop", name: a.v };
        }
        return { k: "call", name: low, args };
      }
      // A bare word: a column name without prop()
      return { k: "prop", name: t.v };
    }
    throw new Error(`Inesperado: ${t.v}`);
  };
  const unary = (): Node => primary();
  const binary = (min: number): Node => {
    let left = unary();
    for (;;) {
      const t = peek();
      const op = t?.t === "id" ? t.v.toLowerCase() : t?.v;
      const prec = op ? PREC[op] : undefined;
      if (!(op && prec) || prec < min || (t?.t !== "op" && t?.t !== "id")) {
        return left;
      }
      take();
      // ^ is right-associative
      const right = binary(op === "^" ? prec : prec + 1);
      left = { k: "bin", op, a: left, b: right };
    }
  };
  const ternary = (): Node => {
    const cond = binary(1);
    if (peek()?.v === "?") {
      take();
      const a = ternary();
      expect(":");
      const b = ternary();
      return { k: "call", name: "if", args: [cond, a, b] };
    }
    return cond;
  };
  const tree = ternary();
  if (p < toks.length) {
    throw new Error(`Sobrou: ${toks[p]?.v}`);
  }
  return tree;
}

/* ------------------------------- evaluation ------------------------------ */

const num = (v: FormulaValue): number => {
  if (typeof v === "number") {
    return v;
  }
  if (typeof v === "boolean") {
    return v ? 1 : 0;
  }
  if (v instanceof Date) {
    return v.getTime();
  }
  if (v === null || v === "") {
    return 0;
  }
  const n = Number(String(v).replace(",", "."));
  return Number.isNaN(n) ? 0 : n;
};
const str = (v: FormulaValue): string => {
  if (v === null) {
    return "";
  }
  if (v instanceof Date) {
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    return String(Math.round(v * 1e6) / 1e6);
  }
  if (typeof v === "boolean") {
    return v ? "Sim" : "Não";
  }
  return v;
};
const bool = (v: FormulaValue): boolean => {
  if (typeof v === "string") {
    return v !== "" && v.toLowerCase() !== "não" && v.toLowerCase() !== "no";
  }
  return Boolean(v);
};
const date = (v: FormulaValue): Date | null => {
  if (v instanceof Date) {
    return v;
  }
  if (typeof v === "number") {
    return new Date(v);
  }
  if (typeof v === "string" && v) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  }
  return null;
};

const UNIT_MS: Record<string, number> = {
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
  weeks: 604_800_000,
  minutos: 60_000,
  horas: 3_600_000,
  dias: 86_400_000,
  semanas: 604_800_000,
};

function addTo(d: Date, n: number, unit: string) {
  const r = new Date(d);
  const u = unit.toLowerCase();
  if (u.startsWith("month") || u.startsWith("mes") || u.startsWith("mês")) {
    r.setMonth(r.getMonth() + n);
  } else if (u.startsWith("year") || u.startsWith("ano")) {
    r.setFullYear(r.getFullYear() + n);
  } else {
    r.setTime(r.getTime() + n * (UNIT_MS[u] ?? UNIT_MS.days ?? 0));
  }
  return r;
}

type Fn = (args: FormulaValue[]) => FormulaValue;
const FNS: Record<string, Fn> = {
  round: ([x, d]) => {
    const f = 10 ** num(d ?? 0);
    return Math.round(num(x ?? 0) * f) / f;
  },
  floor: ([x]) => Math.floor(num(x ?? 0)),
  ceil: ([x]) => Math.ceil(num(x ?? 0)),
  abs: ([x]) => Math.abs(num(x ?? 0)),
  sqrt: ([x]) => Math.sqrt(num(x ?? 0)),
  pow: ([a, b]) => num(a ?? 0) ** num(b ?? 0),
  min: (a) => Math.min(...a.map(num)),
  max: (a) => Math.max(...a.map(num)),
  sum: (a) => a.reduce<number>((s, x) => s + num(x), 0),
  average: (a) => (a.length ? a.reduce<number>((s, x) => s + num(x), 0) / a.length : 0),
  concat: (a) => a.map(str).join(""),
  join: ([sep, ...rest]) => rest.map(str).join(str(sep ?? "")),
  lower: ([s]) => str(s ?? "").toLowerCase(),
  upper: ([s]) => str(s ?? "").toUpperCase(),
  length: ([s]) => str(s ?? "").length,
  contains: ([s, sub]) => str(s ?? "").toLowerCase().includes(str(sub ?? "").toLowerCase()),
  replace: ([s, a, b]) => str(s ?? "").split(str(a ?? "")).join(str(b ?? "")),
  slice: ([s, a, b]) => str(s ?? "").slice(num(a ?? 0), b === undefined ? undefined : num(b)),
  tonumber: ([s]) => num(s ?? 0),
  format: ([s]) => str(s ?? ""),
  empty: ([s]) => s === null || s === undefined || str(s) === "",
  not: ([s]) => !bool(s ?? null),
  and: (a) => a.every(bool),
  or: (a) => a.some(bool),
  now: () => new Date(),
  today: () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  },
  datebetween: ([a, b, unit]) => {
    const x = date(a ?? null);
    const y = date(b ?? null);
    if (!(x && y)) {
      return null;
    }
    const u = str(unit ?? "days").toLowerCase();
    if (u.startsWith("month") || u.startsWith("mes") || u.startsWith("mês")) {
      return (x.getFullYear() - y.getFullYear()) * 12 + x.getMonth() - y.getMonth();
    }
    if (u.startsWith("year") || u.startsWith("ano")) {
      return x.getFullYear() - y.getFullYear();
    }
    return Math.trunc((x.getTime() - y.getTime()) / (UNIT_MS[u] ?? 86_400_000));
  },
  dateadd: ([d, n, unit]) => {
    const x = date(d ?? null);
    return x ? addTo(x, num(n ?? 0), str(unit ?? "days")) : null;
  },
  datesubtract: ([d, n, unit]) => {
    const x = date(d ?? null);
    return x ? addTo(x, -num(n ?? 0), str(unit ?? "days")) : null;
  },
  formatdate: ([d]) => {
    const x = date(d ?? null);
    return x ? x.toLocaleDateString("pt-BR") : "";
  },
  year: ([d]) => date(d ?? null)?.getFullYear() ?? null,
  month: ([d]) => {
    const x = date(d ?? null);
    return x ? x.getMonth() + 1 : null;
  },
  day: ([d]) => date(d ?? null)?.getDate() ?? null,
};
// Portuguese aliases
FNS.se = (a) => (bool(a[0] ?? null) ? (a[1] ?? null) : (a[2] ?? null));
FNS.arredondar = FNS.round as Fn;
FNS.soma = FNS.sum as Fn;
FNS.media = FNS.average as Fn;

function evalNode(n: Node, get: (name: string) => FormulaValue): FormulaValue {
  switch (n.k) {
    case "lit":
      return n.v;
    case "prop":
      return get(n.name);
    case "un": {
      const a = evalNode(n.a, get);
      return n.op === "-" ? -num(a) : !bool(a);
    }
    case "call": {
      if (n.name === "if" || n.name === "se") {
        const [c, a, b] = n.args;
        if (!c) {
          return null;
        }
        const branch = bool(evalNode(c, get)) ? a : b;
        return branch ? evalNode(branch, get) : null;
      }
      const fn = FNS[n.name];
      if (!fn) {
        throw new Error(`Função desconhecida: ${n.name}`);
      }
      return fn(n.args.map((a) => evalNode(a, get)));
    }
    case "bin": {
      const a = evalNode(n.a, get);
      if (n.op === "&&" || n.op === "and") {
        return bool(a) && bool(evalNode(n.b, get));
      }
      if (n.op === "||" || n.op === "or") {
        return bool(a) || bool(evalNode(n.b, get));
      }
      const b = evalNode(n.b, get);
      switch (n.op) {
        case "+":
          return typeof a === "string" || typeof b === "string"
            ? str(a) + str(b)
            : num(a) + num(b);
        case "-":
          return num(a) - num(b);
        case "*":
          return num(a) * num(b);
        case "/":
          return num(b) === 0 ? null : num(a) / num(b);
        case "%":
          return num(a) % num(b);
        case "^":
          return num(a) ** num(b);
        case "==":
          return str(a) === str(b);
        case "!=":
          return str(a) !== str(b);
        case ">":
          return num(a) > num(b);
        case "<":
          return num(a) < num(b);
        case ">=":
          return num(a) >= num(b);
        case "<=":
          return num(a) <= num(b);
        default:
          return null;
      }
    }
    default:
      return null;
  }
}

const cache = new Map<string, Node | Error>();
function compiled(src: string): Node | Error {
  let c = cache.get(src);
  if (!c) {
    try {
      c = parse(src);
    } catch (e) {
      c = e instanceof Error ? e : new Error(String(e));
    }
    if (cache.size > 500) {
      cache.clear();
    }
    cache.set(src, c);
  }
  return c;
}

/** Checks a formula; returns the error message or null. */
export function formulaError(src: string): string | null {
  const c = compiled(src);
  return c instanceof Error ? c.message : null;
}

/** Evaluates a formula; `get` returns a column's value by name. Errors → "⚠ …". */
export function evaluateFormula(
  src: string,
  get: (name: string) => FormulaValue
): string {
  const c = compiled(src);
  if (c instanceof Error) {
    return `⚠ ${c.message}`;
  }
  try {
    return str(evalNode(c, get));
  } catch (e) {
    return `⚠ ${e instanceof Error ? e.message : "erro"}`;
  }
}
