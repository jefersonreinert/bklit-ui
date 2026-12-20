import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Client of the desktop app's notes bridge (apps/desktop/notes-bridge.js).
 * Terminal tabs of the app get CASABRASA_NOTES_URL / _TOKEN; elsewhere the
 * bridge's address is read from ~/.casabrasa/notes-bridge.json, written
 * while the app is open.
 */

interface BridgeInfo {
  url: string;
  token: string;
}

function bridge(): BridgeInfo {
  const url = process.env.CASABRASA_NOTES_URL;
  const token = process.env.CASABRASA_NOTES_TOKEN;
  if (url && token) {
    return { url, token };
  }
  try {
    const saved = JSON.parse(readFileSync(join(homedir(), ".casabrasa", "notes-bridge.json"), "utf8")) as BridgeInfo;
    if (saved.url && saved.token) {
      return saved;
    }
  } catch {
    // not running
  }
  throw new Error("O app Casa Brasa não está aberto: abra o app de desktop para acessar as notas.");
}

export async function notesRpc<T = unknown>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const { url, token } = bridge();
  let res: Response;
  try {
    res = await fetch(`${url}/rpc`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ op, args }),
    });
  } catch {
    throw new Error("Não foi possível falar com o app Casa Brasa (ele está aberto?).");
  }
  const body = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; error?: string };
  if (!(res.ok && body.ok)) {
    throw new Error(body.error ?? `Ponte das notas respondeu ${res.status}`);
  }
  return body.result as T;
}

export const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  webm: "audio/webm",
  flac: "audio/flac",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
};

export const mimeOf = (file: string) => MIME[file.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
