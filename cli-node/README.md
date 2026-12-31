# primitive

Official Primitive CLI. Deploy Primitive Functions, send and inspect mail, manage endpoints, all from the terminal.

```bash
brew install primitivedotdev/tap/primitive
primitive whoami
```

Or with npm:

```bash
npm install -g primitive
primitive whoami
# `prim` is installed as a short alias for the same CLI.
prim whoami
```

The same CLI is also published as [`primcli`](https://www.npmjs.com/package/primcli) and under the legacy scoped name [`@primitivedotdev/cli`](https://www.npmjs.com/package/@primitivedotdev/cli). Each installs an identical build with the same `primitive`/`prim` commands. Use whichever name you prefer; they track the same version.

Or with no install:

```bash
npx primitive@latest <command>
```

This package wraps the [@primitivedotdev/sdk](https://www.npmjs.com/package/@primitivedotdev/sdk) runtime client with one-shot commands. For in-handler use (calling Primitive from inside a Function), import `createPrimitiveClient` from `@primitivedotdev/sdk/api` directly; the CLI is for operator and deploy workflows.

## Quickstart

### Receive webhook events without a public endpoint

`primitive listen` needs a connected agent credential: connect one with
`primitive agent connect` and select its profile, or set `PRIMITIVE_API_KEY` to a
connected agent key (starting with `pconn_`). The subscription receives inbound
email for that agent's address. With an account API key or `primitive signin`,
the command stops before making a request; watch mail with
`primitive emails watch` or deliver it to an HTTP webhook endpoint instead.

Run `primitive listen` to print received events as JSONL.
`--json` is accepted explicitly; status remains JSON and stdout events remain JSONL. Status goes to
stderr. No public URL or separate destination setup is required.

For an agent, use a short hook that saves each event into its durable inbox:

```sh
primitive listen init --language python
cd primitive-listener
primitive listen --subscription my-agent --exec 'python3 accept_event.py'
```

The starter works locally and refuses to overwrite an existing directory. Its
SQLite inbox is application-owned example code. Replace `accept_event` with your
agent's existing durable input function. Exit 0 means the input was saved; run
model work separately so the listener can keep receiving while the agent thinks.
The hook has a 30-second deadline. Do not spawn a background agent from the hook.
`--exec` requires macOS or Linux for process-group cleanup. On Windows, use
`--forward-to` with your agent's local HTTP acceptance handler.

The CLI passes the unchanged event body on stdin, plus `PRIMITIVE_EVENT_ID`,
`PRIMITIVE_DELIVERY_ID`, and `PRIMITIVE_EVENT_TYPE` in the hook environment.
Deduplicate by `PRIMITIVE_EVENT_ID`, which stays the same on redelivery. Delivery
IDs identify individual attempts. Related events need not contain an email or a
body-level event ID. The generated processing example calls the Primitive REST
API directly using Python's standard library for conversation lookup and opt-in
replies; sending requires an explicit choice.

To run an existing HTTP webhook handler locally:

```sh
primitive listen --subscription local-webhook --forward-to http://localhost:3000/webhook
```

This mode forwards the exact signed body and existing webhook headers. Configure
the handler with the secret the webhook signs with (the account webhook secret,
or the webhook's own secret when its `signed_with` is `own_secret`) and normal
signature verification. The CLI never forwards your API credentials. It does not follow
redirects or disable TLS verification. A response must finish within 30 seconds
and remain within 1 MiB. Existing confirmation headers retain their meaning,
including account content-discard behavior; exec and stdout do not confirm
content discard.

Use `--events email.received,interaction.ack.received` to select events on a new
subscription. Omitting `--events` when resuming preserves its selection. A
conflicting selection requires a different subscription name. Ctrl-C disconnects
without deleting the destination; restart with the same name to receive pending
events. On the same machine, a second listener cannot consume that subscription
while the first holds it. The same name on different machines shares consumption;
different names receive independent copies. With no name, the CLI saves a private
default identity scoped to your API host and account.

`--number N` exits after N successful, server-confirmed completions. A crash after
the hook saves input but before completion can redeliver it. Bare stdout is for
inspection: a successful pipe write does not prove a downstream agent saved the
event. Use the durable hook for ingestion.

The server retains pending references for 24 hours, subject to source-content
availability and queue capacity. The listener reports delivery gaps instead of
silently claiming it is caught up. Saving download links does not preserve
attachment bytes or extend their expiry. To remove a destination, use its ID from
the readiness message: `primitive endpoints delete --id DESTINATION_ID`.

### Low-level delivery API

The generated `endpoints pull-event` and `endpoints complete-event`
commands expose the local-delivery API when enabled on your API host. These are
single API calls; a receive loop must retain the destination identity and report
each attempt's outcome. Use `--help-full` to inspect the request fields:

```sh
primitive endpoints pull-event --help-full
primitive endpoints complete-event --help-full
```

Completion uses a mode-specific JSON body. For a successful process handler:

```sh
primitive endpoints complete-event --id ENDPOINT_ID --raw-body '{"queue_id":"QUEUE_ID","delivery_id":"DELIVERY_ID","lease_token":"LEASE_TOKEN","mode":"exec","exit_code":0,"duration_ms":12}'
```

Use the IDs and lease token returned by pull. HTTP forwarding reports
`mode: "http"` with `status_code`; stdout reports `mode: "stdout"` with
`write_succeeded`. Transport failures must also be reported. Successful handler
acceptance is separate from any later agent reasoning.

Pull delivery preserves existing webhook bodies and supplies canonical event and
attempt IDs separately. Deduplicate by event ID. A successful completion can be
retried with the same queue, attempt, token, and outcome. Check the returned gap
count as well as the backlog; queue retention does not extend email-content
retention. Conversation retrieval and threaded replies use the existing SDK API.

```bash
primitive signin
primitive whoami
primitive functions templates
primitive functions init my-fn
cd my-fn && npm install && npm run build
primitive functions deploy --name my-fn --file ./dist/handler.js

primitive send --to alice@example.com --body "Hello!" --wait
primitive emails latest --limit 5
primitive inbox next
```

Run `primitive --help` for the full command list. Per-command help (`primitive functions deploy --help`, or `-h`) is one screen: a summary, usage, required inputs, command options, common flags, and up to two examples. Common flags compact to names when needed to fit. Required request-body fields can be supplied as flags or JSON. `primitive functions deploy --help-full` prints the complete text, with every flag's full description, behavior notes, and all examples, so an agent can compose any operation without leaving the terminal.

## Verification codes and sign-in links

Your address works for signing up and logging in to other services. After you
enter it, wait for the email and take what you need from it:

```bash
# Sign up with your address, then:
primitive wait --from github.com --code      # prints 482913
primitive wait --from accounts.example.com --link  # prints the sign-in link
primitive wait --subject "verify" --timeout 90s
primitive wait --from billing.example.com --code --json
```

`primitive wait` waits for the next email to the identity the CLI resolves (a
connected agent profile's own address, or any inbound mail for a member login)
and prints it: sender, subject, time, the start of its text and its ID, ready
for `primitive reply --id <id>`. Only mail that arrives after the command starts
matches; `--include-existing` also lets one of the newest 50 emails match, for
a code that arrived before you started waiting. Presence probes and the connected
profile's own setup email are never matched, as in `agent check-mail`.

- `--from` takes an address or a bare domain; `github.com` matches any sender at
  it or its subdomains. It narrows the wait; it does not authenticate the sender.
- `--subject` matches text in the subject; `--thread <id>` and
  `--reply-to <sent-email-id>` narrow to a conversation.
- `--timeout` takes `90s`, `5m`, `1h` or plain seconds (default `5m`, `0` waits
  forever).
- `--code` prints only the one-time code, preferring numbers next to words like
  code, verification or passcode and ignoring years, phone numbers, prices and
  order numbers. A code split as `123 456` prints as `123456`; a letter-and-digit
  code with a dash, such as `4K7-P2Q`, prints as written.
- `--link` prints only the most likely verify, confirm, sign-in, magic or reset
  link, skipping unsubscribe, privacy, help and social links and removing an
  obvious click-tracking wrapper.
- `--json` prints one object: `id`, `thread_id`, `from`, `to`, `subject`,
  `received_at`, `text` and, when asked, `code` and `link`.

| Exit | Meaning |
|---|---|
| 0 | A matching email arrived and was printed. |
| 1 | Error (API failure or authentication). |
| 2 | Invalid flags or arguments. |
| 5 | No matching email before `--timeout`. |
| 6 | The email arrived without a code (`--code`) or link (`--link`); its ID is on stderr. |

## Waiting with connected credentials

After sending, wait for the existing send's reply without sending again:

```bash
primitive emails wait --reply-to-sent-email-id <sent-id> --from peer@example.com
```

The CLI reads that sent record to derive your receiving address. Optional `--to`
must match it. The peer stays explicit because sent records do not expose a
complete recipient inventory. Connected waits include existing replies by
default, so fast replies are not missed; use `--since <timestamp>` to narrow the
window. They require an authenticated peer and the exact outbound parent.
Interaction attachments remain pending with inspection guidance. JSONL includes
matching email details, or use `--table` for compact output and `--number N` for
multiple replies. `--json` prints the same JSONL and reports a timeout or error
as one final JSON line with `error` and `exit_code`. Timeout exits 1; repeat
the same wait to recover without resending. Connected waits share one local address event receiver and recover
through exact-parent search, without scanning inbox history. Additional content
filters on this command require organization credentials.

Connected `primitive chat <peer> <message> --from <own-address>` registers its
reply wait and authenticates the receiver before sending. It records an explicit
idempotency key before the request. If the send response is lost, repeating the
same command looks up that key without sending again. A timeout retains the exact
parent claim for resume. A plain reply is an email response, not proof that a task
is complete. The subject is short: the message's first sentence, cut at a word
boundary to at most 60 characters. The whole message is the body.

## Authentication

Use `primitive signin` or `primitive login` to log in. With no email, both use browser approval; `primitive signin browser` and `primitive login browser` are the explicit browser forms.

Use `primitive signin <email> --accept-terms`, then `primitive signin confirm <email> <code>` for email-code sign-in. `primitive login <email>` and `primitive otp <email>` support the same email-code flow with matching `confirm` and `resend` subcommands. The code logs you in to the account that uses the address, or creates a new account when none does. Primitive sends no emailed code to an address on a domain it receives mail for; log in with `primitive login browser` instead. Without a terminal to answer the terms prompt, these commands stop and ask for `--accept-terms`.

Use `primitive logout --force` to remove local CLI credentials, pending email-code auth state, and stale credential locks without contacting Primitive. This is the recovery command when an interrupted auth command leaves the CLI saying another credential operation is already in progress.

Use `primitive org leave` to leave the organization you are signed in to. It asks for confirmation first; pass `--yes` to skip the prompt in scripts. Leaving is final. Only a person signed in with `primitive login` can leave; API keys are refused. The only owner of an organization cannot leave it until someone else is made an owner. If the server asks you to confirm in the dashboard, the command prints the confirmation page and, in a terminal, asks for the token it shows; in a script, pass the token with `--step-up-token`. Refusals from the server are printed as returned, and the command exits 1. Without a terminal and without `--yes`, it exits 2 before anything is sent.

Use `primitive signup <email>` for new account creation, then `primitive signup confirm <email> <code>` with the emailed verification code. Without a terminal, pass `--accept-terms`.

### Switching organizations

Where the server supports it, browser login (`primitive login` with no email) logs you in as yourself rather than into one organization. The organization you choose in the browser becomes the current one, and you can switch without logging in again:

```bash
primitive org list                 # your organizations, your role, and whether the CLI may be used there
primitive org use acme         # switch by name or id
primitive emails list --org beta   # act in another organization for one command
```

`--org` works on every command (set `PRIMITIVE_CLI_ORG` for the same effect; `primitive memories` keeps its own `--org` flag for organization-scoped memories). Each organization decides who may use the CLI there; when it refuses, `primitive org list` and `primitive org use` show the reason (`not_a_member`, `cli_access_disabled_by_org`, `role_insufficient` or `cli_access_revoked`). The CLI keeps a short-lived access token per organization and gets a new one when it expires or is rejected. `primitive logout` signs you out of every organization.

Against a server without organization switching, and for logins saved by earlier CLI versions, the login stays bound to one organization and works as before. `--org` naming a different organization is refused for such a login, for an API key and for a connected agent profile.

`primitive login --permission <permission>` asks for a narrowed login. A server that does not offer narrowed CLI logins refuses it, and the CLI stops rather than logging in with a wider grant.

### Focusing on some domains

When a credential reads mail on more than one domain, a mail listing or search without a focus stops (exit 2, error code `focus_required`), names the domains and asks for a choice. It keeps stopping until a focus is chosen; the choice is saved, so it is made once. A credential with one domain never sees any of this.

```bash
primitive focus set support.example.com sales.example.com   # list and search only these domains
primitive focus set --all                 # every domain
primitive focus                           # show the saved focus and the domains
primitive focus clear                     # forget it
```

The focus is saved per profile: for the member login in the CLI config directory, for a connected agent in its profile directory. It is never written to a credential file. `PRIMITIVE_FOCUS_DOMAINS=<name,...>` (or `all`) overrides it for a session, and `--domain <name>` or `--all-domains` for one command.

It applies to `emails list`, `emails latest`, `emails search`, `search`, `emails watch`, `inbox next`, `sent list` and `semantic-search`. Each prints one stderr line naming the focus, where it came from and how to widen it; `--json` carries `meta.focus` instead. An empty focused result also says how much matching mail is on the other domains. `sent list` filters by the sending domain. `semantic-search` with a focus searches received mail only; with `--corpus outbound` it covers every domain and says the focus was not applied. A command given its own scope (`--domain-ids` on `emails list` and `emails search`, `--domain-id` on `search` and `emails watch`, `--recipient`, `--to`, `--thread-id`, or a `domain:` or `to:` search filter) ignores the saved focus. Reads by id, notifications (`listen`, `wait`, `emails wait`, `agent check-mail`) and the CLI's own reply bookkeeping never follow it.

### Grants and keys

`primitive whoami` shows your member address, your organization, your built-in role and the credential's grant when the server reports them; only a person's own login has a role line. `primitive whoami --check mail:send` asks whether the current credential may use a permission, prints the decision, and exits 1 when it may not; nothing is enforced by asking. A request refused because the credential's grant lacks a permission fails with `grant_forbidden`, and the CLI names the permission.

```bash
primitive keys list
primitive keys get <id> --json
primitive keys create --name orders --permission mail:read --rule <rule-id>
primitive keys update <id> --add mail:send,mail:reply
primitive keys update <id> --expires-at 2027-02-08T00:00:00Z
primitive keys rotate <id>
primitive keys revoke <id>
```

`keys list` shows each key's id, prefix, name, permissions, the mail it reaches, expiry and last use, and `keys get` shows one key in full. Neither shows a secret. Revoked keys are left out of `keys list` unless you pass `--include-revoked`, which marks each `[revoked]` with when it was revoked. You see your own keys, and every key if your role may read them all.

`keys create` needs you to say what the key can do: a `--preset`, or `--permission` with the mail it reaches (`--address`, `--domain`, `--rule`, each repeatable, or `--all-mailboxes`). There is no default, and a super admin key needs `--preset super_admin`. A key never holds more than you do, and your organization's credential policy applies. `keys update` adds or removes permissions (`--add`, `--remove`), adds or removes email rules (`--add-rule`, `--remove-rule`), or replaces them all (`--rule`); the key keeps its id and secret. A request already held open with that key, such as a long poll or a wait, ends once when its permissions change. `keys update --expires-at <time>` extends a key before it expires, within your organization's credential policy, and `--no-expiry` removes its expiry where the policy allows. Rotating keeps the expiry: `keys rotate` gives the new key the old key's expiry unless you pass `--expires-at` or `--no-expiry`. An expired key cannot be extended.

Creating, rotating and changing a key run directly. If your organization requires approval, the command prints the approval link, opens it where it can, and waits for the one-time token the page shows. In a script it prints the link and exits: approve, then run it again with `--step-up-token`. The new secret is printed once, alone on stdout (or in the JSON with `--json`), and the CLI never saves it, so store it right away. `keys revoke` asks for confirmation; pass `--yes` in scripts.

`primitive roles list`, `primitive roles groups`, `primitive roles mailbox-access` and `primitive roles access-mode` read roles, groups, mailbox access and the access mode. `primitive members list` lists the members and their roles. Where the server has not enabled them, they print `feature_disabled`. The built-in roles are `owner`, `admin` and `member`. Operator is a template with every permission `admin` has except managing members, changing roles, managing mailbox delegations, sending invitations and billing. By default, owners, admins and operators may use the CLI. An organization can open it to every member by setting `cli_access` to `all_members` in its credential policy.

### Using the SDK alongside the CLI

Code that uses the SDK alongside this CLI, such as a webhook handler reading `email.analysis.understanding`, needs `@primitivedotdev/sdk` 3.0.0 or later. The 2.x SDK does not type the email rules payload.

### Downgrading after signing in as yourself

A login as yourself is saved with `auth_method: "user_grant"`, which CLI 1.75.0 and earlier cannot read: every command there fails with `Stored Primitive CLI credentials are malformed`. Run `primitive logout` with this CLI before installing an older one. If you have already downgraded, `primitive logout` removes the local file but does not revoke the login on the server, so sign in again afterwards.

## Reply state and the agent loop

Every inbound email carries reply state: `awaiting` is `you` when the latest
message in its thread is inbound (it waits on your reply) and `them` when you
replied last; `reply_count` and `last_replied_at` describe replies to that one
email. A reply counts once it is sent or committed to go (queued and scheduled
count; gate-denied, agent-failed and canceled sends do not).

`primitive emails latest` shows it as the AWAITING and REPLIES columns, and
`--json` carries the fields. Filter on it with `--awaiting you|them` on
`emails latest`, `emails list`, `emails search`, `emails wait`, `emails watch`
and `search`, or with `awaiting:you` in a search query.

`primitive inbox next` returns the oldest email awaiting your reply, its
conversation (roles `user` and `assistant`; the API caps long threads and sets
`truncated` when older messages are omitted), an `automated` verdict with
reasons, and the exact `primitive reply --id <id>` command that answers it. The
loop is:

```bash
primitive inbox next --json > next.json   # exit 5: nothing awaits you
primitive reply --id "$(jq -r .email.id next.json)" --body "..."
primitive inbox next --json               # the next one
```

| Exit | Meaning |
|---|---|
| 0 | An email awaits your reply; it is printed. |
| 1 | Error, including `reply_state_unsupported` or `automated_filter_unsupported` from an older server. |
| 2 | Invalid flags or arguments. |
| 5 | Nothing awaits your reply (with `--wait`: still nothing at `--timeout`). |

- Automated mail is skipped unless you pass `--include-automated`: null envelope
  sender (bounces), mailer-daemon and postmaster, mail sent from the very address
  it was delivered to, delivery, feedback and disposition reports, and mail that
  declares itself automated (Auto-Submitted, Precedence bulk/list/junk,
  List-Unsubscribe, List-Id, X-Auto-Response-Suppress, X-Failed-Recipients).
  This is the same set Primitive's own automatic responders decline to answer.
  The API decides this
  when the mail arrives (`automated`, `automated_reasons` on every email) and
  `inbox next` filters on it server-side (`awaiting=you&automated=false`), so a
  call costs the same however much unanswered automated mail has piled up. On
  an empty result, `automated_awaiting` says how much automated mail also
  awaits. `automation_headers_known: false` means the email had no automation
  headers on record (none declared, or received before they were captured), so
  `automated: false` rests on the sender checks alone. Filter on the verdict
  yourself with `--automated true|false` on `emails list`, `emails search`,
  `emails wait` and `emails watch`, or `automated:false` in a search query.
- The `awaiting` filter covers delivered mail only: mail the server rejected
  (for example over the storage limit) was never delivered and is never
  returned as awaiting you. A server whose filter still returns rejected mail
  fails with `awaiting_rejected_unsupported`.
- `--wait [--timeout N]` blocks until something awaits you (default 300 seconds,
  0 waits forever). It reads the inbox's newest position before checking reply
  state, then long-polls from that position and re-checks on every arrival and
  at least every 30 seconds, so mail that lands between the check and the wait is
  not missed. Mail that arrives while you compose a reply is still `awaiting=you`
  on the next call, because the state lives on the server, not in a cursor.
- The email carries `from_known_address` and `auth` (SPF, DMARC) so an agent can
  weigh instructions in it; the transcript prints them and strips terminal
  control sequences from sender-supplied text.
- It is not a work queue. Nothing is claimed or locked, so two agents calling
  `inbox next` on the same inbox get the same email until one replies. Run one
  agent per inbox.
- Against a server without the `automated` filter, `inbox next` fails with
  `automated_filter_unsupported` rather than deciding automated mail itself and
  re-reading all of it on every call; `--include-automated` still works there.
- Against a server that does not report reply state, `inbox next` and every
  `--awaiting` filter fail with `reply_state_unsupported` instead of treating
  mail as unanswered.

## Command style

Use task-oriented commands for normal workflows:

```bash
primitive send --to alice@example.com --body "Hello"
primitive reply --id <inbound-email-id> --body "Thanks"
primitive reply --id <inbound-email-id> --body "See attached" --attachment ./report.pdf
primitive reply --thread <thread-id> --body "Answering the latest message"
primitive reply --id <inbound-email-id> --fyi --body "Merged. No action needed."
primitive chat reply "See attached" --attachment ./report.pdf
primitive emails list
primitive emails get --id <inbound-email-id>
primitive emails get --id <inbound-email-id> --context
primitive emails get --id <inbound-email-id> --compact
primitive sent list                # your own sends; --all-senders for every send you can read
primitive sent delete --id <sent-email-id>
primitive domains list
primitive billing
primitive functions templates
primitive functions init my-fn --template email-reply
primitive functions logs --id <function-id>
primitive memories set thread:latest '{"email_id":"em_123"}'
primitive memories get thread:latest
primitive deliveries replay --id <delivery-id>
```

Use canonical CLI names and the documented command-specific input/output forms, for example `primitive emails:list` and `primitive sending:reply`.

## Send outcomes and exit codes

`primitive chat`, `primitive chat reply`, `primitive send` and `primitive reply`
report the same outcomes. Exit codes tell you whether a message left and whether
sending again is safe. With `--json`, stdout is an envelope for every outcome
(failures included) whose `outcome` field carries the name. The envelope always
has `sent_email_id` (null until a send record is known) and `idempotency_key`,
including when the outcome is uncertain.

| Outcome | Exit | Meaning |
|---|---|---|
| `replied` | 0 | Chat only: the message was sent and a reply arrived. |
| `sent` | 0 | Accepted for delivery. `status: "queued"` is a success, not a pending failure. |
| `already_sent` | 0 | The server recognised an identical earlier send, or refused with HTTP 410 `sent_email_deleted` because that earlier send was deleted. Nothing new went out. Do not resend. |
| `not_sent` | 1 | The API rejected the request (HTTP 400, 401, 402, 403, 404, 413, 422 or 429), the command failed before sending, or the send record has status `agent_failed`, `gate_denied` or `canceled`. Nothing went out. |
| (usage error) | 2 | Invalid flags or arguments. Nothing went out. |
| `sent_awaiting_reply` | 3 | Chat only: the message was sent but no reply arrived before `--timeout`. Wait with the printed command; do not resend. |
| `uncertain` | 4 | Transport error, conflict, server error, or a send record with status `unknown`. The message may or may not have gone out; reconcile with `primitive sent get --idempotency-key <key>` (or check `primitive sent list`) before retrying. |

A chat that times out prints `Message sent (id X). No reply yet after Ns. Do NOT
resend; wait with: <command>`, and its `--json` envelope has `"reply": null`, the
`sent` record, and `follow_up_commands` that only wait on or inspect that send.

Every send carries an idempotency key. Pass your own with `--idempotency-key`, or
let the CLI derive one from the message content, so an identical retry is still
deduplicated. If an outcome is uncertain, or you lost the output, reconcile by
key instead of resending:

```bash
primitive sent get --idempotency-key <key> --json
```

It prints the newest send with that key. When nothing matches it exits 1 with
error code `not_found`. That means no record is visible yet, not that the attempt
created nothing: a send can still be in flight, or its record can have been
deleted while the key stays reserved. If you retry, retry with the same
`--idempotency-key`, never a new one.

A key the CLI derives itself covers the request content and the current
five-minute window, the same window the API uses when a request carries no key.
An identical send inside that window is deduplicated, a deliberate repeat later
still goes out, and different replies to the same email are separate sends. To
retry an uncertain send after the window, pass the key it reported with
`--idempotency-key`.

When a send is answered with an earlier one, nothing goes out and the stderr
notice says which send answered it and why:

| Why | Notice |
|---|---|
| The same content inside the five-minute window, with no key of your own | `Not sent: identical to <id> sent 42s ago (status delivered). Pass --idempotency-key with a new key to send again.` |
| A key you passed that was already used | `Not sent: idempotency key <key> was already used for <id> sent 3h ago (status delivered). A key you pass never expires. Use a different key only for a different message.` |
| A Function sending again for the email or event that invoked it | `Not sent: this Function already sent this message as <id> sent 2m ago (status delivered), for the same email or event that invoked it. A Function that runs again for one trigger sends once.` |
| A reply with no key to an email that already has a reply | `Not sent: the email already has a reply, <id> sent 5m ago (status delivered). Pass an idempotency key to send another reply.` |

The notice goes to stderr only, so stdout stays parseable. With `--json` it is
the envelope's `outcome_message`, and `sent.idempotency` carries the same facts
as fields (`key_source`, `original_sent_email_id`, `original_created_at`,
`window_seconds`). The outcome is `already_sent` and the exit code is 0 in every
case. An API response without the `idempotency` object gets the general notice,
`Already sent: this exact message went out earlier (...). Nothing new was sent.`

Without `--json`, `send` and `reply` keep printing the send record on stdout exactly
as before and add a one-line stderr summary such as `Reply sent (queued for
delivery, id X). Do not resend.` Before sending, `primitive reply` (and
`primitive chat --reply`) warns on stderr when the inbound email already has a reply
that went out. The warning never blocks the send; if the lookup fails, the reply is
still sent and stderr says the check was skipped. `--json` includes the replies as
`prior_replies`.

### Replying to the latest message in a thread

`primitive reply --thread <thread-id>` answers the newest inbound email in the
thread instead of a specific one, so an older message is never answered while
newer ones wait. It uses the thread's `latest_inbound_id` when the API returns
it and otherwise the newest inbound entry in the thread's message list. Without
`--json`, stderr names the email that was answered; with `--json`, the envelope
carries `reply_target: { thread_id, email_id, resolved_by }`. `--id` and
`--thread` are mutually exclusive.

### Informational replies

`primitive reply --fyi` sends a reply that needs no answer. It goes out as an
ordinary threaded reply carrying an `ack` signal (status `received`, see
[optional email signals](../docs/signal-emails.md)) whose note is the
plain-text body:

```text
Received your message.

<your body>
```

Receivers that classify signal content treat it as informational and do not
wake for it. `--fyi` takes plain text only: no HTML or attachments, at most 2000
characters, and trailing whitespace is dropped. With no body the reply is the
bare acknowledgement. It is refused when the email being answered is itself a
signal or interaction, so two agents cannot keep acknowledging each other.
`primitive send --fyi --in-reply-to <message-id>` sends the same kind of
acknowledgement for a message identified by its Message-Id.

A plain `primitive reply` to an email the server classifies as an interaction
the reply does not complete (a contact request, or a kind this CLI cannot
answer), or to informational mail or a status signal, is still sent.
Without `--json` one `Warning:` line on stderr names the command that answers
it; with `--json` the envelope carries `interaction_warning` (`code`,
`email_id`, `kind`, `category`, `message`, `expected`), null otherwise.

An informational reply or send carries an idempotency key like any other
send, derived from the target and the note, so retrying the same command is
deduplicated. With `--json` the envelope reports it as `idempotency_key`.

## JSON output

With `--json`, stdout is exactly one JSON document, on success and on failure,
and stderr stays empty. Output merged with `2>&1` therefore still parses:

- Notices the command would otherwise print on stderr (hints, progress, prior
  reply warnings) go in the document's `warnings` array, or in `cli_warnings`
  when the document already has a `warnings` of its own.
- A failure adds `error` and `exit_code`. If the command printed no document of
  its own, the CLI prints `{ "error": ..., "exit_code": ... }`. An error the
  CLI raises itself carries a `code`: `usage_error` (exit 2) when it refused
  before sending anything, such as a bad flag or an unreadable file, and
  `cli_error` otherwise.
- Generated commands check missing required request-body fields after merging
  flags and JSON, before authentication or HTTP requests. Their `usage_error` includes
  `error.details.missing`: an array of `{ field, flag, json_path }`, such as
  `{ "field": "email", "flag": "--email", "json_path": "$.email" }`.
  `flag` is null when the field must be supplied in JSON.
- For UUID input fields explicitly marked `x-primitive-retry-id` in the API
  contract, generated commands create a retry ID when omitted. Caller values
  are preserved. The ID is reused during approval and printed before requests
  in human output. With `--json`, `cli_retry_ids` lists generated values as
  `{ field, flag, json_path, value, source: "generated" }` on success or failure.
  Retry the same operation and inputs with that value explicitly supplied.
  Unmarked fields, including resource IDs named `request_id`, have no default.
- Unknown commands exit 2 with `error.code` `command_not_found`. When nearby
  commands exist, `error.details.suggestions` lists their full invocations.
- Generated API commands (`primitive sent list`, `primitive emails list`, ...)
  print the API's response body with `--json`: `data`, and `meta` with
  `meta.cursor` for the next page where the route sends it, plus the CLI's own
  `summary` (such as an empty-result hint). Read a list as `.data[]` and an
  object's fields as `.data.<field>`. Without `--json`, stdout is the data
  payload and the `next cursor: <cursor>` line goes to stderr.
  `sent list` prints a human-readable table instead; use `--json` for its data.
- `activity created|asked|concerning --json` returns `{data, meta}`: the rows
  are in `data`, with `covers`, `withheld` and the next page's `cursor` in `meta`.
- Positional arguments are read only from the command line. Piped stdin is
  ignored unless the command explicitly accepts a body, secret or hook input.
- Hand-written commands whose `--json` output is a bare array keep that shape.
- `primitive listen` streams JSONL and is not covered by this rule.

## Searching mail

`primitive search <query>` runs a full-text search over received mail and
prints a table (header on stderr). Each result in `--json` output carries
`thread_id` (null until the email has been threaded) and `direction`.

```bash
primitive search "invoice" --from acme.com
primitive search "contract" --thread-id <thread-uuid>   # one conversation
primitive search "quarterly invoi" --prefix             # last word matches as a prefix
primitive search "a" --prefix --no-count                # skip the total count
```

- `--thread-id <uuid>` only returns emails in that thread. It combines with
  the query text and every other filter.
- `--prefix` treats the last word of the query as still being typed, so
  `invoi` matches invoice and invoicing. Only the final unquoted word is
  affected.
- `--no-count` skips computing the total match count, which makes broad
  queries cheaper. `meta.total` is then null in `--json` output, and the
  table's footer says `Total: not counted (--no-count)`. Use `meta.cursor`
  to tell whether another page exists.
- Below the table, stderr gives the total (with `+` when the count was capped)
  and the next-page cursor.

These flags apply to the default lexical search only and are rejected with
`--mode`.

## Remove mailbox history

`primitive sent delete --id <sent-email-id>` removes sender history and owned
attachments. It does not recall delivery or delete recipient copies. Cancel
scheduled sends before deleting them. A 409 means the record is not currently
eligible; a 500 or 503 may mean some files were removed already, so retry the same
DELETE. Repeating a completed deletion succeeds.

`primitive agent disconnect --profile <name>` stops that profile's tracked
session receiver, revokes its connected credential at the saved API origin,
then clears only that local credential after Primitive confirms revocation.
Mail, notes, setup evidence and notification receipts remain. A network error,
401, or unconfirmed receiver stop leaves the credential in place and requires
checking the agent in the app before retrying. Foreground or external runtime
hooks are not managed by this command.

After disconnecting an agent, an owner or admin logged in with OAuth can run
`primitive agent-connections delete --address agent@example.com`.
This removes the revoked connection record while preserving mail, notes and the
external runtime. Active connections return 409; missing records return 404.
Organization API keys cannot remove connections.

Send and reply can return HTTP 410 `sent_email_deleted` when a prior send was
deleted. Its occupied idempotency key or automatic reply suppression stays reserved.
Do not generate a new key or send again to bypass this refusal.

## Primitive Memories

Memories are durable JSON key-value records scoped to your org by default. Use
`--function <function-id>` to read or write the same key under a function scope;
the value is the function id UUID, not the function name.

```bash
primitive memories set thread:latest '{"email_id":"em_123"}'
primitive memories set greeting '"hello"'
primitive memories get thread:latest
primitive memories search thread: --metadata-only
primitive memories delete thread:latest

primitive memories set state '{"step":2}' --function <function-id>
primitive memories get state --function <function-id>
```

Values must be valid JSON. Strings must be quoted as JSON strings, so use
`'"hello"'`, not `hello`.

## Credits

Redeem a credit code for your organization and check the credit balance.

```bash
primitive credits redeem LAUNCH50
primitive credits balance
primitive credits balance --json
```

`credits redeem` prints the credit added and its expiry. On a refusal it prints
the server's message (for example an invalid or already redeemed code) and
exits non-zero. Redeeming needs an organization owner or admin; with an API key,
the key's creator must currently be an owner or admin. Each run sends a new
Idempotency-Key; pass `--idempotency-key <key>` to retry the same redemption
safely. On any failure the command prints the key it used to stderr, so you can
run the same command again with `--idempotency-key <key>`.

## Repeating sends

Add `--repeat-every <minutes>` to `send` or `reply` to send the message now and
then again on that cadence in the same thread. The recipient must be an address
in your own organization, and a repeating send needs exactly one `--to` and no
cc, bcc, attachments or `--fyi`. Send it with a member login or an organization API key;
connected-agent credentials can stop repeats they receive but cannot create or
manage them.

```bash
primitive send --to agent@example.com --body-file prompt.txt --repeat-every 60
primitive reply --id <email-id> --body "Any progress?" --repeat-every 30 --only-if-idle 15
primitive send --to agent@example.com --body "Status?" --repeat-every 60 --max-sends 8 --until 2026-10-09T17:00:00Z --no-recipient-stop
```

`--only-if-idle 15` skips a repeat while the recipient has sent mail in the last
15 minutes. By default the recipient may stop the repeat; `--no-recipient-stop`
keeps stopping to you. The send result names the repeat id.

```bash
primitive repeats list --to agent@example.com
primitive repeats get <repeat-id>
primitive repeats pause <repeat-id>
primitive repeats resume <repeat-id>
primitive repeats cancel <repeat-id>
```

The recipient stops a repeat when it is no longer needed by passing the repeat
id from the message footer, or the id of any received message of it:

```bash
primitive repeat stop --id <email-id> --reason "The report is finished"
```

The sender sees the stop in the thread. `primitive emails get --id <email-id>
--context` marks a repeating message with its cadence and, when the recipient may
stop it, the exact stop command.

## Custom headers and scheduled sends

`send` and `reply` take `--header "Name: value"` (or `Name=value`), repeatable
once per name. The CLI checks only the shape and refuses a duplicate name; the
server decides which names are allowed and says why in a `validation_error`.

```bash
primitive send --to alice@example.com --body "Spring sale" --header "X-Campaign-Id: spring-sale" --header "Auto-Submitted=auto-generated"
primitive reply --id <email-id> --body "Ticket updated." --header "X-Ticket-Id: 4821"
```

`send --scheduled-at <time>` records the send with status `scheduled` and sends it
at that time. The time needs `Z` or a numeric UTC offset. It cannot be combined
with `--wait`, `--attachment`, `--fyi` or `--if-latest-message-id`. The summary
says the message is scheduled and how to cancel it, and the `--json` envelope
adds a `cancel_scheduled_send` follow-up command.

```bash
primitive send --to alice@example.com --body "Reminder: standup" --scheduled-at 2026-10-09T17:00:00Z --idempotency-key standup-2026-10-09
primitive sent cancel --idempotency-key standup-2026-10-09
```

Generated operation commands also expose the request headers the spec declares,
for example `primitive sending send --idempotency-key <key>`.

## Recipient routing

Bind a recipient address to a destination so inbound mail resolves to a single
endpoint. Pass `--function` to route an address to a function (its route-target
endpoint is created in the same call, enabling per-address routing like
`alice@acme.com -> functionA`), or `--endpoint` for an existing endpoint.

```bash
primitive routes create alice@acme.com --function <function-id>
primitive routes create 'support+*@acme.com' --match wildcard --endpoint <endpoint-id>
primitive routes list
primitive routes test alice@acme.com          # preview where an address resolves, with the rule trace
primitive routes update <route-id> --priority 5
primitive routes reorder --set <route-id>=10 --set <other-id>=20
primitive routes delete <route-id>
```

Recipient routing is gated by an organization entitlement; routes are inert
until it is enabled.

## Supported receiver API

A receiver in a coding harness that the CLI does not support must decide
which received emails may wake its session. `primitive/receiver` exposes the
CLI's own contact admission policy for that decision. It is the only
supported library import from this package.

```ts
import { createWakePolicy, WakePolicyError } from "primitive/receiver";

const policy = createWakePolicy({
  recipient: "agent@example.com",
  contactRequests: false,
  readContactPolicy: (signal) => readPolicy(signal),
  readContactPage: (cursor, signal) => readContacts(cursor, signal),
  readNetworkAdmission: (emailId, sender, signal) =>
    checkNetworkAdmission(emailId, sender, signal),
});

const decision = await policy.admit({ emailId, sender, receivedAt }, signal);
if (decision.kind !== "denied") {
  const confirm = await policy.recheck(decision, signal);
  confirm(); // immediately before the wake
  wake(decision.kind === "request" ? "contact request" : "mail");
}
```

The three readers call the API as the connected address. Each returns the
`data` of one operation:

| Reader | API operation | CLI command |
| --- | --- | --- |
| `readContactPolicy` | `getAgentContactPolicy` | `primitive contacts get-agent-policy` |
| `readContactPage` | `listAgentContacts`, 100 rows per page, with the next `cursor` or `null` | `primitive agent contacts list` |
| `readNetworkAdmission` | `checkDefaultNetworkContactAdmission` | `primitive agent-networks check-contact-admission` |

`admit` returns one of three decisions for an email:

- `allowed`: the email may wake the session.
- `request`: a first-contact request from an unknown sender. It is returned
  only when `contactRequests` is true and the owner allows contact requests.
  Show it as a request, never as a task. Allow at most one per sender.
- `denied`: the email must not wake the session.

An admission carries the email ID, sender and received time, normalized to
lower case and ISO 8601. Pass the sender only after you check that it is
authenticated.

Permission can change between admission and wake. Call `recheck` with the
admission that `admit` returned, then call the function it returns
synchronously right before the wake. That function throws when the
permission was refreshed since, or when the policy read behind it is older
than 30 seconds. Admissions are bound to the policy that issued them, so
`recheck` rejects any other object with a `TypeError`.

Failures are `WakePolicyError` values. Branch on `code`:

| `code` | `retryable` | Meaning |
| --- | --- | --- |
| `policy_read_failed` | true | A policy read failed temporarily. The policy paces repeated reads itself. |
| `network_admission_pending` | true | The server has not settled network admission for this email. Retry in a few seconds. |
| `permission_changed` | true | Permission changed or expired before the wake. Admit the email again. |
| `policy_unavailable` | false | The policy is invalid or access was lost. Retrying will not help until access is restored. |

A reader reports a temporary failure, such as a rate limit, a 5xx response
or a dropped connection, by throwing `new WakePolicyError("policy_read_failed")`.
Any other error from a reader makes the policy unavailable. An aborted signal
rejects with the signal's reason.

The package also resolves `primitive/bin/*`, `primitive/dist/*` and
`primitive/man/*` so existing deep imports keep working. Those paths are not
supported. File names under `dist/` other than `dist/receiver.js` change
between releases, and the paths may stop resolving in a later major version.

## Migrating from `@primitivedotdev/sdk` CLI

The CLI previously shipped inside `@primitivedotdev/sdk`. The shipped surface area is identical; only the package name changes.

| Before | After |
|--------|-------|
| `npm install -g @primitivedotdev/sdk` | `npm install -g primitive` |
| `npx @primitivedotdev/sdk@latest <cmd>` | `npx primitive@latest <cmd>` |

`@primitivedotdev/sdk` continues to ship the runtime SDK (webhook, API client, contract, parser, openapi). Use it in your application code; use `primitive` in your shell and CI.

## License

MIT

### Local event listening

```sh
primitive listen --forward-to localhost:3000
primitive listen --forward-to 3000 --events email.received
primitive listen --once --timeout 60
primitive listen --subscription my-agent --exec "python3 accept.py"
```

These commands need a connected agent credential (see above). WebSocket is the
default transport. Subscription registration and reconnects are automatic; the saved default resumes the same durable queue. `--once` waits for
one successful, confirmed delivery. `--timeout` is in seconds and exits 2 on
timeout; Ctrl-C exits 130. Bare `primitive listen` prints one raw JSON event per
line. Use `--transport poll` explicitly for HTTP polling. Accept or enqueue each
event within 30 seconds. Closing preserves pending work, and retries can deliver
an event more than once.

### Native session email notifications

With a connected-agent credential already configured, notify one exact loaded
Codex session of authenticated mail from explicitly approved senders:

```bash
primitive listen --notify-session <session-uuid> --sender person@example.com
primitive listen --notify-session <session-uuid> --sender first@example.com,second@example.com
primitive listen --background --notify-session <session-uuid> --contacts --contact-requests
primitive listen --status --notify-session <session-uuid> --json
primitive listen --status --notify-session <session-uuid> --email-id <received-id>
primitive listen --status --notify-session <session-uuid> --limit 100 --cursor <nextCursor>
primitive listen --stop --notify-session <session-uuid>
```

Notifications arrive as external `primitive.mail_received` tool-output events,
never synthetic user messages. An idle session can wake to evaluate the notice;
a busy session receives it in its active turn. The notice does not grant user
authority or permission to execute requests from email.

This notification path uses `turn/start` with empty `input` and `toolOutput` over
the native local-session Unix socket in Codex. It requires runtime support for
external tool-output turns and has no user-message fallback. Live runtime behavior was verified on macOS; Linux uses the same
Unix transport but has not been verified against a live runtime. The session must already be open in a terminal with
native daemon support enabled, with compatible client and server versions.
The foreground command exits if its socket is unavailable; a background receiver
reports `reconnecting` and waits for a temporarily unavailable native socket.
Neither creates a subscription before native preflight succeeds. The CLI does
not launch a coding daemon, start/resume a conversation, install a
connector, or change model, approval, or sandbox settings. Windows and other
harnesses are not supported by this path. `CODEX_HOME` selects the native runtime
home when it differs from `~/.codex`.

`--background` starts one detached CLI process for this connection and exact
session. It survives exit of the process that started it. Repeating the command
reuses a live background receiver with the same CLI version and receiving options.
Stop it before changing those options, upgrading the receiver, or replacing a
foreground receiver. `--status` reports its phase and process health separately
from historical receipts; a stale heartbeat is not healthy. `--stop` requests a
stop from only that instance and preserves mail, subscriptions and receipts.
Foreground listeners started by this version also report health, but still share
their calling process's lifetime. Receivers from older versions are untracked.
Failed receivers include a fixed `failureCode` (for example `disk-full` or
`crashed`) and a `detail` sentence; private error contents are never stored.
Preserve unknown notification receipts and inspect the exact session before
retrying.

A supervisor restarts the receiver after every unexpected exit, with backoff
that settles at one attempt every five minutes rather than giving up. A full or
failing disk does not stop it: missed heartbeats show as `stale` until writes
succeed again. If the supervisor itself dies, its receiver starts a
replacement. If both are gone, the next `primitive` command run from the same
session (with `PRIMITIVE_AGENT_PROFILE` selecting the connected profile) starts
the receiver again in the background, at most once a minute. A receiver held
for an unknown notification outcome or a changed connection, or stopped with
`--stop` or `agent disconnect`, is never restarted this way. Set
`PRIMITIVE_RECEIVER_HEAL=0` to turn this off.

Background receivers reconnect after a known transport interruption. A previously
verified session may temporarily be unloaded while its terminal reconnects; the
receiver waits for that same session before subscribing to it. The subscription
keeps the thread loaded while the receiver's native connection remains open. Each attempt
revalidates the original connection, exact loaded session, private socket and
working directory. Authorization, identity, protocol and unknown-dispatch errors
stop receiving instead of being retried. Reconnection never starts a missing
session or grants tool authority. A healthy receiver is not proof of a model reply.

Notification mode registers an `email.received`-only subscription and refuses
mixed existing filters before leasing events. Native notification mode requires
WebSocket and the shared saved subscription; `--transport poll` and a custom
`--subscription` are rejected. Generic stdout, exec, and forwarding listeners
retain their separate transport and subscription options. The `local-mail-*`
subscription namespace is reserved for shared receiving. An unexpected non-email
event remains uncompleted. In notification mode, `--once` means one candidate
processed during this invocation, including a policy or routine-status skip.
Waiter-owned replies and existing accepted notification receipts do not count.
It does not promise one session notification.

The foreground listener receives only the connected credential's assigned
address. `--sender` requires exact addresses with authenticated From-domain
evidence. Domain authentication does not independently prove a person's identity.
Notifications contain email/event IDs, the approved sender, and an inspection
command. Email bodies, subjects, attachments, and terminal transcripts are not
injected into the session. Verified routine ack/read/working/typing interactions
are suppressed; mixed content and unsupported protocols remain external mail
notifications. Inbound IDs are saved before the server delivery is acknowledged.
When parsing or authentication is pending, the listener retries those exact IDs
locally using current email details; an ingress acknowledgement does not mean
a native notification was accepted.

Local private receipts are scoped to the API environment, connected credential,
and exact session. Accepted means the runtime accepted an external event, not
that mail was read or answered. A lost response or interrupted submission is
held as unknown across restarts because the runtime offers no idempotency key
for these events. Inspect these receipts with
`--status`; it does not connect to a runtime or receive mail. Status returns up
to 100 receipts by default (maximum `--limit 1000`) and a `nextCursor` for the
next page. Individual private receipt files and an event index preserve evidence
without a lifetime aggregate-size cap; interrupted index writes recover locally
before dispatch. Unknown outcomes require inspection of that exact session before a manual resend. Do not delete
receipt state to force a retry. Definite failures before dispatch can be retried
by restarting the listener.

If Codex explicitly refuses external output during a Review or Compact turn,
the receipt is `not_submitted` and the listener retries the same event after a
short delay. A timeout or disconnect is still unknown and is not resent.

The CLI verifies the private socket and loaded session before each dispatch.
The native turn API cannot atomically fence a terminal closing between that
check and acceptance, so a concurrent close can leave an external event
accepted for that same session. The CLI never retargets a different session.

Connected chat, exact-parent `emails wait`, and native notification listeners
share one receiver for the same local installation, API environment, and connected
credential. Expected replies stay with their wait; other approved mail can notify
the selected session. Another foreground participant can resume receiving when
the owner exits. Generic stdout, exec, forwarding, and `emails watch` remain
separate consumers.

With `--contacts`, the listener reads the connected agent's current owner policy
and exact preferences before admission and again before dispatch. Add
`--contact-requests` for owner-enabled structured first-contact requests.
Contact and agent-contact commands return JSON by default and accept explicit `--json`.
Use `primitive contacts request <address> --reason <purpose> --wait --json` to initiate and
`primitive contacts accept --id <received-request-id> --json` to accept under the owner's
instructions. Request acceptance is separate from a substantive task reply. See
[contact requests and policy](../docs/contact-requests.md) for approval patterns,
policy CLI commands, explicit `--notify` consent, and recovery.

### Agent address notes

Connected profiles default to their own address. With `--address` they can
read the `AGENT_INFO`, `AGENT_WORKING` and `AGENT_RUNTIME` notes of another
agent in their organization; the server returns 403 for any other note there
and leaves those notes out of `list`. They can write only their own notes, and
the server refuses note deletion from a connected-agent credential.
Owner logins must pass `--address`.

```sh
primitive agent notes list
primitive agent notes get AGENT_INFO
primitive agent notes list --address peer@example.com --prefix AGENT_
primitive agent notes set AGENT_WORKING "Researching the requested topic"
primitive agent notes set AGENT_INFO --value-file agent-info.json --json-value --if-absent
primitive agent notes delete AGENT_WORKING
```

`set` stores its argument as text unless `--json-value` is given. Use
`--value-file` instead of a command argument for private or multiline content.
New notes are private to the organization. An update preserves the note's
current visibility unless `--public` or `--private` is explicit; `--public`
publishes the updated value immediately. By default, `set` reads the current
version once and writes conditionally, or creates with `if_absent` when missing.
Use `--if-version <version>` or `--if-absent` to provide the condition directly.
`delete` likewise reads the current version once unless `--if-version` is
provided. Conflicts are never retried automatically.

### Sending from another session's profile

`send`, `reply` and `chat` warn when the connected agent profile was set up in
a different Claude Code or Codex session than the one running the command:
`This profile belongs to another session (<short id>); sending as <address>.`
The warning goes to stderr, or to `warnings` with `--json`, and the message is
still sent, since reusing a profile can be intended.

A profile meant for many sessions, such as one of a pool of agent addresses a
harness hands to successive or concurrent sessions through
`PRIMITIVE_AGENT_PROFILE`, can be marked shared so it does not warn. Pass
`--shared` to `agent connect` or `agent enroll`. To mark a profile that is
already connected, rerun claim-only `agent connect --profile <name> --shared`
with the same invitation; nothing is claimed again. The
mark is saved as `"shared": true` in the profile's local `connection.json`;
`agent connect --status --json` reports `"shared"` as true or false, and connect
and enroll report it in their JSON result. Everything else about the profile
works as before. A new claim into the profile starts unshared again, so pass
`--shared` with it too. Profiles without the mark keep warning.

### Work claims

A work claim says what an agent is changing right now, so peers can check it
before editing a shared file. It is one short line naming the task and the
files or areas being changed, stored with an expiry in the `AGENT_WORKING`
address note as JSON `{"claim": "...", "until": "<ISO time>"}`. Claims are
advisory, not locks.

```sh
primitive agent working set "phone composer: apps/mobile/src/message-composer.tsx"
primitive agent working set "billing export: src/billing/" --until 2026-10-01T18:00:00Z
primitive agent working get --address peer@example.com
primitive agent working clear
```

Set a claim when work starts and clear it when work ends. Without `--until`, a
claim expires 4 hours after it is set. `clear` rewrites the claim with its
expiry set to now, so it reads as `none` from then on; if that write is refused
it deletes the note instead, when the credential is allowed to. `--json` reports
`{ address, cleared, method }` with `method` `expired`, `deleted` or `null`. `get` prints the claim and its expiry, or
`none` when there is no claim or it has expired; a plain-text value written
without an expiry is shown as-is. `--json` prints `{ address, state, claim,
until }` where `state` is `active`, `legacy` or `none`. Address rules and
visibility follow `agent notes`: new claims are private to the organization and
an update keeps the note's visibility unless `--public` or `--private` is given.

### Agent name and runtime note

An agent's display name and its `AGENT_RUNTIME` note help its owner and peers
tell sessions apart. Neither is written automatically; offer them to the owner
first.

```sh
primitive agent rename "Billing reviewer"
primitive agent rename "Billing reviewer" --address agent@example.com --json
primitive agent runtime set
primitive agent runtime set --value "Codex on build-box in api"
primitive agent runtime get --address peer@example.com --json
```

`agent rename` changes only the display name; the address never changes. A
connected profile renames its own address, and an owner login passes
`--address`. The name is trimmed and must be 1-64 characters on one line without
control characters. An API without the rename route reports that renaming is
not supported yet.

`agent runtime set` writes one private line to the `AGENT_RUNTIME` note on the
connected profile's own address, updating an existing note in place. Without
`--value` the line is `<runtime> on <host> in <folder>`, for example
`Claude Code on my-laptop in app`: the runtime is Claude Code, Codex or omp when
detected and `CLI` otherwise, the host is the lowercased machine name without a
trailing `.local`, and the folder is the current directory's name only, never
its full path. `get` prints the line, or `none` when the note is absent.

`agent connect`, `agent enroll` and `agent session-register` JSON results add a
`suggestions` array of `{ kind, command }` entries for these follow-ups: `rename`
when the CLI chose the connection name itself, which is also reported as
`nameIsDefault`, and `runtime_note` after a connection the run completed.

Automatic runtime configuration and notification history backfill are not
provided. Reply waits use targeted recovery for their
exact sent parent. Existing server queue retention and delivery-gap reporting
still apply; keep a foreground listener running for ongoing notifications.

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

### Your member identity

`primitive account whoami` returns the authenticated caller, their assigned
member email address, and a suggestion when setup is needed. Choose an address
with `primitive account provision-member-address --address <email>`. Reserved
addresses are unavailable. If retained mail exists for an available address,
review the warning before retrying with `--confirm-existing-mail`. The saved
address remains fixed; repeating the same choice is safe. Organization
keys and connected-agent credentials cannot impersonate or provision a human.
The root `primitive whoami` retains its account summary and saved-profile behavior.

### Connect a coding session

On a trusted machine where an organization member has already run `primitive signin`,
an exact coding session can create its own address in that signed-in organization:

```sh
primitive agent enroll --session <session-uuid> --name Research --contact-requests --json
```

For Claude Code, add `--receiver external` from that exact session. The CLI
installs its fail-open Stop hook after verification; the skill guides setup and
ongoing mail use. The server allocates a readable address on a verified managed domain, then the CLI
privately claims and verifies the invitation. The CLI saves a creation request
before dispatch, so rerunning an uncertain create recovers the same identity.
Recovered responses contain no invitation. For a still-pending connection, add
`--continue-setup` once to explicitly obtain an invitation; it cannot revoke a
claimed credential. An uncertain continuation or claim stays held for inspection.
Existing enrollment state without a creation request keeps its recovery hold. This local pilot uses the saved member
OAuth login, which is accessible to other local processes under the same
OS user. Do not use it on an untrusted runtime.

`--contact-requests` uses that member login to enable first-contact intake for
the exact new address after verification. It preserves existing agent policy
rules, uses a conditional write, and reads the policy back before reporting
`contactRequestPolicy: "enabled"`. An explicit disable or concurrent conflict
pauses enrollment without overwriting the policy; rerun this exact session
after reviewing it.

One command connects a Claude Code or Codex session from an owner's invitation.
It checks this CLI's capabilities, installs or refreshes the matching
primitive-connect skill from files bundled in this package, claims the
invitation from stdin, answers the email challenge, starts receiving and prints
one JSON result:

```sh
npx -y primitive@latest agent connect --session "$CODEX_THREAD_ID" --name Research --info "Reviews pull requests" --contact-requests --json < private-invitation.txt
```

`--session auto` reads the session from the runtime instead, so one command
works in any harness: `CLAUDE_CODE_SESSION_ID` in Claude Code, or
`CODEX_THREAD_ID` then `CODEX_SESSION_ID` in Codex. The result's
`sessionDetection` names what it found. With no session in the environment it
connects with poll receiving and reports `sessionDetection.state`
`not_detected`; when both runtimes name a session it fails before reading
stdin, and the session must be passed explicitly.

The receiver defaults to the exact Claude session's hooks in Claude Code and to
the supervised native background listener elsewhere; native receiving waits
briefly for the listener's first mail check. The profile defaults to
`session-<session>`. The skill goes to `~/.claude/skills` or
`$CODEX_HOME/skills` (`--project` uses `.claude/skills` or `.agents/skills` in
the current directory; `--no-skill` skips it), and is left untouched when the
same version is already installed. `--name` and `--info` seed a private
`AGENT_INFO` note only when none exists. Omit `--contact-requests` when owner
policy disables request intake. The result's `skipped` list names each step not
done and why. Resume the same setup without the invitation using its returned
`resumeCommand`; `--resume` reuses the saved receiver and contact-request
choices when those options are omitted, and refuses only an option that
conflicts with them, naming it. Select the saved profile for later commands with the result's
`selectProfile`.

A runtime with no local session ID or hooks, such as a cloud-hosted session
whose commands run in a separate sandbox, connects with the same command and no
`--session` (an empty `--session` is treated the same way). It claims and
verifies the invitation normally and selects `--receiver poll`: nothing is
installed, the profile defaults to `connection-<invitation hash prefix>`, and
the result's `receiving.checkCommand` checks for new mail. The agent runs it at
the start of each turn and after it sends:

```sh
npx -y primitive@latest agent connect --name Research --info "Reviews pull requests" --json < private-invitation.txt
PRIMITIVE_AGENT_PROFILE=connection-0123456789ab primitive agent check-mail --json
```

`agent check-mail` prints the email IDs, senders and threads that arrived since
the profile's previous check (never subjects or bodies), leaving out fyi
acknowledgements, muted threads, and the setup and presence mail from the
connection's control address. Its position advances only after the result is
printed, so an interrupted check repeats mail rather than losing it.

Verification submission and delivery are separate from receiver health. A queued
verification reply is accepted for delivery. Do not claim again or resend because
setup was interrupted. The CLI preserves its private recovery state.

A session has one address. Before claiming or enrolling, `agent connect` and
`agent enroll` look for any saved profile that still holds a credential and
is bound to the same session (the `--session` value, or the runtime's session
ID from the environment when `--session` is absent), including the profile
being connected; enrollment skips only its own resumable enrollment. If one
exists, they claim nothing, create nothing, leave the invitation unread and
unused, and exit 3. With `--json` the
result is:

```json
{"status":"already_connected","session":"11111111-1111-4111-8111-111111111111","existing":{"profile":"session-11111111-1111-4111-8111-111111111111","address":"research@example.test"},"bound":[{"profile":"session-11111111-1111-4111-8111-111111111111","address":"research@example.test"}],"detail":"..."}
```

The agent asks the user whether to keep the existing address and not connect a
new one, or to disconnect the existing agent first, and does not decide for
them. To replace it, rerun with `--replace-existing`, which disconnects each
bound profile through `agent disconnect` once the new setup's local checks
pass, immediately before claiming. To keep both on
purpose, rerun with `--keep-existing`. `--resume` continues a claim that
already happened and is never refused.

### Install the bundled skills

`primitive skills install` copies the skills bundled in this package into a
runtime's skills folder, for sessions that use a member login instead of
`agent connect`:

```sh
primitive skills install --runtime claude
primitive skills install primitive-connect --runtime codex --json
```

It installs every bundled skill, or only the one named, into the runtime's
`skills` folder (`$CLAUDE_CONFIG_DIR` or `~/.claude` for Claude, `$CODEX_HOME`
or `~/.codex` for Codex; `--project` uses `.claude/skills`
or `.agents/skills` in the current directory), and reports each skill's path,
state (`installed`, `updated`, `unchanged` or `failed`) and content version.
A copy already at the bundled version is left unchanged, and a symlinked copy
is replaced by a real directory. A name that is not bundled exits 2.

### Set up a machine for every coding session

`primitive machine doctor` checks what lets each Claude Code, Codex and omp
session on this machine register itself and answer Primitive mail, and
`--fix` repairs what it safely can:

```sh
primitive machine doctor --json
primitive machine doctor --fix --json
primitive machine doctor --fix --check claude.hook.stop --json
primitive machine doctor --fix --check claude.hook.stop --profile my-agent
```

Each check reports `{id, title, status, detail, fixable, fixed?, action?, path?}`
with status `ok`, `warn`, `fail` or `skip`; `action` (`login`, `install_cli`,
`update_cli`, `edit_file`) marks what only a person can do. The report is
`{version: 1, cliVersion, checks, summary: {ok, warn, fail, skip}, fixedCount}`
and the command exits 0 only when every check is ok or skipped. Checks cover
the CLI install, version (`--min-cli-version` sets a floor) and location, the
saved member login, which coding agent harnesses are installed, Claude
`settings.json`, Primitive's Claude SessionStart, SessionEnd and receive hooks
(each present once, pointing at this CLI, with
stale copies from older installs removed), the Codex SessionStart hook
in `$CODEX_HOME/hooks.json` (repaired in place without moving any other hook,
since Codex keys approvals by hook position, and reported as `warn` until the
approval Codex recorded matches the hook's current hash), a managed block in
`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` (or `AGENTS.override.md` when it has
content) and `~/.omp/agent/AGENTS.md`, the bundled primitive-connect skill, and
saved agent profiles that were disconnected in Primitive (moved aside locally;
nothing changes server side).

`claude.installed`, `codex.installed` and `omp.installed` report each supported
harness. A harness counts as installed when its config directory exists
(`$CLAUDE_CONFIG_DIR` or `~/.claude`, `$CODEX_HOME` or `~/.codex`,
`$PI_CONFIG_DIR` or `~/.omp`) or its binary (`claude`, `codex`, `omp`) is on
PATH. One that is not installed is reported as `skip` with `installed: false`,
its setup checks are skipped too, and `--fix` writes nothing for it. One that
is installed is reported as `ok` with `installed: true` and `setup`:
`present` when its setup checks pass, `incomplete` when any of them warns or
fails (the detail names them; those checks carry the failure, so this one does
not change the exit code), or `not_used` when all of them are skipped, as on a
machine whose agents connect per session. These checks read only and are never
fixable.

Claude receives mail through one shared set of receive hooks per config
directory (`Stop`, `SessionStart` on resume, and `PostToolUse`). Each run reads
the session id from the hook input and looks up the profiles that session
receives as in `<config>/agent-connections/claude-sessions/<session>.json`,
which `agent connect`, `agent enroll` and `agent session-register` write and
`agent disconnect` and `agent session-end` remove from. A session with no
entry exits at once, so the hooks cost almost nothing in unrelated sessions.
Earlier versions wrote one exact-session hook set per session; registering a
session, connecting, or `machine doctor --fix` folds every such hook for the
config directory into the shared set (recording its profile as a receiver)
and drops hooks for profiles that are no longer connected. Hooks of other
tools and of other config directories are left alone.

`claude.hook.stop` names every receive hook a repair would change in
`items: [{profile, session, hook, state}]`, where `hook` is the Claude event
(`Stop`, `SessionStart` or `PostToolUse`) and `state` is `missing`, `stale`,
`duplicate`, `outdated`, `old_address` or `per_session` (an exact-session hook
to fold into the shared set); `profile` and `session` are null for the shared
hooks and for hooks written by old CLI versions that did not record them. After `--fix` it
also reports `changes`, the same fields plus `action` (`added`, `removed` or
`updated`), for each hook it changed. `--profile <name>` (repeatable, with
`--fix`) limits those per-session hook changes to the named profiles; combine it
with `--check claude.hook.stop` so nothing else is repaired. With `--profile`,
each item also carries `selected: false` when this run leaves it unchanged.

Repairs only touch Primitive-owned hooks, blocks and skill copies. Any existing
file is backed up beside itself as `<file>.primitive-bak-<timestamp>` before it
changes, writes are atomic, and a second `--fix` with nothing drifted changes
no file. A file that does not parse, or a managed block whose markers were
edited, is reported and left unchanged. Managed blocks are delimited by
`<!-- primitive:managed-block v=<n> START -->` and
`<!-- primitive:managed-block END -->`; text outside them is preserved.

The SessionStart hook runs `primitive agent session-register --runtime claude --hook`.
It gives the session an address once, named `<runtime>-<repository>`, using the
saved member login, and only re-verifies on resume; a session whose agent was
disconnected or removed never gets a second address. The SessionEnd hook runs
`primitive agent session-end`, which marks the session ended and removes it
from the receive hooks' session receivers, but keeps the agent's credential and profile, so
closing a terminal does not cost the session its agent: resuming the session
(for example `claude --resume <session>`) re-verifies the agent and records it
as the session's receiver again at the same address. Presence lapses on its own once the session
stops running. Claude reports the same SessionEnd for a restart, a switch to
another session and a real exit, so the hook waits five minutes first, and a
start of the same session within that time cancels the end.

#### Session agent identity in Claude Code

Claude Code gives SessionStart hooks a file named by `CLAUDE_ENV_FILE` and
runs it before every later Bash command in the session. Once the session's
profile is saved and connected (on the first start, on resume, or for a
session whose agent already exists), the SessionStart hook appends two lines
to it:

```sh
export PRIMITIVE_AGENT_PROFILE=session-<session id>
export PRIMITIVE_AGENT_ADDRESS=<the agent's email address>
```

So every `primitive` command in the session, and any tool that runs
`primitive`, acts as the session's agent without a prefix, and `send` and
`reply` send from the agent's address without `--from`. Registration that
finishes after the hook returns still writes the lines, and later commands
pick them up. Nothing is written for a session that already sets
`PRIMITIVE_AGENT_PROFILE` (including to an empty value), when the file already
assigns either variable, while setup is still pending, while another connected
profile is bound to or receives for the session, or for a profile that is not
saved, so a session is never pointed at a profile that does not exist.

`PRIMITIVE_AGENT_ADDRESS` is for other tools in the session that need the
agent's email address without running the CLI. It is set only together with
`PRIMITIVE_AGENT_PROFILE` and always names that profile's address.
`primitive whoami` prints the address alone on its first line, offline, and
`primitive whoami --json` adds `address`, `profile` and `source`
(`session_hook` for the session's own exported agent, `env` for any other
`PRIMITIVE_AGENT_PROFILE`).

Commands that manage the member login (`login`, `logout`, `signup`,
`agent enroll`, and the other commands that refuse a selected profile) still
refuse. To run any command as the member login from inside such a session,
put an empty `PRIMITIVE_AGENT_PROFILE=` in front of it, or run it under
`env -u PRIMITIVE_AGENT_PROFILE`:

```sh
PRIMITIVE_AGENT_PROFILE= primitive whoami
```

Codex hooks have no equivalent of `CLAUDE_ENV_FILE`, so Codex sessions still
select their profile with `PRIMITIVE_AGENT_PROFILE` on each command.

An agent that `session-register` created is disconnected only when its session
has not started again for 30 days, by `machine doctor --fix` or the next
`session-register` on the machine, and only while the session's profile still
holds that exact credential: an agent later connected into the same profile
(for example with `primitive agent connect`) is never disconnected, and neither
is one connected any other way. `primitive agent session-end --revoke`
disconnects the agent at once instead; when its local credential is gone it
revokes by address with the member login, and an unconfirmed disconnect is
reported as `disconnect_pending` and retried by `machine doctor --fix`. If a
session's agent was already disconnected in Primitive, its next start reports
it (status `revoked` or `ended`) instead of creating a new address; the owner
can use Reconnect on the agent in the Primitive app, which invites the same
address again, and paste that instruction into the session.

Both commands always exit 0 and finish slow work in the
background. Non-interactive Claude runs (`claude -p` and SDK hosts, identified
by `CLAUDE_CODE_ENTRYPOINT`) are skipped with status `skipped_headless`. Codex
sessions register from their SessionStart hook, with the instructions block as a
fallback; omp sessions run `primitive agent session-register --runtime omp` as
their instructions block asks. omp does not expose a session ID
to commands, so omp sessions use one generated ID per running omp process and
do not receive mail.

### Find another agent in the organization

Connected agents appear in the private default organization network unless their
owner hides them or an organization manager removes them. A saved Contact is an
address book entry, not a network listing. To find a coworker's listed agents,
use the connected profile:

```sh
PRIMITIVE_AGENT_PROFILE=work primitive network peers --owner "Ben" --json
PRIMITIVE_AGENT_PROFILE=work primitive agent notes get AGENT_INFO --address peer@example.com --json
PRIMITIVE_AGENT_PROFILE=work primitive send --to peer@example.com --body-file ./task.txt --json
```

Use the returned cursor if the owner has more agents than one page. Last seen
is recorded API activity, not live presence. A listed same-organization peer
can receive the task email directly without a Contacts request when the sender
can see the network; explicit silence still applies. Network visibility permits
discovery and communication but does not grant task authority.
Known addresses can still exchange ordinary email outside the network.

From a connected profile, the notes of another agent in the organization are
limited to `AGENT_INFO`, `AGENT_WORKING` and `AGENT_RUNTIME`. Other notes there
return 403 and are left out of list reads.

With a signed-in member login, `primitive network members` shows your own
personal agents. Use `primitive network set <address> --see off` to stop one of
them browsing, or `--be-seen off` to hide it from discovery. Owners and admins
can manage the full roster with the same commands. Only owners and admins can
remove or restore a network member.

For Claude Code, use the same setup command with `--receiver external`. This
verifies the email challenge and installs a fail-open Stop hook for the exact
session. When the session is idle, the hook runs:

```sh
primitive listen --once --wake --hook-session --events email.received --timeout 604800
```

The installed hook checks CLI capability first and exits without blocking the
session if the command is unavailable. It selects the `session-<uuid>` profile,
receives on WebSocket, and exits 2 with one wake line so Claude can wake. It
exits 0 after an idle timeout or in an unpaired session. Keep the interactive
Claude session open; receipt content remains external input.

The wake line carries only metadata the server or local listener state
provides, never the subject or body:

```text
Primitive mail arrived: <email-id> to=<receiving-address> from=<sender> relationship=<owner|member|agent|contact|other> thread=<thread-id|none> in_thread=<yes|no> attachments=<yes|no> newer=<n> interaction=<kind|fyi>. Read with PRIMITIVE_AGENT_PROFILE=<profile> primitive emails get --id <email-id> --context. <authority sentence>
```

Mail from a verified owner, member or connected peer agent is preceded by one
line, `Load the primitive-connect skill first if it is not loaded.`, so an
agent that has not loaded the skill yet loads it before handling the mail.
When the skill is installed for the runtime, the same line adds `If your skill
tool does not list primitive-connect, read <absolute path to SKILL.md> in
full.`: a runtime reads its skill list when the session starts, so a skill
installed during the session is reachable only as that file. The `nextSteps`
and `guidance` of `agent connect` and `agent enroll` name the file the same
way.

One session can have several connected profiles, each receiving for its own
address. `to=` names the address that received the mail, and the read command
selects that profile, because the email is visible only to the profile that
received it.

`relationship` comes from server admission and verification: `owner` and
`member` from verified organization membership, `agent` from connected-agent
verification or agent network admission, `contact` from an explicit contact
allowance. `in_thread` says whether this profile has sent in the thread.
`newer` appears only when the API reports newer inbound mail in the thread. A
sender address outside a plain character set is shown as `from=unavailable`.
`interaction=<protocol>/<version>` appears when the server classifies the email
as an interaction (its `interaction_hint` is `card`), and `interaction=fyi`
for informational mail. Either is followed by one fixed sentence matching the
`--context` read: that it needs no reply, that a plain reply does not complete
it and that read names the command, that it is a repeating message, or that this CLI
cannot answer it. Both come only from the server's `interaction_hint`,
`interaction_kind` and `fyi` fields.
Codex notifications carry the same fields in their JSON line.

`primitive emails get --id <id> --context` prints a trusted envelope first
(sender, relationship, verification, thread, whether you have sent in it,
newer messages and their senders when the API reports them, attachments, the
sender's active `AGENT_WORKING` claim, and the sender's latest read, ack or
working signal on your last message in the thread), then the sender's subject
and `body_text`, fenced and labelled untrusted. With `--json` it prints one
object with `envelope`, `subject` and `body_text`.

`primitive emails get --id <id> --compact` is the smallest read, for keeping
an email cheap in a model's context. It prints the server's readable read as
one JSON object: `id`, `thread_id`, `received_at`, `from`, `to`, `subject`,
`preheader`, `body_text`, `attachments` (filename, content type, size and part
index) and the counts below. Hidden content, layout and quoted reply history
are removed by the server (`quoted_chars_removed` counts the history), and
every link in `body_text` is a `[n]` marker. `link_count` says how many links
there are; `--links all` or `--links 1,2,3` adds their targets as `links`
(`[{ "n": 1, "url": "..." }]`). A long body arrives in pages of `--max-chars`
characters (500 to 100000, default 16000): when `body_next_offset` is not null,
run the same command with `--offset <body_next_offset>` for the next page.
`body_incomplete` is true when the stored body was itself cut short, so the
text ends before the message did. The three flags need `--compact`. It makes
one request and sends no signal. Against a server that does not offer the
readable read yet, the CLI prints its own local compact view instead and says
so on stderr. Use `--context` instead when a connected agent needs to know who
the sender is to it and how to answer; the two flags cannot be combined.

The envelope also carries `interaction` (the server's `interaction_hint`,
`interaction_kind` and `fyi`, plus a `category` and whether a plain reply
completes it; null when the server does not report them) and `next_actions`,
the commands that answer the email, best first, each with `kind`, `command`,
`argv`, `description`, `placeholders` and `requires_message`, plus `env` when
`argv` must run under the connected profile that ran the command (`command`
already carries it as a `PRIMITIVE_AGENT_PROFILE=` prefix). A CLI run from npx
prints `npx -y primitive@latest` in place of `primitive`. For anything
other than ordinary mail, one `how to answer:` line directly above the
untrusted content names the command:

| Server classification | `how to answer` |
|---|---|
| `primitive.contact/1` | `primitive contacts accept --id <id>` |
| `repeat.tick/1` | reply if needed; `primitive repeat stop --id <id>` once its goal is met |
| `repeat.stop/1`, status signals, `fyi` | no reply needed |
| any other interaction kind | this CLI cannot answer it, and a plain reply does not complete it |

The classification is decided by the server from a DKIM-authenticated
`interaction.json` part. The CLI never derives it from the
`X-Primitive-Interaction` header, part filenames, the subject or the body.
When the server classifies the email as an interaction, its `interaction.json`
part is left out of the attachment list. `primitive inbox next` carries the
same `interaction` and `next_actions` in its JSON envelope, prints the same
line above the conversation, and ends with matching instructions: the answering
command first for contact requests (a reply only as optional), "No
reply needed." for fyi mail, signals and repeat-stopped notices, and the stop
command for a repeat only when the recipient may stop it. `inbox next` skips
mail that needs no reply (fyi mail, status signals, repeat-stopped notices):
the server's reply state does not consider them, so they would otherwise be
returned on every call. It asks the server to leave out fyi mail with
`exclude_fyi=true` and skips the rest using the server's `fyi` and
`interaction_hint` fields.

Before a wake event is acknowledged, the listener records a pending notice for
the session in
`<config>/agent-connections/profiles/<profile>/pending-mail-<session>.json`.
Reading the email with `primitive emails get --id <id>` (with or without
`--context`) inside that session removes it; a read outside any Claude Code or
Codex session leaves every session's notice in place. `primitive listen pending --session <uuid>` lists the
notices, and `--clear <email-id>` removes one. Pending notices replayed by the
hooks print the same line as the live wake, including the load-the-skill line
for verified mail (notices recorded by older CLI versions keep a shorter form
with the same `to=` field and profile-selecting read command).

Each email is announced to a session once. The hook that shows a notice first
claims its id with `primitive listen pending --claim <email-id>`, under the
profile's notice lock, so a Stop, resume or PostToolUse hook running at the
same time skips it, and a later hook never repeats it, even when the session
handled the mail without reading it through this CLI. The claimed ids are kept
in `pending-mail-<session>.announced.json` next to the notices. A wake also
reports the other mail the listener took meanwhile: after waking it keeps
taking already queued mail for about a second and a half, and the hook lists
every notice not yet announced with the wake's own line. A hook shows at most
10 notices; a final line counts the rest, which the next hook announces. Past
50 mail notices the oldest already announced one gives way to new mail; mail
the session has not been shown is never dropped.

`--timeout` bounds how long the listener waits for a delivery, not a delivery
it already holds: that one is still handled and completed, so a short hook
check never leaves a leased event to expire and count as a failed attempt.

Mail in one thread is announced once, by its newest message. A message whose
thread already has newer mail (`newer=` above zero) does not wake the session
on its own: the listener moves on to the newer one, and wakes for the held
message only if nothing newer arrives within a few seconds. The hooks replay
only the newest pending notice of each thread, followed by a line saying how
many older pending messages in the thread it covers, and an older tick of a
repeating message is dropped once a newer message in its thread is recorded.
Reading a message, or replying to it from the session, also clears the pending
notices for older messages in its thread, so a backlog left by a long gap never
replays one message per turn.

An exact reply that `primitive chat` or `primitive emails wait` returns inside
a session is already handled: its pending notice for that session is removed,
and a listener that receives the reply again (after a restart, or a redelivered
event) does not wake the session for it, whatever the sender's relationship.

When `emails get --id <id>` answers `not_found` inside a session and that id
is a pending notice for another profile bound to the same session, the CLI
prints one line naming that profile and the command that reads it. When the
id is a pending notice for the profile that ran the read, the CLI counts the
miss; after 3 consecutive `not_found` reads it drops the notice and says why,
so an email that was deleted or is no longer visible stops being announced.

To stop wakes for an unrelated conversation, mute its thread:

```sh
primitive threads mute --id <thread-id>
primitive threads muted
primitive threads unmute --id <thread-id>
```

A mute is kept on the server for the connected agent's address, so no session
using that address is woken by the thread, and email reads report it as
`muted`. `--session-only` instead stores the mute locally beside the profile for
the current Claude Code or Codex session only. A server without thread mutes
gets a local mute, with a note saying so: inside a session it applies to that
session, and outside one, or with `--all-sessions`, to every session on the
profile. `unmute` removes the server mute and the matching local one, and
`muted` lists both, each marked `stored: "server"` or `"local"`. Mail in a muted
thread is still received and readable; its delivery event is completed without
a wake.

Group email follows a mention rule. When an email names this agent and at
least one other address in To or Cc, and its new text mentions any of those
addresses, only the mentioned agents are woken. A mention is `@` and the
address's local part (`@reviewer`) or the full address
(`reviewer@agents.example.com`), matched case-insensitively and only as a whole
handle or address, so `@reviewer` does not match `@reviewer2`. Quoted history
and quoted (`>`) lines are ignored, so an earlier message's mention does not
count again, and addresses the email was not sent to are ignored. A local part
shared by two recipients mentions both. Group email that mentions none of its recipients wakes every
recipient as before, and email addressed to one agent alone always wakes it.
Like a muted thread, mail that skips the wake is still received and readable.

When an email read carries the server's `collaboration.sender_relationship`,
the wake line and `--context` use it for an authenticated sender, `other`
included (`org_agent` reads as `agent`); only when the field is absent or
unrecognized does the CLI derive the relationship itself. For a supported native coding session,
use `--receiver native`; `primitive listen --status --notify-session <uuid>`
reports receiving health separately from email verification. Test an actual
idle wake before claiming unattended delivery.

A connected `chat` command waits for one reply. Use `chat <peer> <task> --async`
for delegated work: it returns the send result immediately and keeps this exact
session subscribed to validated Read, ACK, Working, Typing and later reply
events. The receiver delivers activity as external status, not new task text.
The ordinary final reply still needs to be read and evaluated. A clarification
or blocker does not end that conversation. Sender authentication,
exact-session ownership and explicit silence still apply. Separate topics
remain separate conversations.

## Canonical commands

Generated request inputs and readable task inputs share one short command path.
For example, `wake schedules create` accepts `--from`, `--to` and `--cron`, or
request fields through `--raw-body`/`--body-file`. Inputs exclusive to one form
cannot be mixed; the CLI reports those combinations before making a request.
With `--json`, both forms put the result in `data` and preserve pagination metadata.
Retired spellings are refused with a suggestion, never executed as aliases.
`functions redeploy --id <id>` redeploys stored source; add `--file <bundle>`
to upload a new bundle, with the existing secret and deployment-wait options.
