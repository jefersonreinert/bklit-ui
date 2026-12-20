import { readFileSync } from "node:fs";
import { NOTES_TOOLS } from "./notes-tools.ts";

/** `notas`: the notes tools from any terminal of the Casa Brasa app. */

const HELP = `notas — notas do app Casa Brasa no terminal

  notas listar [busca]            lista as notas (mais recentes primeiro)
  notas tag <tag>                 notas com a #tag
  notas ver <nota>                mostra a nota (id ou título)
  notas criar <título> [texto]    cria uma nota (texto "-" lê da entrada)
  notas acrescentar <nota> <texto>  acrescenta texto no fim (texto "-" lê da entrada)
  notas anexar <nota> <arquivo>   anexa imagem, PDF, áudio…
  notas anexo <id>                baixa um anexo para ~/.casabrasa/anexos
  notas transcrever <arquivo|att:id> [nota]  transcreve um áudio
  notas apagar <nota>             apaga a nota

No Claude Code aberto pelo app, peça em português: "leia a nota X", "analise a imagem da nota Y"…`;

const tool = (name: string) => {
  const t = NOTES_TOOLS.find((x) => x.name === name);
  if (!t) {
    throw new Error(name);
  }
  return t;
};

const stdinOr = (v: string | undefined) => (v === "-" ? readFileSync(0, "utf8") : (v ?? ""));

async function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  const calls: Record<string, () => [string, Record<string, unknown>]> = {
    listar: () => ["notas_listar", { busca: rest.join(" ") || undefined, limite: 50 }],
    tag: () => ["notas_listar", { tag: rest[0]?.replace(/^#/, ""), limite: 100 }],
    ver: () => ["notas_ler", { nota: rest.join(" ") }],
    criar: () => ["notas_criar", { titulo: rest[0], conteudo: stdinOr(rest.slice(1).join(" ") || undefined) }],
    acrescentar: () => ["notas_editar", { nota: rest[0], acrescentar: stdinOr(rest.slice(1).join(" ")) }],
    anexar: () => ["notas_anexar_arquivo", { nota: rest[0], caminho: rest[1] }],
    anexo: () => ["notas_abrir_anexo", { anexo: rest[0] }],
    transcrever: () => [
      "notas_transcrever_audio",
      rest[0]?.startsWith("att:") ? { anexo: rest[0], salvar_na_nota: rest[1] } : { caminho: rest[0], salvar_na_nota: rest[1] },
    ],
    apagar: () => ["notas_apagar", { nota: rest.join(" ") }],
  };
  const pick = cmd ? calls[cmd] : undefined;
  if (!pick || (cmd !== "listar" && rest.length === 0)) {
    console.log(HELP);
    return cmd && cmd !== "ajuda" && cmd !== "-h" && cmd !== "--help" ? 1 : 0;
  }
  const [name, args] = pick();
  const res = await tool(name).run(args);
  if (name === "notas_listar" && !res.isError) {
    const first = res.content[0];
    const data = JSON.parse(first?.type === "text" ? first.text : "{}") as {
      total: number;
      notes: { id: string; title: string; folder: string; tags: string[]; updatedAt: string }[];
    };
    for (const n of data.notes) {
      const where = n.folder ? `  ${n.folder}` : "";
      const tags = n.tags.length ? `  ${n.tags.map((t) => `#${t}`).join(" ")}` : "";
      console.log(`${n.id.padEnd(14)} ${n.title}${where}${tags}`);
    }
    console.log(`\n${data.notes.length} de ${data.total} notas`);
    return 0;
  }
  for (const c of res.content) {
    if (c.type === "text") {
      (res.isError ? console.error : console.log)(c.text);
    }
  }
  return res.isError ? 1 : 0;
}

process.exitCode = await main(process.argv.slice(2));
