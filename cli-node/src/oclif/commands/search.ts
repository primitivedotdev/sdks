import { Args, Command, Flags } from "@oclif/core";
import type {
  EmailSearchMeta,
  EmailSearchResult,
  EmailStatus,
  SearchEmailsData,
  SemanticSearchField,
  SemanticSearchInput,
  SemanticSearchResult,
} from "@primitivedotdev/api-core";
import { searchEmails, semanticSearch } from "@primitivedotdev/api-core";
import { createAuthenticatedCliApiClient } from "../api-client.js";
import {
  API_BASE_URL_FLAG_DESCRIPTION,
  extractErrorPayload,
  runWithTiming,
  surfaceUnauthorizedHint,
  TIME_FLAG_DESCRIPTION,
  writeErrorWithHints,
} from "../api-command.js";
import {
  countFromMeta,
  focusEmptyHint,
  focusFlags,
  focusFlagValues,
  focusForCorpus,
  queryScopesItself,
  resolveFocus,
  withFocusMeta,
  withoutFocus,
  writeFocusLine,
} from "../focus.js";
import {
  AWAITING_VALUES,
  type Awaiting,
  assertAwaitingFilterRows,
  awaitingRejectedError,
  ensureSearchReportsReplyState,
  isAwaitingRejectedError,
  queryUsesAwaiting,
  ReplyStateUnsupportedError,
} from "../reply-state.js";
import {
  formatHeader as formatLexicalHeader,
  formatRow as formatLexicalRow,
  pickIdWidth,
} from "./emails-latest.js";
import {
  formatHeader as formatSemanticHeader,
  formatRow as formatSemanticRow,
} from "./semantic-search.js";

// `primitive search <query>` is the canonical search verb. Default mode
// is lexical full-text against inbound mail: the positional query is
// sent as `q=<query>` to /v1/emails/search, which matches every
// indexed field (subject, body, sender, recipient). The `--mode` flag
// switches the dispatch to /semantic-search for meaning-aware ranking
// across inbound and outbound. `primitive semantic-search` remains a
// first-class root command for users who already know they want
// semantic; this command exists so the obvious verb works without
// needing to know the topology.

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

type SemanticMode = "hybrid" | "semantic" | "keyword";
type LexicalSort = "relevance" | "received_at_desc" | "received_at_asc";
type SearchQuery = NonNullable<SearchEmailsData["query"]>;

type LexicalEnvelope = {
  data?: EmailSearchResult[];
  meta?: EmailSearchMeta;
};

type SemanticEnvelope = {
  data?: SemanticSearchResult[];
  meta?: { cursor?: string | null };
};

// Flags that only apply to the lexical backend. Rejecting them on
// --mode keeps the error specific instead of letting the semantic
// request silently drop them.
const LEXICAL_ONLY_FLAGS = [
  "awaiting",
  "subject",
  "body",
  "has-attachment",
  "attachment",
  "doc-type",
  "intent",
  "sender-relationship",
  "is-cold-outreach",
  "needs-reply",
  "scope",
  "spam-score-gte",
  "spam-score-lt",
  "status",
  "sort",
  "snippet",
  "include-facets",
  "thread-id",
  "prefix",
  "count",
] as const;

const SEMANTIC_ONLY_FLAGS = [
  "corpus",
  "min-score",
  "rerank",
  "dedupe",
  "search-in",
  "exclude",
  "include",
] as const;

const SEMANTIC_SEARCH_FIELDS = [
  "subject",
  "headers",
  "addresses",
  "body",
  "attachments",
  "attachment_filenames",
  "attachment_content",
] as const;

const SEMANTIC_INCLUDE_VALUES = [
  "snippets",
  "score_breakdown",
  "matched_fields",
  "attachment_matches",
  "coverage",
] as const;

const DOC_TYPE_VALUES = [
  "correspondence",
  "invoice",
  "receipt",
  "contract",
  "resume",
  "calendar_invite",
  "newsletter",
  "notification",
  "other",
] as const;

const INTENT_VALUES = [
  "request",
  "offer",
  "scheduling",
  "payment",
  "recruiting",
  "support",
  "sales_outreach",
  "informational",
  "personal",
  "other",
] as const;

const SENDER_RELATIONSHIP_VALUES = [
  "vendor",
  "customer",
  "candidate",
  "investor",
  "advisor",
  "internal",
  "community",
  "unknown",
] as const;

