import { GoogleApiError, gmailFetch } from "./gmail";

/**
 * Organizing the mailbox for the assistant: trash, archive, move, mark,
 * labels. Works on threads (from gmail_search) or on everything a Gmail
 * search matches. "trash" is recoverable for 30 days; "delete_forever"
 * erases for good and always needs the user's confirmation.
 */

export const ORGANIZE_ACTIONS = [
  "trash",
  "untrash",
  "archive",
  "move_to_inbox",
  "move",
  "label",
  "unlabel",
  "mark_read",
  "mark_unread",
  "star",
  "unstar",
  "spam",
  "not_spam",
  "delete_forever",
] as const;
export type OrganizeAction = (typeof ORGANIZE_ACTIONS)[number];

/** Above this many messages from a search, the assistant must confirm first. */
export const CONFIRM_ABOVE = 50;
const MAX_MESSAGES = 2000;
const MAX_THREADS = 100;
const BATCH = 1000;

export interface GmailLabel {
  id: string;
  name: string;
  type: "system" | "user";
  messagesTotal?: number;
  messagesUnread?: number;
}

export async function listLabels(token: string) {
  const res = await gmailFetch<{ labels?: GmailLabel[] }>(token, "/labels");
  return res.labels ?? [];
}

const SYSTEM_ALIASES: Record<string, string> = {
  inbox: "INBOX",
  "caixa de entrada": "INBOX",
  starred: "STARRED",
  estrela: "STARRED",
  important: "IMPORTANT",
  importante: "IMPORTANT",
  spam: "SPAM",
  trash: "TRASH",
  lixeira: "TRASH",
  unread: "UNREAD",
};

/** Label id by name (case-insensitive); creates a user label if asked. */
export async function resolveLabel(
  token: string,
  name: string,
  create: boolean
): Promise<GmailLabel> {
  const wanted = name.trim();
  const alias = SYSTEM_ALIASES[wanted.toLowerCase()];
  const labels = await listLabels(token);
  const found = labels.find(
    (l) =>
      l.id === (alias ?? wanted) ||
      l.name.toLowerCase() === wanted.toLowerCase()
  );
  if (found) {
    return found;
  }
  if (!create) {
    throw new GoogleApiError(404, `Marcador não encontrado: ${wanted}`);
  }
  return createLabel(token, wanted);
}

export function createLabel(token: string, name: string) {
  return gmailFetch<GmailLabel>(token, "/labels", {
    method: "POST",
    body: JSON.stringify({
      name: name.trim(),
      labelListVisibility: "labelShow",
      messageListVisibility: "show",
    }),
  });
}

export async function renameLabel(token: string, from: string, to: string) {
  const label = await resolveLabel(token, from, false);
  if (label.type === "system") {
    throw new GoogleApiError(
      400,
      "Marcadores do sistema não podem ser renomeados"
    );
  }
  return gmailFetch<GmailLabel>(
    token,
    `/labels/${encodeURIComponent(label.id)}`,
    { method: "PATCH", body: JSON.stringify({ name: to.trim() }) }
  );
}

/** Removes the label only: the e-mails stay where they are. */
export async function deleteLabel(token: string, name: string) {
  const label = await resolveLabel(token, name, false);
  if (label.type === "system") {
    throw new GoogleApiError(
      400,
      "Marcadores do sistema não podem ser apagados"
    );
  }
  const res = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/labels/${encodeURIComponent(label.id)}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) {
    throw new GoogleApiError(
      res.status,
      `Gmail recusou apagar o marcador (${res.status})`
    );
  }
  return label;
}

