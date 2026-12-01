import { createHash } from "node:crypto";
import { join } from "node:path";
import type { EmailDetail } from "@primitivedotdev/api-core";
import { otherParticipants } from "./email-participants.js";
import { isPlainChatReply, scopedChatSenderTrust } from "./scoped-chat.js";
import {
  mailAddress,
  mailId,
  mailObject,
  mailTime,
  privateMailDirectory,
  readMailJson,
  removeMailFile,
  withMailLock,
  writeMailJson,
} from "./shared-mail-files.js";

type Context = { configDir: string; scope: string; recipient: string };
export type ConversationFollow = {
  threadId: string;
  recipient: string;
  peer: string;
  sessionKey: string;
  since: string;
};

function directory(context: Context): string {
  const key = createHash("sha256")
    .update(JSON.stringify([context.scope, mailAddress(context.recipient)]))
    .digest("hex");
  return join(context.configDir, "conversation-follows", key);
}

function session(value: string): string {
  const separator = value.indexOf(":");
  const runtime = value.slice(0, separator);
  if (!["codex", "claude"].includes(runtime))
    throw new Error(
      "Conversation receiving requires an exact runtime session.",
    );
  return `${runtime}:${mailId(value.slice(separator + 1))}`;
}

/** Read one exact server thread, never scan mail or infer a thread from a subject. */
export function readConversationFollow(
  context: Context,
  threadId: string,
): ConversationFollow | null {
  const id = mailId(threadId),
    dir = directory(context);
  try {
    privateMailDirectory(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const value = readMailJson(join(dir, `${id}.json`));
  if (value === null) return null;
  const row = mailObject(value, [
    "threadId",
    "recipient",
    "peer",
    "sessionKey",
    "since",
  ]);
  const follow = {
    threadId: mailId(row.threadId),
    recipient: mailAddress(row.recipient),
    peer: mailAddress(row.peer),
    sessionKey: session(String(row.sessionKey)),
    since: mailTime(row.since),
  };
  if (
    follow.threadId !== id ||
    follow.recipient !== mailAddress(context.recipient)
  )
    throw new Error(
      "Saved conversation identity does not match this connection.",
    );
  return follow;
}

/** Local receiving interest has no active waiter and never holds unrelated peer mail. */
export async function followEmailConversation(
  context: Context & { sessionKey: string; peer: string; since?: string },
  detail: EmailDetail,
): Promise<ConversationFollow | null> {
  // Legacy email and structured contact/activity exchanges retain their existing
  // exact-parent behavior. A contact acceptance cannot create an ongoing follow.
  if (detail.thread_id == null || !isPlainChatReply(detail)) return null;
  const recipient = mailAddress(context.recipient),
    peer = mailAddress(context.peer);
  // A follow binds one thread to one peer. A group email (addressed to others
  // besides this agent and its sender) has several, and every copy of a
  // conversation shares one thread, so a group email never creates a follow:
  // binding the group to whichever peer was answered first would refuse the
  // next reply to anyone else. A follow created earlier, while the thread was
  // one-to-one, is left as it is and keeps routing the thread's mail to its
  // session; how group mail wakes agents is decided separately.
  if (otherParticipants(detail, recipient).length > 0) return null;
  if (
    !["accepted", "completed"].includes(detail.status) ||
    mailAddress(detail.recipient) !== recipient ||
    mailAddress(detail.to_email) !== recipient ||
    mailAddress(detail.from_email) !== peer ||
    !scopedChatSenderTrust(detail, peer).trusted
  )
    throw new Error(
      "Conversation receiving requires an authenticated email addressed to this connected agent.",
    );
  const follow: ConversationFollow = {
    threadId: mailId(detail.thread_id),
    recipient,
    peer,
    sessionKey: session(context.sessionKey),
    since: mailTime(context.since ?? new Date().toISOString()),
  };
  const dir = directory(context);
  privateMailDirectory(dir, true);
  return withMailLock(dir, () => {
    const existing = readConversationFollow(context, follow.threadId);
    if (existing) {
      if (existing.peer !== peer || existing.sessionKey !== follow.sessionKey)
        throw new Error(
          `Thread ${existing.threadId} is followed by session ${existing.sessionKey} with peer ${existing.peer}, so this session cannot take it over and no receiving ownership was changed. If that session has ended, release the thread with \`primitive threads unfollow --id ${existing.threadId}\` and retry.`,
        );
      return existing;
    }
    writeMailJson(join(dir, `${follow.threadId}.json`), follow);
    return follow;
  });
}

/** Release one thread's follow so another session or peer can follow it. */
export async function unfollowConversation(
  context: Context,
  threadId: string,
): Promise<ConversationFollow | null> {
  const id = mailId(threadId),
    dir = directory(context);
  const existing = readConversationFollow(context, id);
  if (!existing) return null;
  return withMailLock(dir, () => {
    const current = readConversationFollow(context, id);
    if (current) removeMailFile(join(dir, `${id}.json`));
    return current;
  });
}
