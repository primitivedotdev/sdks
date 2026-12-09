import { Args, Command, Flags } from "@oclif/core";
import type {
  SemanticSearchField,
  SemanticSearchInput,
  SemanticSearchResult,
} from "@primitivedotdev/api-core";
import { semanticSearch } from "@primitivedotdev/api-core";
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
  FOCUS_SERVER_SUPPORT,
  focusEmptyHint,
  focusFlags,
  focusFlagValues,
  focusForCorpus,
  resolveFocus,
  withFocusMeta,
  writeFocusLine,
} from "../focus.js";

// `primitive semantic-search` is the cross-corpus, meaning-aware search
// surface. Distinct from `primitive emails list --search ...`, which is
// keyword-only and inbound-only; this one spans sent + received and can
// rank semantically.
//
// Output mirrors the `emails latest` shape: a fixed-width text table on
// stdout (header on stderr so the rows stay grep/awk-friendly), or the
// raw envelope as JSON with `--json` for piping into jq.

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

const SCORE_WIDTH = 7;
const SOURCE_WIDTH = 4;
const SUBJECT_WIDTH = 40;
const FROM_WIDTH = 26;
const SNIPPET_WIDTH = 60;

export function truncate(value: string, width: number): string {
  if (value.length <= width) return value.padEnd(width);
  return `${value.slice(0, width - 3)}...`;
}

export function sourceLabel(t: SemanticSearchResult["source_type"]): string {
  return t === "inbound_email" ? "in" : "out";
}

export function formatRow(r: SemanticSearchResult): string {
  const score = r.score.toFixed(3).padStart(SCORE_WIDTH);
  const src = sourceLabel(r.source_type).padEnd(SOURCE_WIDTH);
  const subject = truncate(
    (r.subject ?? "").replace(/\s+/g, " "),
    SUBJECT_WIDTH,
  );
  const from = truncate(r.from ?? "", FROM_WIDTH);
  const snippetText = r.snippets[0]?.text ?? "";
  const snippet = truncate(snippetText.replace(/\s+/g, " "), SNIPPET_WIDTH);
  return `${score}  ${src}  ${subject}  ${from}  ${snippet}`;
}

export function formatHeader(): string {
  return `${"SCORE".padStart(SCORE_WIDTH)}  ${"SRC".padEnd(SOURCE_WIDTH)}  ${"SUBJECT".padEnd(SUBJECT_WIDTH)}  ${"FROM".padEnd(FROM_WIDTH)}  EXCERPT`;
}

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

class SemanticSearchCommand extends Command {
  static description = `Search received and sent mail by meaning or keywords.

  Returns ranked rows. Each row carries a relevance score, the fields it
  matched, and a match-centered excerpt. Defaults to hybrid mode (blends
  semantic and keyword signals); use \`--mode keyword\` for plain
  full-text matching and \`--mode semantic\` for embedding-only.

  Requires the Pro plan with the semantic_search_enabled entitlement.`;

  static summary =
    "Semantic / hybrid / keyword search across received and sent mail";

  static examples = [
    '<%= config.bin %> semantic-search "invoice from acme"',
    '<%= config.bin %> semantic-search "shipping update" --mode keyword',
    '<%= config.bin %> semantic-search "kickoff" --corpus inbound --limit 25',
    "<%= config.bin %> semantic-search renewal --json | jq '.data[].id'",
  ];

  static args = {
    query: Args.string({
      description: "The search query.",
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
      description: "Ranking strategy.",
      options: ["hybrid", "semantic", "keyword"],
      default: "hybrid",
    }),
    corpus: Flags.string({
      description:
        "Restrict to inbound or outbound. Pass twice to include both (the default).",
      options: ["inbound", "outbound"],
      multiple: true,
    }),
    from: Flags.string({
      description: "Filter by sender address or sender domain.",
    }),
    to: Flags.string({
      description: "Filter by recipient address or recipient domain.",
    }),
    "domain-id": Flags.string({
      description: "Filter by domain ID. Repeatable for multiple domains.",
      multiple: true,
    }),
    "min-score": Flags.string({
      description: "Minimum relevance score threshold (0 to 1).",
    }),
    rerank: Flags.boolean({
      allowNo: true,
      description:
        "Enable or disable neural reranking (--rerank / --no-rerank).",
    }),
    dedupe: Flags.string({
      description: "Deduplication mode.",
      options: ["message_id", "none"],
    }),
    "search-in": Flags.string({
      description: "Restrict matching to specific email fields. Repeatable.",
      options: [...SEMANTIC_SEARCH_FIELDS],
      multiple: true,
    }),
    exclude: Flags.string({
      description: "Exclude specific email fields from matching. Repeatable.",
      options: [...SEMANTIC_SEARCH_FIELDS],
      multiple: true,
    }),
    include: Flags.string({
      description: "Opt-in extras (for example coverage). Repeatable.",
      options: [...SEMANTIC_INCLUDE_VALUES],
      multiple: true,
    }),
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
    ...focusFlags(FOCUS_SERVER_SUPPORT.semantic === null),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(SemanticSearchCommand);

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

    await runWithTiming(flags.time, async () => {
      const { apiClient, auth, baseUrlOverridden } =
        await createAuthenticatedCliApiClient({
          apiKey: flags["api-key"],
          apiBaseUrl: flags["api-base-url"],
          configDir: this.config.configDir,
        });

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
      const body: SemanticSearchInput = {
        ...focus.params,
        query: args.query,
        mode: flags.mode as "hybrid" | "semantic" | "keyword",
        ...(flags.corpus
          ? { corpus: flags.corpus as Array<"inbound" | "outbound"> }
          : {}),
        ...(flags.from ? { from: flags.from } : {}),
        ...(flags.to ? { to: flags.to } : {}),
        ...(explicitDomainIds?.length ? { domain_ids: explicitDomainIds } : {}),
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
        body,
        responseStyle: "fields",
      });

      if (result.error) {
        const errorPayload = extractErrorPayload(result.error);
        writeErrorWithHints(errorPayload);
        surfaceUnauthorizedHint({
          auth,
          baseUrlOverridden,
          configDir: this.config.configDir,
          payload: errorPayload,
        });
        process.exitCode = 1;
        return;
      }

      const envelope = result.data as
        | {
            data?: SemanticSearchResult[];
            meta?: { cursor?: string | null };
          }
        | undefined;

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

      process.stderr.write(`${formatHeader()}\n`);
      for (const row of rows) {
        this.log(formatRow(row));
      }

      const nextCursor = envelope?.meta?.cursor ?? null;
      if (nextCursor) {
        process.stderr.write(`\nNext page: pass --cursor ${nextCursor}\n`);
      }
    });
  }
}

export default SemanticSearchCommand;