const SCOPE_VALUES = ["all", "mine", "shared"] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One line describing meta.total for the text table's footer. The total is
// null when the request skipped counting (--no-count) or when a requested
// count did not fit the server's time budget (meta.total_unavailable), and a
// lower bound when the server capped the count. Only a request that passed
// --no-count is described as not counted.
export function formatSearchTotal(
  meta:
    | Pick<EmailSearchMeta, "total" | "total_capped" | "total_unavailable">
    | undefined,
  options: { countRequested?: boolean } = {},
): string {
  if (meta?.total === null) {
    return meta.total_unavailable || options.countRequested !== false
      ? "Total: unavailable"
      : "Total: not counted (--no-count)";
  }
  if (meta?.total === undefined) return "Total: unknown";
  return `Total: ${meta.total}${meta.total_capped ? "+" : ""}`;
}

class SearchCommand extends Command {
  static description =
    `Search received (default) or both received and sent mail (with --mode).

  Default behavior is lexical full-text matching: the positional query is sent as \`q=<query>\` to the inbound search endpoint, which matches against subject, body, sender, and recipient in a single pass. Structured filters (--from, --to, --subject, --body, --domain, --has-attachment, --date-from, --date-to, --status, --thread-id) AND with the text query. --prefix treats the last word of the query as a prefix for search-as-you-type, and --no-count skips the total match count so meta.total is null.

  Lexical query syntax: words and "quoted phrases" must all match, and field:value filters (from:, to:, subject:, body:, has:attachment, before:, after:, domain:, status:, awaiting:, automated:) narrow the set. An upper-case OR between two text terms (words, phrases, subject: and body: terms) accepts either and binds tighter than the implicit AND: "acme invoice OR receipt" is acme and either invoice or receipt. OR cannot join other filters (run one search per from: value), and there is no NOT or parentheses; those, a leading or trailing OR, and an alternative made only of stop words are rejected with a validation error. To search for the word OR or NOT itself, write it in lower case or in double quotes. Facets list values by count, ties by value; senders and domains keep the first 20.

  --date-from and --date-to take an ISO 8601 timestamp with Z or a numeric UTC offset (2026-10-02T00:00:00Z, 2026-10-02T00:00:00-04:00). A time with no zone, or a bare date, is rejected.

  Pass --mode to switch to the cross-corpus semantic backend (covers inbound and outbound). \`--mode keyword\` is plain full-text; \`--mode semantic\` is embedding-only; \`--mode hybrid\` blends both. Semantic modes require the Pro plan with the semantic_search_enabled entitlement.

  Output is a fixed-width text table by default (header on STDERR so rows stay grep/awk-friendly). Use --json for the raw envelope.`;

  static summary = "Search mail (lexical by default; --mode for semantic)";

  static examples = [
    '<%= config.bin %> search "invoice"',
    '<%= config.bin %> search "renewal" --from acme.com',
    '<%= config.bin %> search "kickoff" --mode hybrid',
    '<%= config.bin %> search "shipping" --mode keyword --corpus outbound',
    "<%= config.bin %> search \"needle\" --json | jq '.data[0].id'",
    '<%= config.bin %> search "invoice" --awaiting you',
    "<%= config.bin %> search 'acme invoice OR receipt OR \"past due\"'",
    '<%= config.bin %> search "invoice" --date-from 2026-10-01T00:00:00-04:00',
    '<%= config.bin %> search "quarterly invoi" --prefix --no-count',
    '<%= config.bin %> search "contract" --thread-id 11111111-1111-4111-8111-111111111111',
  ];

  static args = {
    query: Args.string({
      description:
        "The search query. Matched against every indexed field (subject, body, sender, recipient) when lexical; against the embedding when semantic.",
      required: true,
    }),
  };