/** Message ids of a Gmail search (all pages, up to MAX_MESSAGES). */
export async function idsForQuery(
  token: string,
  q: string,
  includeSpamTrash = false
) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ q, maxResults: "500" });
    if (pageToken) {
      params.set("pageToken", pageToken);
    }
    if (includeSpamTrash) {
      params.set("includeSpamTrash", "true");
    }
    const page = await gmailFetch<{
      messages?: { id: string }[];
      nextPageToken?: string;
    }>(token, `/messages?${params}`);
    for (const m of page.messages ?? []) {
      ids.push(m.id);
    }
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < MAX_MESSAGES);
  return { ids: ids.slice(0, MAX_MESSAGES), more: Boolean(pageToken) };
}

/** Every message id of the given threads. */
export async function idsForThreads(token: string, threadIds: string[]) {
  const lists = await Promise.all(
    threadIds
      .slice(0, MAX_THREADS)
      .map((id) =>
        gmailFetch<{ messages?: { id: string }[] }>(
          token,
          `/threads/${encodeURIComponent(id)}?format=minimal`
        )
      )
  );
  return lists.flatMap((t) => (t.messages ?? []).map((m) => m.id));
}

async function batchModify(
  token: string,
  ids: string[],
  change: { addLabelIds?: string[]; removeLabelIds?: string[] }
) {
  for (let i = 0; i < ids.length; i += BATCH) {
    await gmailFetch(token, "/messages/batchModify", {
      method: "POST",
      body: JSON.stringify({ ids: ids.slice(i, i + BATCH), ...change }),
    }).catch((e: unknown) => {
      // batchModify answers with an empty body
      if (e instanceof SyntaxError) {
        return;
      }
      throw e;
    });
  }
}

/** Label changes of each action (move/label/unlabel need labelId). */
export function changeFor(
  action: OrganizeAction,
  labelId?: string
): { addLabelIds?: string[]; removeLabelIds?: string[] } {
  switch (action) {
    case "trash":
      return { addLabelIds: ["TRASH"] };
    case "untrash":
      return { removeLabelIds: ["TRASH"], addLabelIds: ["INBOX"] };
    case "archive":
      return { removeLabelIds: ["INBOX"] };
    case "move_to_inbox":
      return { addLabelIds: ["INBOX"], removeLabelIds: ["SPAM", "TRASH"] };
    case "move":
      return { addLabelIds: [labelId ?? ""], removeLabelIds: ["INBOX"] };
    case "label":
      return { addLabelIds: [labelId ?? ""] };
    case "unlabel":
      return { removeLabelIds: [labelId ?? ""] };
    case "mark_read":
      return { removeLabelIds: ["UNREAD"] };
    case "mark_unread":
      return { addLabelIds: ["UNREAD"] };
    case "star":
      return { addLabelIds: ["STARRED"] };
    case "unstar":
      return { removeLabelIds: ["STARRED"] };
    case "spam":
      return { addLabelIds: ["SPAM"], removeLabelIds: ["INBOX"] };
    case "not_spam":
      return { removeLabelIds: ["SPAM"], addLabelIds: ["INBOX"] };
    default:
      return {};
  }
}

export async function applyAction(
  token: string,
  ids: string[],
  action: OrganizeAction,
  labelId?: string
) {
  if (ids.length === 0) {
    return;
  }
  if (action === "delete_forever") {
    for (let i = 0; i < ids.length; i += BATCH) {
      await gmailFetch(token, "/messages/batchDelete", {
        method: "POST",
        body: JSON.stringify({ ids: ids.slice(i, i + BATCH) }),
      }).catch((e: unknown) => {
        // batchDelete answers with an empty body
        if (!(e instanceof SyntaxError)) {
          throw e;
        }
      });
    }
    return;
  }
  const change = changeFor(action, labelId);
  if (action === "trash" || action === "untrash") {
    try {
      await batchModify(token, ids, change);
      return;
    } catch {
      // Fall back to the dedicated endpoint, one message at a time
    }
    for (const id of ids.slice(0, 40)) {
      await gmailFetch(token, `/messages/${encodeURIComponent(id)}/${action}`, {
        method: "POST",
      });
    }
    return;
  }
  await batchModify(token, ids, change);
}
