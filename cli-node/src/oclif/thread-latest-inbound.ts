import { getThread } from "@primitivedotdev/api-core";
import { commandFromArgv } from "./send-outcome.js";

type ThreadClient = Parameters<typeof getThread>[0]["client"];

export type LatestInboundResolution = {
  emailId: string;
  /** `latest_inbound_id` when the API reports it, otherwise the message list. */
  resolvedBy: "latest_inbound_id" | "messages";
};

export class ThreadResolutionError extends Error {}

type ThreadMessageView = {
  direction?: unknown;
  fyi?: unknown;
  id?: unknown;
  message_id?: unknown;
  timestamp?: unknown;
  to?: unknown;
};

type ThreadView = {
  latest_inbound_id?: unknown;
  message_count?: unknown;
  messages?: unknown;
  subject?: unknown;
};

function threadMessages(thread: ThreadView): ThreadMessageView[] {
  return Array.isArray(thread.messages)
    ? (thread.messages as ThreadMessageView[])
    : [];
}

function messageTime(message: ThreadMessageView): number {
  const parsed =
    typeof message.timestamp === "string"
      ? Date.parse(message.timestamp)
      : Number.NaN;
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * `reply` only answers inbound email. A thread with none, such as one the
 * sender started and nobody has answered yet, is followed up with
 * `primitive send --in-reply-to`, so the error names that command, filled
 * in from the newest outbound message the thread lists when it has one.
 */
function noInboundError(
  threadId: string,
  thread: ThreadView,
): ThreadResolutionError {
  let latest: { message: ThreadMessageView; at: number } | null = null;
  for (const message of threadMessages(thread)) {
    if (
      message.direction !== "outbound" ||
      message.fyi === true ||
      typeof message.message_id !== "string" ||
      message.message_id.length === 0
    )
      continue;
    const at = messageTime(message);
    if (latest === null || at >= latest.at) latest = { message, at };
  }
  const prefix = `Thread ${threadId} has no inbound email to reply to. No reply was sent.`;
  if (latest === null)
    return new ThreadResolutionError(
      `${prefix} To follow up on a message you sent, use \`primitive send --to <address> --in-reply-to <message-id> --body <text>\` with that message's Message-ID.`,
    );
  const { message } = latest;
  const to =
    typeof message.to === "string" && message.to.length > 0
      ? message.to
      : "<address>";
  const subject =
    typeof thread.subject === "string" && thread.subject.length > 0
      ? ["--subject", `Re: ${thread.subject}`]
      : [];
  const command = commandFromArgv([
    "primitive",
    "send",
    "--to",
    to,
    ...subject,
    "--in-reply-to",
    message.message_id as string,
  ]);
  return new ThreadResolutionError(
    `${prefix} To follow up on your newest message in it, send a new email threaded on it: \`${command} --body <text>\``,
  );
}

/**
 * Find the newest inbound email in a thread. Uses the thread's
 * `latest_inbound_id` when the API returns it and otherwise picks the
 * newest inbound entry from the thread's message list, refusing when that
 * list is incomplete.
 */
export async function resolveLatestInboundInThread(params: {
  client: ThreadClient;
  threadId: string;
}): Promise<LatestInboundResolution> {
  let result: Awaited<ReturnType<typeof getThread>>;
  try {
    result = await getThread({
      client: params.client,
      path: { id: params.threadId },
      responseStyle: "fields",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ThreadResolutionError(
      `Could not read thread ${params.threadId}: ${detail}. No reply was sent.`,
    );
  }
  if (result.error !== undefined || !result.data?.data) {
    const status = result.response?.status;
    throw new ThreadResolutionError(
      `Could not read thread ${params.threadId}${status ? ` (HTTP ${status})` : ""}. No reply was sent.`,
    );
  }
  const thread = result.data.data as ThreadView;
  if (
    typeof thread.latest_inbound_id === "string" &&
    thread.latest_inbound_id.length > 0
  )
    return {
      emailId: thread.latest_inbound_id,
      resolvedBy: "latest_inbound_id",
    };
  if ("latest_inbound_id" in thread && thread.latest_inbound_id === null)
    throw noInboundError(params.threadId, thread);

  const messages = threadMessages(thread);
  // A capped message list cannot prove which inbound email is newest, or
  // that there is none, so refuse rather than answer an older message.
  if (
    typeof thread.message_count === "number" &&
    thread.message_count > messages.length
  )
    throw new ThreadResolutionError(
      `Thread ${params.threadId} has more messages than the API listed and no latest_inbound_id, so its newest inbound email cannot be identified. No reply was sent; reply with --id <email-id>.`,
    );
  let latest: { id: string; at: number } | null = null;
  for (const message of messages) {
    if (message.direction !== "inbound" || typeof message.id !== "string")
      continue;
    const at = messageTime(message);
    // The list is oldest first, so a later entry wins a timestamp tie.
    if (latest === null || at >= latest.at) latest = { id: message.id, at };
  }
  if (latest === null) throw noInboundError(params.threadId, thread);
  return { emailId: latest.id, resolvedBy: "messages" };
}
