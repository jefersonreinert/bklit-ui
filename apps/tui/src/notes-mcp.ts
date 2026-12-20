import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { NOTES_TOOLS } from "./notes-tools.ts";

/**
 * MCP server (stdio) with the Casa Brasa notes tools, for Claude Code:
 *   claude --mcp-config ~/.casabrasa/mcp-notas.json   (the app's terminal does this)
 *   claude mcp add --scope user casabrasa-notas -- node <repo>/apps/tui/bin/notes-mcp.mjs
 * It talks to the desktop app's notes bridge, so the app must be open.
 */

const server = new McpServer(
  { name: "casabrasa-notas", version: "0.1.0" },
  {
    instructions:
      "Notas do app Casa Brasa (estilo Notion, Markdown com [[links]] e #tags). Leia antes de editar; ao editar um trecho, envie o conteúdo completo sem perder anexos att:<id>. Imagens: notas_abrir_anexo. Áudio: notas_transcrever_audio. PDFs: notas_abrir_anexo e depois leia o arquivo salvo.",
  }
);

for (const t of NOTES_TOOLS) {
  server.registerTool(
    t.name,
    {
      description: t.description,
      inputSchema: t.shape,
      annotations: { readOnlyHint: t.readOnly, destructiveHint: t.destructive ?? false },
    },
    (args: Record<string, unknown>) => t.run(args)
  );
}

await server.connect(new StdioServerTransport());