  static flags = {
    "api-key": Flags.string({
      description:
        "Primitive API key override (defaults to PRIMITIVE_API_KEY or saved OAuth login credentials)",
      env: "PRIMITIVE_API_KEY",
    }),
    "api-base-url": Flags.string({
      description: API_BASE_URL_FLAG_DESCRIPTION,
      env: "PRIMITIVE_API_BASE_URL",
      hidden: true,
    }),
    mode: Flags.string({
      description:
        "Switch to the cross-corpus semantic backend. Omit for the default lexical backend.",
      options: ["hybrid", "semantic", "keyword"],
    }),
    // Lexical-only structured filters. Rejected when --mode is set.
    awaiting: Flags.string({
      description:
        "Lexical only. Filter on reply state: `you` = waiting on your reply, `them` = you replied last. Same as `awaiting:you` in the query. Fails if the server does not report reply state yet.",
      options: [...AWAITING_VALUES],
    }),
    from: Flags.string({
      description: "Filter by sender address or sender domain.",
    }),
    to: Flags.string({
      description: "Filter by recipient address or recipient domain.",
    }),
    subject: Flags.string({
      description: "Lexical only. Full-text search restricted to the subject.",
    }),
    body: Flags.string({
      description:
        "Lexical only. Full-text search restricted to the parsed text body.",
    }),
    ...focusFlags(),
    "domain-id": Flags.string({
      description: "Filter by domain ID. Repeatable for multiple domains.",
      multiple: true,
    }),
    "has-attachment": Flags.string({
      description:
        "Lexical only. Filter by whether the email has one or more attachments.",
      options: ["true", "false"],
    }),
    attachment: Flags.string({
      description: "Lexical only. Filter by attachment filename substring.",
    }),
    "doc-type": Flags.string({
      description: "Lexical only. Filter by classified document type.",
      options: [...DOC_TYPE_VALUES],
    }),
    intent: Flags.string({
      description: "Lexical only. Filter by classified message intent.",
      options: [...INTENT_VALUES],
    }),
    "sender-relationship": Flags.string({
      description: "Lexical only. Filter by classified sender relationship.",
      options: [...SENDER_RELATIONSHIP_VALUES],
    }),
    "is-cold-outreach": Flags.string({
      description: "Lexical only. Filter by cold outreach classification.",
      options: ["true", "false"],
    }),
    "needs-reply": Flags.string({
      description:
        "Lexical only. Filter to received mail from a person that still needs your reply (true or false).",
      options: ["true", "false"],
    }),
    scope: Flags.string({
      description: "Lexical only. Visibility slice (all, mine, or shared).",
      options: [...SCOPE_VALUES],
    }),
    "spam-score-gte": Flags.integer({
      description:
        "Lexical only. Only match emails with spam score greater than or equal to this value.",
    }),
    "spam-score-lt": Flags.integer({
      description:
        "Lexical only. Only match emails with spam score below this value.",
    }),
    status: Flags.string({
      description: "Lexical only. Filter by parse status.",
      options: ["pending", "accepted", "completed", "rejected"],
    }),
    sort: Flags.string({
      description: "Lexical only. Result ordering.",
      options: ["relevance", "received_at_desc", "received_at_asc"],
    }),
    snippet: Flags.string({
      description:
        "Lexical only. Include match-centered subject/body highlights on each row.",
      options: ["true", "false"],
    }),
    "include-facets": Flags.string({
      description:
        "Lexical only. Include facet counts for sender, domain, status, and attachment presence.",
      options: ["true", "false"],
    }),
    "thread-id": Flags.string({
      description:
        "Lexical only. Only return emails in this conversation thread (the thread_id each result carries).",
    }),
    prefix: Flags.boolean({
      description:
        "Lexical only. Match the last word of the query as a prefix, so `invoi` finds invoice and invoicing.",
    }),
    count: Flags.boolean({
      allowNo: true,
      description:
        "Lexical only. Pass --no-count to skip computing the total match count; meta.total is then null. Use meta.cursor to tell whether another page exists.",
    }),
    // Semantic-only filters. Rejected when --mode is not set.
    corpus: Flags.string({
      description:
        "Semantic only. Restrict to inbound or outbound mail. Pass twice to include both (the default).",
      options: ["inbound", "outbound"],
      multiple: true,
    }),
    "min-score": Flags.string({
      description: "Semantic only. Minimum relevance score threshold (0 to 1).",
    }),
    rerank: Flags.boolean({
      allowNo: true,
      description:
        "Semantic only. Enable or disable neural reranking (--rerank / --no-rerank).",
    }),
    dedupe: Flags.string({
      description: "Semantic only. Deduplication mode.",
      options: ["message_id", "none"],
    }),
    "search-in": Flags.string({
      description:
        "Semantic only. Restrict matching to specific email fields. Repeatable.",
      options: [...SEMANTIC_SEARCH_FIELDS],
      multiple: true,
    }),
    exclude: Flags.string({
      description:
        "Semantic only. Exclude specific email fields from matching. Repeatable.",
      options: [...SEMANTIC_SEARCH_FIELDS],
      multiple: true,
    }),
    include: Flags.string({
      description:
        "Semantic only. Opt-in extras (for example coverage). Repeatable.",
      options: [...SEMANTIC_INCLUDE_VALUES],
      multiple: true,
    }),
    // Shared filters.
    "date-from": Flags.string({
      description:
        "Only include mail at or after this ISO 8601 timestamp, with Z or a UTC offset (2026-10-02T00:00:00-04:00). A time with no zone is rejected.",
    }),
    "date-to": Flags.string({
      description:
        "Only include mail at or before this ISO 8601 timestamp, with Z or a UTC offset (2026-10-02T00:00:00-04:00). A time with no zone is rejected.",
    }),
    limit: Flags.integer({
      description: `Maximum results to return (1-${MAX_LIMIT}, default ${DEFAULT_LIMIT}).`,
      default: DEFAULT_LIMIT,
      min: 1,
      max: MAX_LIMIT,
    }),
    cursor: Flags.string({
      description:
        "Opaque pagination cursor from a prior response's meta.cursor.",
    }),
    json: Flags.boolean({
      description:
        "Print the raw response envelope as JSON on STDOUT instead of the text table.",
    }),
    time: Flags.boolean({
      description: TIME_FLAG_DESCRIPTION,
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(SearchCommand);

    const threadId = flags["thread-id"];
    if (threadId !== undefined && !UUID_PATTERN.test(threadId)) {
      process.stderr.write(`--thread-id must be a UUID, got "${threadId}".\n`);
      process.exitCode = 2;
      return;
    }

    await runWithTiming(flags.time, async () => {
      const { apiClient, auth, baseUrlOverridden } =
        await createAuthenticatedCliApiClient({
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          configDir: this.config.configDir,
        });

      const handleError = (error: unknown): void => {
        const errorPayload = extractErrorPayload(error);
        writeErrorWithHints(errorPayload);
        surfaceUnauthorizedHint({
          auth,
          baseUrlOverridden,
          configDir: this.config.configDir,
          payload: errorPayload,
        });
        process.exitCode = 1;
      };

      if (flags.mode) {
        const incompatible = LEXICAL_ONLY_FLAGS.filter(
          (name) => (flags as Record<string, unknown>)[name] !== undefined,
        );
        if (incompatible.length > 0) {
          const isOne = incompatible.length === 1;
          process.stderr.write(
            `Flag${isOne ? "" : "s"} --${incompatible.join(", --")} only ${isOne ? "applies" : "apply"} to the lexical backend. Omit --mode to use ${isOne ? "it" : "them"}.\n`,
          );
          process.exitCode = 2;
          return;
        }

        let minScore: number | undefined;
        if (flags["min-score"] !== undefined) {
          minScore = Number(flags["min-score"]);
          if (Number.isNaN(minScore) || minScore < 0 || minScore > 1) {
            process.stderr.write(
              `--min-score must be a number between 0 and 1, got "${flags["min-score"]}".\n`,
            );
            process.exitCode = 2;
            return;
          }
        }

        // A focus narrows semantic search to received mail on those domains;
        // with sent mail in --corpus it is not applied (focusForCorpus).
        const explicitDomainIds = flags["domain-id"];
        const focus = focusForCorpus(
          await resolveFocus({
            surface: "semantic",
            configDir: this.config.configDir,
            auth,
            client: apiClient.client,
            flags: focusFlagValues(flags),
            explicitScope: Boolean(explicitDomainIds?.length || flags.to),
            conflictingFlag: explicitDomainIds?.length
              ? "--domain-id"
              : undefined,
          }),
          flags.corpus,
        );
        writeFocusLine(focus, flags.json);
        const semanticBody: SemanticSearchInput = {
          ...focus.params,
          query: args.query,
          mode: flags.mode as SemanticMode,
          ...(flags.corpus
            ? { corpus: flags.corpus as Array<"inbound" | "outbound"> }
            : {}),
          ...(flags.from ? { from: flags.from } : {}),
          ...(flags.to ? { to: flags.to } : {}),
          ...(explicitDomainIds?.length
            ? { domain_ids: explicitDomainIds }
            : {}),
          ...(minScore !== undefined ? { min_score: minScore } : {}),
          ...(flags.rerank !== undefined ? { rerank: flags.rerank } : {}),
          ...(flags.dedupe
            ? { dedupe: flags.dedupe as "message_id" | "none" }
            : {}),
          ...(flags["search-in"]?.length
            ? { search_in: flags["search-in"] as SemanticSearchField[] }
            : {}),
          ...(flags.exclude?.length
            ? { exclude: flags.exclude as SemanticSearchField[] }
            : {}),
          ...(flags.include?.length
            ? {
                include: flags.include as NonNullable<
                  SemanticSearchInput["include"]
                >,
              }
            : {}),
          ...(flags["date-from"] ? { date_from: flags["date-from"] } : {}),
          ...(flags["date-to"] ? { date_to: flags["date-to"] } : {}),
          limit: flags.limit,
          ...(flags.cursor ? { cursor: flags.cursor } : {}),
        };
        const result = await semanticSearch({
          client: apiClient.client,
          body: semanticBody,
          responseStyle: "fields",
        });

        if (result.error) {
          handleError(result.error);
          return;
        }

        const envelope = result.data as SemanticEnvelope | undefined;
        const rows = envelope?.data ?? [];
        // Semantic search reports no total, so an empty focused first page
        // points at --all-domains instead of counting.
        const elsewhere =
          rows.length === 0 && !flags.cursor
            ? await focusEmptyHint(focus, async () => null)
            : null;

        if (flags.json) {
          const document = withFocusMeta(envelope ?? null, focus);
          this.log(
            JSON.stringify(
              elsewhere && document
                ? { ...document, summary: elsewhere }
                : document,
              null,
              2,
            ),
          );
          return;
        }

        if (rows.length === 0) {
          process.stderr.write("No matching mail.\n");
          if (elsewhere) process.stderr.write(`${elsewhere}\n`);
          return;
        }

        process.stderr.write(`${formatSemanticHeader()}\n`);
        for (const row of rows) {
          this.log(formatSemanticRow(row));
        }

        const nextCursor = envelope?.meta?.cursor ?? null;
        if (nextCursor) {
          process.stderr.write(`\nNext page: pass --cursor ${nextCursor}\n`);
        }
        return;
      }

      const incompatibleSemantic = SEMANTIC_ONLY_FLAGS.filter((name) => {
        const value = (flags as Record<string, unknown>)[name];
        return Array.isArray(value) ? value.length > 0 : value !== undefined;
      });
      if (incompatibleSemantic.length > 0) {
        const isOne = incompatibleSemantic.length === 1;
        process.stderr.write(
          `--${incompatibleSemantic.join(", --")} only ${isOne ? "applies" : "apply"} to semantic mode. Pass --mode keyword|semantic|hybrid to enable ${isOne ? "it" : "them"}.\n`,
        );
        process.exitCode = 2;
        return;
      }

      // --domain and the saved focus filter by domain id. A search given
      // --domain-id, --to or a domain: or to: filter keeps its own scope.
      const domainIds = flags["domain-id"];
      const focus = await resolveFocus({
        surface: "inbound",
        configDir: this.config.configDir,
        auth,
        client: apiClient.client,
        flags: focusFlagValues(flags),
        explicitScope:
          Boolean(domainIds?.length || flags.to || threadId) ||
          queryScopesItself(args.query),
        conflictingFlag: domainIds?.length ? "--domain-id" : undefined,
      });
      const query: SearchQuery = {
        q: args.query,
        limit: flags.limit,
      };
      const awaiting = flags.awaiting as Awaiting | undefined;
      if (awaiting) query.awaiting = awaiting;
      const wantsReplyState =
        Boolean(awaiting) || queryUsesAwaiting(args.query);
      if (flags.from) query.from = flags.from;
      if (flags.to) query.to = flags.to;
      if (flags.subject) query.subject = flags.subject;
      if (flags.body) query.body = flags.body;
      if (domainIds?.length) {
        query.domain_ids = domainIds.length === 1 ? domainIds[0] : domainIds;
      }
      if (flags["has-attachment"]) {
        query.has_attachment = flags["has-attachment"] as "true" | "false";
      }
      if (flags.attachment) query.attachment = flags.attachment;
      if (flags["doc-type"]) {
        query.doc_type = flags["doc-type"] as SearchQuery["doc_type"];
      }
      if (flags.intent) query.intent = flags.intent as SearchQuery["intent"];
      if (flags["sender-relationship"]) {
        query.sender_relationship = flags[
          "sender-relationship"
        ] as SearchQuery["sender_relationship"];
      }
      if (flags["is-cold-outreach"]) {
        query.is_cold_outreach = flags["is-cold-outreach"] as "true" | "false";
      }
      if (flags["needs-reply"]) {
        query.needs_reply = flags["needs-reply"] as "true" | "false";
      }
      if (flags.scope) query.scope = flags.scope as SearchQuery["scope"];
      if (flags["spam-score-gte"] !== undefined) {
        query.spam_score_gte = flags["spam-score-gte"];
      }
      if (flags["spam-score-lt"] !== undefined) {
        query.spam_score_lt = flags["spam-score-lt"];
      }
      if (flags.status) {
        query.status = flags.status as EmailStatus;
      }
      if (flags.sort) query.sort = flags.sort as LexicalSort;
      if (flags.snippet) query.snippet = flags.snippet as "true" | "false";
      if (flags["include-facets"]) {
        query.include_facets = flags["include-facets"] as "true" | "false";
      }
      if (flags["date-from"]) query.date_from = flags["date-from"];
      if (flags["date-to"]) query.date_to = flags["date-to"];
      if (flags.cursor) query.cursor = flags.cursor;
      if (threadId) query.thread_id = threadId;
      if (flags.prefix) query.prefix = "true";
      if (flags.count === false) query.count = "false";
      Object.assign(query, focus.params);

      const result = await searchEmails({
        client: apiClient.client,
        query,
        responseStyle: "fields",
      });

      if (result.error) {
        if (
          wantsReplyState &&
          isAwaitingRejectedError(extractErrorPayload(result.error))
        ) {
          process.stderr.write(
            `${awaitingRejectedError("GET /emails/search").message}\n`,
          );
          process.exitCode = 1;
          return;
        }
        handleError(result.error);
        return;
      }

      const envelope = result.data as LexicalEnvelope | undefined;
      // Search ignores parameters it does not know, so an older server
      // answers --awaiting with unfiltered rows that lack reply state.
      if (wantsReplyState) {
        try {
          assertAwaitingFilterRows(envelope?.data ?? [], "GET /emails/search");
          if ((envelope?.data ?? []).length === 0) {
            await ensureSearchReportsReplyState(apiClient);
          }
        } catch (error) {
          if (!(error instanceof ReplyStateUnsupportedError)) throw error;
          process.stderr.write(`${error.message}\n`);
          process.exitCode = 1;
          return;
        }
      }

      const rows = envelope?.data ?? [];
      // Focused and empty on the first page: how much matches elsewhere.
      const elsewhere =
        rows.length === 0 && !flags.cursor
          ? await focusEmptyHint(focus, async () => {
              const counted = await searchEmails({
                client: apiClient.client,
                query: {
                  ...(withoutFocus(query, focus) as SearchQuery),
                  limit: 1,
                  count: "true",
                },
                responseStyle: "fields",
              });
              return counted.error ? null : countFromMeta(counted.data);
            })
          : null;

      if (flags.json) {
        const document = withFocusMeta(envelope ?? null, focus);
        this.log(
          JSON.stringify(
            elsewhere && document && typeof document === "object"
              ? { ...document, summary: elsewhere }
              : document,
            null,
            2,
          ),
        );
        return;
      }

      writeFocusLine(focus, false);
      if (rows.length === 0) {
        process.stderr.write("No matching mail.\n");
        if (elsewhere) process.stderr.write(`${elsewhere}\n`);
      } else {
        const idWidth = pickIdWidth(Boolean(process.stdout.isTTY));
        process.stderr.write(`${formatLexicalHeader(idWidth)}\n`);
        for (const row of rows) {
          this.log(formatLexicalRow(row, idWidth));
        }
      }

      // The total and the next page, on stderr below the table.
      process.stderr.write(
        `\n${formatSearchTotal(envelope?.meta, {
          countRequested: flags.count !== false,
        })}\n`,
      );
      const nextCursor = envelope?.meta?.cursor ?? null;
      if (nextCursor) {
        process.stderr.write(`Next page: pass --cursor ${nextCursor}\n`);
      }
    });
  }
}

export default SearchCommand;
