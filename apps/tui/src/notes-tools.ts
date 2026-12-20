import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { mimeOf, notesRpc } from "./notes-client.ts";

/**
 * Notes tools for Claude: list, read, create, edit and delete notes, open
 * attachments (images come back as images Claude can see; PDFs, audio and
 * other files are saved to disk so Claude Code can open them), attach local
 * files, and transcribe audio. Shared by the MCP server (Claude Code) and the
 * TUI's agent.
 */

type Content =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

export interface ToolResult {
  [key: string]: unknown;
  content: Content[];
  isError?: boolean;
}

export interface NotesTool {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  readOnly: boolean;
  destructive?: boolean;
  run: (args: Record<string, unknown>) => Promise<ToolResult>;
}

/** Downloaded attachments go here, so Claude Code can open them with Read. */
export const FILES_DIR = join(homedir(), ".casabrasa", "anexos");

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp"]);
const MAX_INLINE_IMAGE = 5 * 1024 * 1024;

const text = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});

const fail = (e: unknown): ToolResult => ({
  content: [{ type: "text", text: `Erro: ${e instanceof Error ? e.message : String(e)}` }],
  isError: true,
});

const guard =
  (fn: (a: Record<string, unknown>) => Promise<ToolResult>) =>
  async (a: Record<string, unknown>) => {
    try {
      return await fn(a);
    } catch (e) {
      return fail(e);
    }
  };

interface FilePayload {
  id: string;
  name: string;
  type: string;
  size: number;
  base64: string;
}

const safeName = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "_").slice(0, 120) || "arquivo";

function saveLocal(f: FilePayload) {
  mkdirSync(FILES_DIR, { recursive: true });
  const file = join(FILES_DIR, `${f.id}-${safeName(f.name)}`);
  writeFileSync(file, Buffer.from(f.base64, "base64"));
  return file;
}

const NOTA = z.string().describe("Id da nota ou o título (exato ou parte dele)");

