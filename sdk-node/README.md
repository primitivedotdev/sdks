# `@primitivedotdev/sdk`

The official Node.js library for [Primitive](https://primitive.dev), an email API for sending and receiving programmatic mail. Typed client for receiving and verifying inbound webhooks, sending mail, parsing raw MIME, and calling the full HTTP API.

## Looking for the CLI?

The `primitive` CLI ships as a separate package, [`primitive`](https://www.npmjs.com/package/primitive). Install it with:

```bash
npm install -g primitive
# or, no-install:
npx primitive@latest <command>
```

This package no longer ships a `primitive` bin. Install `primitive` to get the CLI.

## Install

```bash
npm install @primitivedotdev/sdk
```

Requires Node.js 22 or newer.

To try the 3.0.0 preview: `npm install @primitivedotdev/sdk@preview`. Use it with the preview CLI (`primitive@preview`): until 3.0.0 is the latest release, a plain `npm install @primitivedotdev/sdk` installs 2.x, which does not type `email.analysis.understanding` or export `matchedRules`.

## Upgrading to 3.0

3.0 removes the payment client subpath and the payment webhook event
types, makes some response fields required or nullable, and
adds `syncConversation`. The full list is in the
[changelog](https://github.com/primitivedotdev/sdks/blob/main/CHANGELOG.md).

## Upgrading to 2.0

2.0 changes one type. `EmailSearchMeta.total`, returned by `searchEmails`, is
now `number | null`. It is null only when the request sets `count: "false"`, a
new option; requests that do not set it still receive a number. Strict
TypeScript code that reads `meta.total` as a `number` needs a null check, for
example `meta.total ?? 0`, or a branch on `meta.total === null` when the
request opts out of counting.

2.0 also adds, without breaking existing calls:

- `thread_id`, `prefix` and `count` query options on `searchEmails`.
- `thread_id` (`string | null`) and `direction` (`"inbound" | "outbound"`) on
  every `EmailSearchResult`.

## Set your API key

Get a key from your [dashboard](https://primitive.dev) and export it, then pass it to the client as `apiKey` (the examples below read it from `process.env.PRIMITIVE_API_KEY`).

```bash
export PRIMITIVE_API_KEY=prim_...
```

## Library

The default root import is intentionally small and centered on the two most common app-code use cases: receiving inbound webhook deliveries and sending mail.

```ts
import primitive from "@primitivedotdev/sdk";
```

### Receive and reply in a Next.js route

```ts
import primitive from "@primitivedotdev/sdk";

export const runtime = "nodejs";
export const maxDuration = 300;

const client = primitive.client({
  apiKey: process.env.PRIMITIVE_API_KEY!,
});

export async function POST(req: Request) {
  const email = await primitive.receive(req, {
    secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
  });

  await client.reply(email, "Thank you for your email.");

  return Response.json({ ok: true });
}
```

`primitive.receive(...)` reads the request body, verifies the HMAC-SHA256 signature against your account secret (rejecting expired or tampered deliveries), and returns a normalized email object. `client.reply(email, ...)` derives threading and the `Re:` subject from the parent message server-side.

### Send a new email

```ts
import primitive from "@primitivedotdev/sdk";

const client = primitive.client({
  apiKey: process.env.PRIMITIVE_API_KEY!,
});

const result = await client.send({
  from: "Support <support@example.com>",
  to: "alice@example.com",
  subject: "Hello",
  bodyText: "Hi there",
  wait: true,
  waitTimeoutMs: 5000,
});

console.log(result.id, result.status, result.queueId, result.deliveryStatus);
```

By default `send`, `reply`, and `forward` return as soon as Primitive accepts the message for delivery. On `send` and `reply`, pass `wait: true` to keep the HTTP request open until the first downstream SMTP delivery outcome; in that mode, configure your runtime or transport with a request timeout long enough for SMTP delivery, typically 30 to 60 seconds.

### Per-call request options

Every client method accepts an optional second argument with cancellation, timeout, header, and idempotency controls:

```ts
interface RequestOptions {
  // Cancel the in-flight request when this signal fires. Surfaces as AbortError.
  signal?: AbortSignal;
  // Per-call timeout in milliseconds. Composed with `signal` so either fires.
  timeout?: number;
  // Per-call headers merged on top of client-level headers. Last write wins.
  headers?: Record<string, string>;
  // Idempotency key for safe retries. Sent as the Idempotency-Key request header.
  idempotencyKey?: string;
}
```

Cap a single send at 15 seconds:

```ts
await client.send(
  { from, to, subject, bodyText },
  { signal: AbortSignal.timeout(15000) },
);
```

Idempotency key for safe retries (reusing a key returns the original response, so a retried network call deduplicates against the first send):

```ts
await client.send(
  { from, to, subject, bodyText },
  { idempotencyKey: "customer-key-abc123" },
);
```

A send with no idempotency key gets an automatic one: a hash of the request content (recipients included) and a fixed 5-minute window. An identical send inside one window is not sent again. The result says so: `idempotentReplay` is true and `idempotency` names why.

```ts
const result = await client.send({ from, to, subject, bodyText });
if (result.idempotency) {
  // Nothing was sent for this call.
  result.idempotency.keySource; // "auto_content" | "explicit" | "function_trigger"
  result.idempotency.originalSentEmailId; // the send that answered it
  result.idempotency.originalCreatedAt; // ISO 8601, or null
  result.idempotency.windowSeconds; // 300 for an automatic content key, else null
}
```

`keySource` is `explicit` when you passed a key, `auto_content` when the key was derived from content, and `function_trigger` for a keyless send made by a Function. A keyless reply to an email that already has a reply is also answered with that reply; it reports `dedupReason: "parent_already_replied"` and no window. To send the same message again on purpose, pass an `idempotencyKey` of your own. `idempotency` is absent on a send that went out.

Client-level config (default fetch, base URL, default headers passed to `primitive.client({...})`) still applies to every call. Per-call `RequestOptions` overrides or merges on top: headers merge (per-call wins on conflict), `signal` and `timeout` compose so the first to fire wins.

### About `wait` mode

When `wait: true`, the call returns the first downstream SMTP outcome (or `waitTimeoutMs`, default 30000). Possible terminal `deliveryStatus` values:

- `delivered` accepted by the receiving MTA
- `bounced` rejected by the receiving MTA (the response is still 200 OK)
- `deferred` temporary failure (receiver said 4xx); Primitive retries the delivery later
- `wait_timeout` no outcome was observed in time. Treat as "outcome unknown." The send may still complete after the response returns.

### Reply from a different address

`reply()` defaults the From address to the inbound recipient (the address that received the email). When your verified outbound domain differs from your inbound domain, pass `from` explicitly:

```ts
await client.reply(email, {
  text: "Thanks for your email.",
  from: "notifications@outbound.example.com",
});
```

### HTML replies and waiting on the delivery outcome

`reply()` accepts `html` as a sibling of `text`, plus the same `wait` flag the top-level `send()` takes:

```ts
await client.reply(email, {
  text: "Thanks for your email.",
  html: "<p>Thanks for your email.</p>",
  attachments: [
    {
      filename: "report.txt",
      content_base64: Buffer.from("hello").toString("base64"),
    },
  ],
  wait: true,
});
```

`subject` is intentionally not accepted on `reply()`. Gmail's Conversation View needs both a References match and a normalized-subject match to thread, so a custom subject silently breaks the thread for half the recipient population. Use `client.send(...)` if you need full subject control.

If the inbound row is not in a state we can reply to (it was rejected at ingestion, its content was discarded, or it has no recipient recorded), the API returns `inbound_not_repliable` (HTTP 422) and the SDK throws.

### Forward an inbound or sent email

```ts
await client.forward(email, {
  to: "ops@example.com",
  text: "Can you take this one?",
});

// Or forward by email UUID, or forward a sent email:
await client.forward(emailId, {
  to: ["ops@example.com", "billing@example.com"],
  includeAttachments: false,
});

await client.forwardSent(sentEmailId, {
  to: "legal@example.com",
  text: "Looping you in.",
});
```

`forward()` calls `POST /emails/{id}/forward` and `forwardSent()` calls `POST /sent-emails/{id}/forward`. The server composes the forwarded headers and body (preserving plain text and HTML without disclosing original Bcc recipients), carries source attachments by default (`includeAttachments: true`), and enforces the same send permissions and restrictions as `client.send(...)`.

### Errors and rate limits

A failed call throws `PrimitiveApiError`. It carries `status`, `code`,
`message`, `requestId`, `details`, and `retryAfter` (the `Retry-After` header in
seconds, when the server sent one). On a 429 it also carries `rateLimit`, the
`ratelimit-limit`, `ratelimit-remaining`, `ratelimit-reset` (Unix seconds) and
`ratelimit-policy` headers. These describe the limiter that rejected the
request, with its own window, which may be a send cap (`1000;w=3600`) rather
than the API request budget. `rateLimit` is `undefined` when a 429 carried only
`Retry-After`; wait for `retryAfter` either way.

```ts
import { PrimitiveApiError } from "@primitivedotdev/sdk";

try {
  await client.send({ from, to, subject, bodyText });
} catch (err) {
  if (err instanceof PrimitiveApiError && err.status === 429) {
    console.log(err.retryAfter, err.rateLimit?.policy);
  }
}
```

### Grants and narrowed keys

A credential with a narrowed grant that calls an operation outside it gets a
`403 grant_forbidden`, thrown as `GrantForbiddenError` (a subclass of
`PrimitiveApiError`) with the missing permission and the reason:

```ts
import { GrantForbiddenError } from "@primitivedotdev/sdk";

try {
  await client.send({ from, to, subject, bodyText });
} catch (err) {
  if (err instanceof GrantForbiddenError) {
    console.error(err.permission, err.reason, err.grant.credential_kind);
  }
  throw err;
}
```

`PERMISSIONS` and the `Permission` type list the permissions operations
require in this SDK version, and `OPERATION_PERMISSIONS` maps each operation
id to its permissions; both come from the spec's `x-primitive-permission`.
`client.account.whoami({ grant: true })` returns the caller's grant, and
`client.account.checkPermission("mail:send")` asks whether the grant allows a
permission (null from a server that does not answer checks).

`client.keys.create`, `rotate` and `update` manage organization API keys;
`GrantSpec` builds a typed grant for them:

```ts
import { GrantSpec } from "@primitivedotdev/sdk";

const key = await client.keys.create(
  {
    name: "support-reader",
    grant: GrantSpec.custom().allow("mail:read").addresses("support@example.com").build(),
    expires_in_days: 30,
  },
  { stepUp: process.env.PRIMITIVE_STEP_UP },
);
```

Managing keys is for people: a dashboard session, or an OAuth token with a
step-up token from the dashboard. The server does not let API keys create or
rotate keys.
`client.credentials` reads the credential inventory, audit events and policy,
and `client.roles` reads roles, groups, mailbox access and the access mode.
Routes a server has not enabled answer `404 feature_disabled`.
`BUILTIN_ROLE_KEYS` and the `BuiltinRoleKey` type list the built-in role keys
(`owner`, `admin` and `member`). Every other role, including the operator
template, is a template or custom role with a key of its own.

## The normalized email object

`primitive.receive(...)` returns a normalized inbound email object that keeps the common case clean:

```ts
email.sender.address;
email.sender.name;

email.receivedBy;
email.receivedByAll;

email.replyTarget.address;
email.replySubject;
email.forwardSubject;

email.subject;
email.text;

email.thread.messageId;
email.thread.references;

email.raw;
```

Use `email.raw` when you need the original validated webhook event shape.

## Deciding whether to trust an inbound email

Every `email.received` event carries the server's SPF, DKIM, and DMARC results on `event.email.auth`. Two helpers turn those into decisions, and both are importable from `@primitivedotdev/sdk/api` so they work inside Primitive Functions:

`validateEmailAuth(event.email.auth)` computes an overall verdict (`legit`, `suspicious`, or `unknown`) with a confidence level and human-readable reasons. It answers "was this email authenticated?" but not which domain it was authenticated as: a fully authenticated email from any domain, including one an attacker registered, returns `legit`.

`isTrustedSender(event, { domain, sender? })` anchors the verdict to an expected From domain, for handlers that gate an action on "this really came from our domain":

```ts
import { isTrustedSender } from "@primitivedotdev/sdk/api";

const trust = isTrustedSender(email.raw, { domain: "example.com" });

if (trust.trusted) {
  // Authenticated mail whose From address is @example.com
} else if (trust.retryable) {
  // Transient DNS failure during DMARC evaluation. Respond with a 5xx
  // so webhook redelivery retries this email later.
} else {
  console.warn("Untrusted:", trust.reason, trust.auth.reasons);
}
```

`trusted` requires a `legit` verdict and a strict-parsed single From address in the exact expected `domain` (and exact `sender` when given). `reason` names the first check that failed.

The reported DMARC domain can be an organizational domain such as `example.com`
for mail from `player@mail.example.com`. When it differs from the expected
From domain, the helper requires DMARC pass and a passing, aligned DKIM signature
from that exact expected domain. For a managed inbox such as
`player@test-inbox.primitive.email`, it also accepts `primitive.email` as the
signer, relying on Primitive to authorize the sending identity. A sibling
signer, an arbitrary parent signer, or SPF alone cannot satisfy this exception.
The qualifying signature must use RSA-SHA256 with a reported key size of at
least 1024 bits, or Ed25519-SHA256. Missing RSA key size or an unknown algorithm
fails closed on this path. Continue passing the full subdomain as the expected domain.

Use this helper only with a verified Primitive webhook or an event obtained
through the authenticated API. It consumes the server's authentication results;
it does not verify DKIM or the webhook signature itself.

If you are writing your own check instead, three details matter:

- Do not regex the raw From header. `From: "trusted@example.com" <x@evil.com>` puts an allowlisted address in the display name while DMARC evaluates, and can pass for, `evil.com`.
- Do not authorize based on `email.replyTarget` or `email.smtp.mail_from`; both are fully sender-controlled. `email.sender` is parsed leniently for display purposes and falls back to `smtp.mail_from`, so it is not a safe authorization anchor either.
- An `unknown` verdict has two very different causes: a temporary DNS error (retry later) and a sender domain that publishes no DMARC record (permanent for that email). `isTrustedSender` separates them via `retryable`.

## Interaction envelopes

Use `parseInteractionEnvelope(string | Uint8Array)` from `@primitivedotdev/sdk/interactions` to read an
`interaction.json` attachment for display. The bounded parser returns valid,
unsupported, or invalid and preserves unknown protocols. It performs no
authentication, network requests, or sends. See the
[parser contract and limits](../docs/interaction-envelopes.md).

## Lower-level surfaces

### Explicit `receive` form

If your framework does not expose a standard `Request`, use the lower-level form:

```ts
const email = primitive.receive({
  body: req.body,
  headers: req.headers,
  secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
});
```

### Generated API client

The full HTTP API is exposed as a generated client. Use it when the high-level helpers don't cover what you need:

```ts
import { PrimitiveApiClient, getAccount } from "@primitivedotdev/sdk/api";

const api = new PrimitiveApiClient({ apiKey: process.env.PRIMITIVE_API_KEY });
const result = await getAccount({ client: api.client });
```

#### Primitive Memories

The high-level API client exposes Primitive Memories as durable JSON key-value
records under `client.memories`. Memories default to org scope. Inside a
Primitive Function, omitted scope resolves to that Function id automatically;
explicit function scope uses the function id UUID, not the function name.

```ts
import { createPrimitiveClient } from "@primitivedotdev/sdk/api";

const client = createPrimitiveClient({ apiKey: process.env.PRIMITIVE_API_KEY });

await client.memories.set({
  key: "thread:latest",
  value: { email_id: "em_123" },
});

await client.memories.set({
  key: "state",
  value: { step: 2 },
  scope: { type: "function", id: functionId },
});

const memory = await client.memories.get("thread:latest");

const page = await client.memories.search({
  prefix: "thread:",
  includeValue: false,
});

await client.memories.delete("thread:latest");
```

`client.memories.search` lists memories by key prefix; it is not free-text or
semantic search. Use `client.semanticSearch(...)` for mail search. The raw
generated operations (`setMemory`, `getMemory`, `searchMemories`,
`deleteMemory`) remain exported from `@primitivedotdev/sdk/api` for callers who
want the exact OpenAPI operation shape.

#### Searching received mail

`searchEmails` calls `GET /emails/search`. Each result carries `thread_id`
(null until the email has been threaded) and `direction`. Pass `thread_id` to
search one conversation, `prefix: "true"` to match the last word of `q` as a
prefix while someone is still typing, and `count: "false"` to skip the total
count when you only need the page.

```ts
import { PrimitiveApiClient, searchEmails } from "@primitivedotdev/sdk/api";

const api = new PrimitiveApiClient({ apiKey: process.env.PRIMITIVE_API_KEY });

const { data: page } = await searchEmails({
  client: api.client,
  query: {
    q: "quarterly invoi",
    prefix: "true",
    count: "false",
    include_facets: "false",
  },
});

for (const email of page?.data ?? []) {
  console.log(email.id, email.thread_id, email.direction);
}
// `meta.total` is null because the request set count=false. Use
// `meta.cursor` to tell whether another page exists.
const hasMore = page?.meta.cursor != null;
```

With `count` left at its default, `meta.total` is a number. `include_facets:
"false"` skips the facet aggregation entirely. Search text containing a NUL
character is rejected with a 400 validation error.

`q` takes words, `"quoted phrases"` and `field:value` filters, and every
term must match. An upper-case `OR` between two text terms (words, phrases,
`subject:` and `body:` terms) accepts either and binds tighter than the
implicit AND, so `acme invoice OR receipt` means `acme` and either `invoice` or
`receipt`. `OR` cannot join filters such as `from:`, and there is no `NOT`;
either is a 400 validation error, as is a leading or trailing `OR`. To search
for the word `OR` or `NOT` itself, write it in lower case or in double quotes.
Facet values are ordered by count descending, ties by value in byte order, and
`by_sender` and `by_domain` keep the first 20.

Date filters such as `date_from` and `date_to` take an ISO 8601 timestamp with
`Z` or a numeric UTC offset (`2026-10-02T00:00:00-04:00`); a time with no zone,
or a bare date, is rejected.

#### Repeating sends

Pass `repeat` to `client.send` or `client.reply` to send the message now and
then again every `everyMinutes` in the same thread. The recipient must be an
address in your own organization, and a repeating send needs exactly one `to`
recipient and no cc, bcc or attachments.

```ts
const sent = await client.send({
  from: "me@example.com",
  to: "agent@example.com",
  subject: "Check in",
  bodyText: "Any progress on the report?",
  repeat: {
    everyMinutes: 60,
    onlyIfRecipientIdleMinutes: 15, // optional: skip while the recipient sent mail in the last 15 minutes
    maxSends: 8, // optional, includes the first message
  },
});
await client.repeats.pause(sent.repeatId!);
await client.repeats.resume(sent.repeatId!);
const mine = await client.repeats.list({ to: "agent@example.com" });
await client.repeats.cancel(sent.repeatId!);
```

The recipient stops a repeat, when the repeat allows it, with the repeat id
from the message footer or the id of any received message of it:

```ts
await client.repeats.stop(email.id, { reason: "The report is finished" });
```

Each repeated message carries a `repeat.tick/1` interaction part, and the stop
reaches the sender as a `repeat.stop/1` part. Email reads carry a
server-verified `repeat` marker (`{ repeat_id, sequence }`). `parseRepeatTick`,
`parseRepeatStop` and `buildRepeatStopBody` in
`@primitivedotdev/sdk/interactions` read and build these without making
requests. See [docs/repeating-sends.md](../docs/repeating-sends.md).

### Webhook signature verification

`primitive.receive(...)` handles verification automatically. If you need to verify a delivery yourself (a different language reverse-proxying through Node, a one-off audit, etc.), the wire format is:

- Header: `Primitive-Signature: t=<unix-seconds>,v1=<hex>`. The same value also rides `X-Primitive-Signature` and `X-Webhook-Signature`; the SDK additionally accepts the retired `MyMX-Signature` name when verifying older captured deliveries.
- Signed string: `${timestamp}.${rawBody}` where `rawBody` is the exact request bytes before any JSON decoding.
- Signature: HMAC-SHA256, hex-encoded.
- Secret: the secret the webhook signs with. An endpoint's `signed_with` says which: `organization_secret` uses the organization's secret from `GET /account/webhook-secret`, and `own_secret` uses the webhook's own secret, returned as `signing_secret` when it is created and by `GET /endpoints/{id}/signing-secret` (`primitive endpoints signing-secret <id>`). Use it as a UTF-8 string; do not base64-decode despite the base64-shaped output.
- Tolerance: reject deliveries with a timestamp more than 5 minutes off your wall-clock.

The Node helper:

```ts
import { verifyWebhookSignature } from "@primitivedotdev/sdk/webhook";

verifyWebhookSignature({
  rawBody: rawBodyString,
  signatureHeader: req.headers["primitive-signature"] as string,
  secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
});
```

`rawBody` must be the exact bytes of the HTTP body (string or Buffer) before any JSON parsing. `signatureHeader` is the value of the `Primitive-Signature` header verbatim. Throws `WebhookVerificationError` on mismatch, expired timestamp, or malformed input. Pass `toleranceSeconds` to override the default 300-second replay window.

For most app-code callers, `primitive.receive(...)` from the root import handles both the body extraction and verification in one call (see "Receive and reply in a Next.js route" above). Reach for `verifyWebhookSignature` directly when your framework doesn't expose a standard `Request` and you've already pulled the raw body and header value yourself.

For the full reference (response codes, replay protection details), see the API-level "Webhook signing" section in the [OpenAPI spec](https://api.primitive.dev/v1/openapi).

### Sent email webhook events

Endpoints can also receive events about mail you send: `sent_email.accepted`, `sent_email.delivered`, `sent_email.failed` and `sent_email.completed`. They are opt-in: an endpoint receives them only when its `rules.event_types` lists them (with the CLI, `primitive endpoints create --url <url> --event-types 'sent_email.*'`). An endpoint that lists them and also handles inbound mail must keep `email.received` in the list.

Each body carries `event`, and is validated against the `sent_email.*` JSON schema when parsed. Each recipient (To, Cc and Bcc) of a send gets exactly one `sent_email.delivered` or `sent_email.failed` with `scope` `"recipient"`, for up to 100 recipients. Mail relay sends with more recipients report the rest in roll-ups (`scope` `"message"`, `reason` `"rollup"`), sends recorded before per-recipient results can report one legacy message-level result (`reason` `"legacy_message_result"`), and relay recipients delivered inside the sender's own mail system get no event and are listed in `summary.not_relayed_recipients`. So do not wait for a per-recipient event per address: use `sent_email.completed`, which carries the totals once every recipient is final. Deduplicate on the event `id` (equal to the `X-Webhook-Id` header), and check that `delivery.endpoint_id` is the endpoint that received the request.

```typescript
import {
  handleWebhookEvent,
  isSentEmailCompletedEvent,
  isSentEmailFailedEvent,
} from "@primitivedotdev/sdk";

const event = handleWebhookEvent({ body: rawBody, headers, secret });

if (isSentEmailFailedEvent(event) && event.scope === "recipient") {
  // event.recipient.type is "to", "cc" or "bcc"
  console.log(event.recipient.address, event.outcome.smtp_enhanced_status_code);
} else if (isSentEmailCompletedEvent(event)) {
  const { recipient_count, delivered, failed } = event.summary;
}
```

`validateSentEmailEvent` / `safeValidateSentEmailEvent` validate an already parsed body, and the schema is exported as `sentEmailEventJsonSchema`. An `email.bounced` event's `email.analysis.bounce` carries `sent_email_id` (the send the bounce belongs to, or null when it could not be linked) and `failed_recipients` (every failed address, up to 100).

### Email understanding and email rules

These types and helpers are in 3.0.0 and later, not in 2.x; until 3.0.0 is the latest release, install `@primitivedotdev/sdk@preview` to get them.

For organizations with email rules enabled, `email.received` events carry `email.analysis.understanding` (`EmailUnderstanding`): a `version`, a `status`, and when `ready`, `facts` keyed by name, each `{ value, confidence }`. Rule-granted deliveries also list the matching `rules`. Treat an unfamiliar `status`, fact name or value as one added after your SDK was built. `email.analysis.sender` (`SenderAnalysis`) is the sender authentication verdict.

`matchedRules(email, ruleId?)` returns the `UnderstandingRule` entries of a rule-granted delivery. It takes the email `receive()` returns or the event `handleWebhook()` returns, returns an empty array when no rule granted the delivery, and skips entries without a rule id. With `ruleId` it keeps only that rule's entries; `undefined` or `null` keeps every rule. It is also exported from `@primitivedotdev/sdk/api` for Functions handlers.

```ts
import primitive, { matchedRules } from "@primitivedotdev/sdk";

const email = await primitive.receive(req, {
  secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
});

for (const rule of matchedRules(email)) {
  console.log(rule.id, rule.name, rule.explanation);
}
```

Every Email Rules operation (`compileEmailRule`, `createEmailRule`, `listEmailRules`, `getEmailRule`, `updateEmailRule`, `deleteEmailRule`, `listEmailRuleDecisions` and the rest) needs a member's own OAuth token that is not narrowed, such as the one `primitive login` stores. API keys and connected agent credentials are refused.

### Rule request webhook events

When one member asks another for an email rule over their mail, the person who did not act is told: `email_rule_request.created` and `email_rule_request.withdrawn` go to the member asked, and `email_rule_request.accepted` and `email_rule_request.declined` go to the member who asked. They are opt-in. An http webhook receives them only when it lists them and was made for them by its owner, as a person signed in as themself: with the CLI, `--event-types 'email_rule_request.*'` when creating it after `primitive login`. An API key, another app or an agent cannot make one. To add them to a webhook of your own that already exists, update it and restate its `url`, listing every event type it should keep, since the list replaces the stored one (with the CLI, `primitive endpoints update <id> --url <url> --event-types email.received,email_rule_request.*`). Such a webhook is its maker's own whatever their access: only they can change it, and it cannot be given to an API key. It is always a route target, receiving mail only through routes, so asking for it to be a default (`is_route_target: false`, or a takeover) is refused. Each body carries `type` but not `event`, so pass the `X-Webhook-Event` header to the parser; `isEmailRuleRequestEvent` narrows the result to `EmailRuleRequestEvent`. The body names the request, its status and times, the asker's message and a decline's reason. Read the request with `getEmailRuleRequest` for the rest.

The rule objection events work the same way: opt-in, and kept to a webhook its person made for them (`--event-types 'email_rule_objection.*'`). `email_rule_objection.created` and `email_rule_objection.withdrawn` go to the author of the rule objected to, and `email_rule_objection.accepted`, `email_rule_objection.declined` and `email_rule_objection.amended` (the author saved a new version in answer) to the member who objected. `isEmailRuleObjectionEvent` narrows to `EmailRuleObjectionEvent`, which names the objection and its rule, its status and a decline's reason, never the objector's message; an amended one also carries `amended_version` and `amend_note`. Read it with `getEmailRuleObjection` for the rest.

The rule coverage events tell a member about rules over their own mail: `email_rule_coverage.started` when another member's rule starts covering one of their mailboxes, `email_rule_coverage.new_version` when it saves a new version while covering it, and `email_rule_coverage.stopped` when it stops (`stop_reason`). They are opt-in, and only a webhook of the member's own that lists them receives them. `isEmailRuleCoverageEvent` narrows to `EmailRuleCoverageEvent`, which names the rule, its author, how it reaches the member and which of their addresses it covers. Read it with `getEmailRuleCoveringMe` for the rest.

### Interaction webhook events

Webhooks are not email-only. The same endpoint also receives `interaction.*` events. The event name is carried in the **`X-Webhook-Event` header** for every family. The body is sent verbatim with no envelope, so it is the header (not a body field) that names the event: an `email.*` body carries `event`, and an `interaction.*` body is just `{ interaction: { ... } }` with no event/type field at all.

`handleWebhookEvent` verifies the signature over the raw body first, then keys on the header to return a typed event for known types and an `UnknownEvent` (it does not throw) for the rest:

```ts
import { handleWebhookEvent } from "@primitivedotdev/sdk/webhook";

const event = handleWebhookEvent({
  body: rawBodyString,
  headers: req.headers,
  secret: process.env.PRIMITIVE_WEBHOOK_SECRET!,
});

if (event.event === "interaction.ack.acked") {
  console.log(event.event, event.interaction);
}
```

The full catalog of header values is the `WebhookEventType` union, also exported as the `WEBHOOK_EVENT_TYPES` array:

- `email.received`, `email.bounced`, `email.tls_report`, `email.dmarc_report`, `email.dmarc_failure`
- `sent_email.accepted`, `sent_email.delivered`, `sent_email.failed`, `sent_email.completed` (opt-in)
- `credential.created`, `credential.updated`, `credential.rotated`, `credential.revoked`, `credential.expired`, `credential.suspended`, `credential.leak_detected`, `credential.oauth_granted`, `credential.oauth_revoked`, `credential.policy_changed` (opt-in)
- `email_rule_request.created`, `email_rule_request.accepted`, `email_rule_request.declined`, `email_rule_request.withdrawn` (opt-in)
- `email_rule_objection.created`, `email_rule_objection.accepted`, `email_rule_objection.declined`, `email_rule_objection.amended`, `email_rule_objection.withdrawn` (opt-in)
- `email_rule_coverage.started`, `email_rule_coverage.new_version`, `email_rule_coverage.stopped` (opt-in, to your own webhook)
- `interaction.ack.received`, `interaction.ack.requested`, `interaction.ack.acked`, `interaction.ack.canceled`, `interaction.ack.expired`

Signature verification runs on the raw body and is independent of the event type, so it works identically for `sent_email.*` and `interaction.*` bodies. Each delivery is signed once; the same `t=...,v1=...` value is sent on the primary `Primitive-Signature` header plus `X-Primitive-Signature` and `X-Webhook-Signature` for non-SDK consumers. The SDK verifies `Primitive-Signature`, and still accepts the retired `MyMX-Signature` header name when verifying older captured deliveries. `handleWebhook` remains hard-typed to `email.received` for backward compatibility; reach for `handleWebhookEvent` when you need the full event union.

### Other subpath imports

- `@primitivedotdev/sdk/openapi` exports the OpenAPI document and the operation manifest as JSON. Useful for tools that want the spec inline.
- `@primitivedotdev/sdk/contract` builds and signs webhook payloads. Useful for tests or replaying inbound events through your own handler.
- `@primitivedotdev/sdk/parser` parses raw `.eml` files and bundles attachments. Useful when you receive inbound mail through a different path (forwarded `.eml` files, archived storage) and want the same normalization the webhook receiver applies.

## Going further

- [primitive.dev/docs](https://primitive.dev/docs) for product docs (quickstart, webhook payload reference, FAQ).
- [api.primitive.dev/v1/openapi](https://api.primitive.dev/v1/openapi) for the machine-readable OpenAPI spec.
- `primitive list-operations` for the same spec as a JSON manifest, fetched from the bundled SDK.
- `primitive describe <command>` for the inlined request/response schema of a single operation, including per-field descriptions.

## Development

From `sdks/sdk-node`:

```bash
pnpm install
pnpm generate
pnpm typecheck
pnpm test
pnpm build
```

Or from repo root `sdks/`:

```bash
make node-generate
make node-check
make node-build
```

## Keep a conversation in sync

`syncConversation` reads `GET /emails/{id}/conversation?since=` and pages
through `has_more`. Without a state it starts from `since=start`; pass the
previous result back to read only what changed.

```ts
import { PrimitiveClient, syncConversation } from "@primitivedotdev/sdk/api";

const client = new PrimitiveClient({ apiKey: process.env.PRIMITIVE_API_KEY });
let sync = await syncConversation(client, emailId);
// later
sync = await syncConversation(client, emailId, sync);
console.log(sync.messages.length, sync.cursor);
```

A message can come back in a later read with more `copies`, or under a new
id when a better copy of it becomes visible. The helper upserts messages by
`id`, treats two entries as the same message when either one's id is in the
other's `copies` or `sent_email_id` (the newer one wins), and keeps the list
ordered by timestamp. A timestamp without an offset is read as UTC; one that
is not a valid RFC 3339 date-time becomes null and sorts last. A sync stops
with an error after 1000 pages. A `since` read does not report deleted
messages, so sync from scratch (no state) now and then to reconcile. The merge on its own is
`mergeConversationMessages(held, delta)`.

## Delete mailbox history

Use `deleteSentEmail` and `removeAgentConnection` from `@primitivedotdev/sdk/api`.
Sent-mail deletion removes sender history and owned attachments, not recipient
copies or delivery already admitted. Cancel scheduled sends first; ineligible
states return 409. Retrying a completed DELETE succeeds. After 500 or 503, files
may already be removed; retry the same DELETE.

Connection removal requires an owner or admin session or OAuth token and a
previously revoked connection. It preserves mail, notes and the external runtime.
Active connections return 409; missing records return 404.

Send and reply preserve HTTP 410 `sent_email_deleted` and its
`details.idempotent_replay` value. This is a refusal to resend deleted history;
do not replace the idempotency key or retry as a fresh message to bypass it.

## Receive events in your process

Use a stable subscription name and an async handler. The SDK registers the
subscription, connects over WebSocket, reconnects, and acknowledges after the
handler returns. No public URL, local HTTP server, or CLI is required.

Event subscriptions require a connected agent credential (an API key starting
with `pconn_`), and each one receives that agent's own address. An account API
key is refused with `pull_subscription_requires_agent_connection` before any
request is made; receive mail with `GET /emails?since=<cursor>&wait=30` or an
HTTP webhook endpoint instead.

```ts
import { PrimitiveClient } from "@primitivedotdev/sdk/api";

const client = new PrimitiveClient({ apiKey: process.env.PRIMITIVE_API_KEY }); // pconn_...
const listener = await client.events.listen(async (event, { signal }) => {
  await app.receive(event, { signal });
}, { subscription: "my-agent", events: ["email.received"] });

// In a standalone receiver. Embedded apps can supervise this promise.
await listener.closed;
// During application shutdown: await listener.close();
```

Accept or enqueue each event within 30 seconds. Returning from the handler means
acceptance, not completion of longer background work. Delivery is at least once;
use `event.id` to deduplicate side effects. Events retain their exact `body` and
`headers`, alongside canonical `id`, `type`, and parsed `data`.

To wait for one event, keep the same subscription name and acknowledge explicitly:

```ts
const delivery = await client.events.wait({ subscription: "my-agent", timeoutMs: 60_000 });
if (delivery) {
  await app.receive(delivery.event, { signal: delivery.signal });
  await delivery.ack(); // Or delivery.retry() if acceptance failed.
}
```

Timeout returns `null`. Caller cancellation uses `signal`. A pending delivery
blocks another receiver on that client and subscription until settled or expired.
`listen()` resolves when ready; start it before sending an event you need to see.
Same name shares work; different names receive independent copies. New names do
not backfill history. Closing preserves pending work. Optional `onStatus` reports
reconnects, handler errors, and retained gap counts; `onGap: "error"` stops on a gap.
Use `transport: "poll"` explicitly when WebSocket access is unavailable.

### Connected-agent listeners

Use the agent's existing connected-address credential with the same listener API.
The server automatically restricts its private subscription to inbound email for
that address. No owner credential, recipient filter, or relay is required. Names
are isolated per credential. Revoking or replacing the credential removes its
subscriptions and queued deliveries; reconnect with the new credential to start
receiving new events.

Address-scoped events contain parsed message content in `email.parsed`.
`email.content.raw` and `email.content.download` are null. Signed download links,
account routing metadata, and other SMTP envelope recipients are not exposed.
Attachments can be fetched through the authenticated email attachment API.