export const NOTES_TOOLS: NotesTool[] = [
  {
    name: "notas_listar",
    description:
      "Lista as notas do app Casa Brasa (mais recentes primeiro). Filtra por texto, #tag ou pasta. Devolve id, título, pasta, tags e ids dos anexos (sem o texto inteiro).",
    shape: {
      busca: z.string().optional().describe("Texto a procurar no título e no conteúdo"),
      tag: z.string().optional().describe("Tag sem #, ex.: fornecedores"),
      pasta: z.string().optional().describe('Pasta exata, ex.: "Restaurante/Fornecedores" ("" = raiz)'),
      limite: z.number().int().min(1).max(500).default(50),
    },
    readOnly: true,
    run: guard(async (a) =>
      text(await notesRpc("list", { query: a.busca, tag: a.tag, folder: a.pasta, limit: a.limite }))
    ),
  },
  {
    name: "notas_ler",
    description:
      "Lê uma nota inteira (Markdown). Anexos aparecem como att:<id>; use notas_abrir_anexo para ver imagens, PDFs ou áudio.",
    shape: { nota: NOTA },
    readOnly: true,
    run: guard(async (a) => {
      const n = await notesRpc<{ content: string } & Record<string, unknown>>("get", { ref: a.nota });
      const { content, ...meta } = n;
      return { content: [{ type: "text", text: `${JSON.stringify(meta, null, 2)}\n\n---\n\n${content}` }] };
    }),
  },
  {
    name: "notas_criar",
    description:
      "Cria uma nota nova. Conteúdo em Markdown; use [[Título]] para ligar notas e #tag para tags. Opcionalmente dentro de outra nota (subpágina) ou de uma pasta.",
    shape: {
      titulo: z.string().min(1),
      conteudo: z.string().default(""),
      pasta: z.string().optional().describe("Pasta, ex.: Restaurante/Receitas"),
      dentro_de: z.string().optional().describe("Id ou título da nota-mãe (vira subpágina)"),
    },
    readOnly: false,
    run: guard(async (a) =>
      text(await notesRpc("create", { title: a.titulo, content: a.conteudo, folder: a.pasta, parent: a.dentro_de }))
    ),
  },
  {
    name: "notas_editar",
    description:
      "Edita uma nota: substitui o conteúdo inteiro (conteudo), ou acrescenta texto no fim (acrescentar), e/ou muda título, pasta ou fixação. Para editar um trecho, leia a nota, altere e envie o conteúdo completo; não apague anexos (att:<id>) sem pedirem.",
    shape: {
      nota: NOTA,
      conteudo: z.string().optional().describe("Novo conteúdo completo (substitui tudo)"),
      acrescentar: z.string().optional().describe("Texto a acrescentar no fim"),
      titulo: z.string().optional(),
      pasta: z.string().optional(),
      fixada: z.boolean().optional(),
    },
    readOnly: false,
    run: guard(async (a) =>
      text(
        await notesRpc("update", {
          ref: a.nota,
          content: a.conteudo,
          append: a.acrescentar,
          title: a.titulo,
          folder: a.pasta,
          pinned: a.fixada,
        })
      )
    ),
  },
  {
    name: "notas_apagar",
    description: "Apaga uma nota (as subpáginas sobem um nível). Só use quando o usuário pedir claramente.",
    shape: { nota: NOTA },
    readOnly: false,
    destructive: true,
    run: guard(async (a) => text(await notesRpc("delete", { ref: a.nota }))),
  },
  {
    name: "notas_abrir_anexo",
    description:
      "Abre um anexo de nota (att:<id>). Imagens voltam como imagem para você analisar. Todo anexo também é salvo em ~/.casabrasa/anexos e o caminho é devolvido: abra PDFs e textos com a ferramenta de leitura de arquivos; para áudio use notas_transcrever_audio.",
    shape: { anexo: z.string().describe("Id do anexo, com ou sem att:") },
    readOnly: true,
    run: guard(async (a) => {
      const f = await notesRpc<FilePayload>("file", { id: a.anexo });
      const file = saveLocal(f);
      const info = `Anexo ${f.name} (${f.type}, ${Math.round(f.size / 1024)} KB) salvo em: ${file}`;
      if (IMAGE_TYPES.has(f.type) && f.size <= MAX_INLINE_IMAGE) {
        return { content: [{ type: "image", data: f.base64, mimeType: f.type }, { type: "text", text: info }] };
      }
      if (f.type.startsWith("text/") || f.type === "application/json") {
        const body = Buffer.from(f.base64, "base64").toString("utf8");
        return text(`${info}\n\n${body.slice(0, 100_000)}`);
      }
      return text(info);
    }),
  },
  {
    name: "notas_transcrever_audio",
    description:
      "Transcreve um áudio: um anexo de nota (anexo) ou um arquivo deste computador (caminho). Áudios curtos (até ~2 MB). Pode salvar o texto numa nota.",
    shape: {
      anexo: z.string().optional().describe("Id do anexo de áudio (att:<id>)"),
      caminho: z.string().optional().describe("Caminho de um arquivo de áudio local"),
      salvar_na_nota: z.string().optional().describe("Id ou título da nota onde acrescentar a transcrição"),
    },
    readOnly: false,
    run: guard(async (a) => {
      let args: Record<string, unknown>;
      if (typeof a.caminho === "string" && a.caminho) {
        const p = resolve(a.caminho);
        args = { base64: readFileSync(p).toString("base64"), type: mimeOf(p) };
      } else if (typeof a.anexo === "string" && a.anexo) {
        args = { id: a.anexo };
      } else {
        throw new Error("Informe anexo ou caminho.");
      }
      const { text: t } = await notesRpc<{ text: string }>("transcribe", args);
      if (typeof a.salvar_na_nota === "string" && a.salvar_na_nota) {
        await notesRpc("update", { ref: a.salvar_na_nota, append: `> Transcrição\n\n${t}` });
      }
      return text(t || "(sem fala reconhecida)");
    }),
  },
  {
    name: "notas_anexar_arquivo",
    description:
      "Anexa um arquivo deste computador (imagem, PDF, áudio…) a uma nota; imagens aparecem dentro da nota. Máximo 25 MB.",
    shape: {
      nota: NOTA,
      caminho: z.string().describe("Caminho do arquivo local"),
      nome: z.string().optional().describe("Nome a mostrar (padrão: nome do arquivo)"),
    },
    readOnly: false,
    run: guard(async (a) => {
      const p = resolve(String(a.caminho));
      if (statSync(p).size > 25 * 1024 * 1024) {
        throw new Error("Arquivo grande demais (máximo 25 MB).");
      }
      return text(
        await notesRpc("attach", {
          ref: a.nota,
          name: typeof a.nome === "string" && a.nome ? a.nome : basename(p),
          type: mimeOf(p),
          base64: readFileSync(p).toString("base64"),
        })
      );
    }),
  },
];
