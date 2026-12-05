import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  extname,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { Errors } from "@oclif/core";
import { CONNECT_SKILL_NAME } from "./connect-skill.js";

export const DEFAULT_LIVE_SKILL_NAME = "primitive";
export const SKILL_META_FILENAME = ".primitive-skill.json";
export const SKILL_ETAG_RE = /^[A-Za-z0-9._-]{1,128}$/;
const MAX_SKILL_BYTES = 2 * 1024 * 1024;
const MAX_META_BYTES = 64 * 1024;
export const SKILL_TARGETS = [
  "claude",
  "codex",
  "antigravity",
  "cursor",
  "openclaw",
  "agents",
] as const;

export type SkillTargetName = (typeof SKILL_TARGETS)[number];
export type SkillTargetSelector = SkillTargetName | "auto" | "all";

export type InstalledSkillMeta = {
  name: string;
  version: string;
  etag: string;
  sha256: string;
  api_base_url: string;
  org_id: string;
  auth_method: string | null;
  installed_at: string;
};

export type ResolvedSkillTarget = {
  target: SkillTargetName | "custom";
  directory: string;
  filePath: string;
  metaPath: string;
  boundary: string;
};

export type InstallSkillTargetResult = {
  state: "installed" | "updated" | "unchanged";
  previousEtag: string | null;
  warning?: string;
};

type Env = Record<string, string | undefined>;

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function validateSkillName(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!SKILL_NAME_RE.test(trimmed)) {
    throw new Errors.CLIError(
      "--name must be 1 to 63 lowercase letters, digits, or hyphens (starting with a letter or digit).",
      { exit: 2 },
    );
  }
  if (trimmed === CONNECT_SKILL_NAME) {
    throw new Errors.CLIError(
      `--name cannot be "${CONNECT_SKILL_NAME}", which is reserved for the bundled connection skill.`,
      { exit: 2 },
    );
  }
  return trimmed;
}

function userHome(env: Env): string {
  return env.HOME?.trim() || homedir();
}

function targetRootDir(
  target: SkillTargetName,
  options: { project: boolean; cwd: string; env: Env },
): string {
  const home = userHome(options.env);
  if (options.project) {
    switch (target) {
      case "claude":
        return join(options.cwd, ".claude", "skills");
      case "cursor":
        return join(options.cwd, ".cursor", "skills");
      case "openclaw":
        return join(options.cwd, "skills");
      case "codex":
      case "antigravity":
      case "agents":
        return join(options.cwd, ".agents", "skills");
    }
  }
  switch (target) {
    case "claude":
      return join(
        resolve(options.env.CLAUDE_CONFIG_DIR || join(home, ".claude")),
        "skills",
      );
    case "codex":
      return join(
        resolve(options.env.CODEX_HOME || join(home, ".codex")),
        "skills",
      );
    case "antigravity":
      return join(home, ".gemini", "config", "skills");
    case "cursor":
      return join(home, ".cursor", "skills");
    case "openclaw":
      return join(home, ".openclaw", "skills");
    case "agents":
      return join(home, ".agents", "skills");
  }
}

export function detectSkillTargets(options: {
  project?: boolean;
  cwd?: string;
  env?: Env;
}): SkillTargetName[] {
  const env = options.env ?? process.env;
  const cwd = resolve(options.cwd ?? process.cwd());
  const home = userHome(env);
  const found: SkillTargetName[] = [];

  if (options.project) {
    found.push("agents");
    if (existsSync(join(cwd, ".claude"))) found.push("claude");
    if (existsSync(join(cwd, ".cursor"))) found.push("cursor");
    return found;
  }

  if (
    env.CLAUDE_CODE_SESSION_ID ||
    existsSync(resolve(env.CLAUDE_CONFIG_DIR || join(home, ".claude")))
  ) {
    found.push("claude");
  }
  if (
    env.CODEX_THREAD_ID ||
    env.CODEX_SESSION_ID ||
    existsSync(resolve(env.CODEX_HOME || join(home, ".codex")))
  ) {
    found.push("codex");
  }
  if (existsSync(join(home, ".gemini", "config"))) {
    found.push("antigravity");
  }
  if (existsSync(join(home, ".cursor"))) {
    found.push("cursor");
  }
  if (existsSync(join(home, ".openclaw"))) {
    found.push("openclaw");
  }
  if (found.length === 0 || existsSync(join(home, ".agents"))) {
    found.push("agents");
  }
  return found;
}

export function parseTargetSelectors(
  rawTargets: readonly string[] | undefined,
): SkillTargetSelector[] {
  if (!rawTargets || rawTargets.length === 0) return ["auto"];
  const valid = new Set<string>([...SKILL_TARGETS, "auto", "all"]);
  const out: SkillTargetSelector[] = [];
  for (const item of rawTargets) {
    for (const part of item.split(",")) {
      const normalized = part.trim().toLowerCase();
      if (!normalized) continue;
      if (!valid.has(normalized)) {
        throw new Errors.CLIError(
          `Unknown --target "${part.trim()}". Use one of: auto, all, ${SKILL_TARGETS.join(", ")}.`,
          { exit: 2 },
        );
      }
      out.push(normalized as SkillTargetSelector);
    }
  }
  return out.length > 0 ? out : ["auto"];
}

export function resolveSkillTargets(options: {
  targets?: readonly string[];
  project?: boolean;
  out?: string;
  name?: string;
  cwd?: string;
  env?: Env;
}): ResolvedSkillTarget[] {
  const env = options.env ?? process.env;
  const cwd = resolve(options.cwd ?? process.cwd());
  const project = Boolean(options.project);
  const name = validateSkillName(options.name ?? DEFAULT_LIVE_SKILL_NAME);

  if (options.out !== undefined) {
    if (!options.out.trim()) {
      throw new Errors.CLIError("--out must be a non-empty path.", { exit: 2 });
    }
    const resolvedOut = resolve(cwd, options.out);
    const base = basename(resolvedOut);
    const hasTrailingSep = /[\\/]$/.test(options.out.trim());
    const existingDir = (() => {
      try {
        return lstatSync(resolvedOut).isDirectory();
      } catch {
        return false;
      }
    })();
    const ext = extname(base);
    const isFilePath =
      !hasTrailingSep &&
      !existingDir &&
      (base.toLowerCase() === "skill.md" ||
        (ext.length > 1 && !base.startsWith(".")));
    const directory = isFilePath ? dirname(resolvedOut) : resolvedOut;
    if (
      basename(directory).toLowerCase() === CONNECT_SKILL_NAME ||
      (isFilePath && base.toLowerCase() === `${CONNECT_SKILL_NAME}.md`)
    ) {
      throw new Errors.CLIError(
        `Refusing to write into "${CONNECT_SKILL_NAME}", which is reserved for the bundled connection skill.`,
        { exit: 2 },
      );
    }
    const filePath = isFilePath ? resolvedOut : join(resolvedOut, "SKILL.md");
    const home = resolve(userHome(env));
    const matchedHomeRoot = SKILL_TARGETS.map((t) =>
      targetRootDir(t, { project: false, cwd, env }),
    ).find((rootDir) => isSubpath(rootDir, directory));
    const boundary = matchedHomeRoot
      ? matchedHomeRoot
      : isSubpath(cwd, directory)
        ? cwd
        : isSubpath(home, directory)
          ? home
          : dirname(directory);
    return [
      {
        target: "custom",
        directory,
        filePath,
        metaPath: join(directory, SKILL_META_FILENAME),
        boundary,
      },
    ];
  }

  const selectors = parseTargetSelectors(options.targets);
  const expanded: SkillTargetName[] = [];
  for (const selector of selectors) {
    if (selector === "auto") {
      expanded.push(...detectSkillTargets({ project, cwd, env }));
    } else if (selector === "all") {
      expanded.push(...SKILL_TARGETS);
    } else {
      expanded.push(selector);
    }
  }

  const deduped: ResolvedSkillTarget[] = [];
  const seenDirs = new Set<string>();
  for (const target of expanded) {
    const rootDir = targetRootDir(target, { project, cwd, env });
    const directory = join(rootDir, name);
    if (seenDirs.has(directory)) continue;
    seenDirs.add(directory);
    // Allow symlinked top-level agent config roots under $HOME (for example
    // Stow, Chezmoi, or Nix managed ~/.claude or ~/.claude/skills) while still
    // strictly rejecting symlinks below skillsDir. For --project installs, keep
    // cwd as the boundary so untrusted repo symlinks cannot redirect writes.
    const boundary = project ? cwd : rootDir;
    deduped.push({
      target,
      directory,
      filePath: join(directory, "SKILL.md"),
      metaPath: join(directory, SKILL_META_FILENAME),
      boundary,
    });
  }
  return deduped;
}

function isSubpath(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !rel.includes(`..${sep}`);
}

export function sha256Text(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function assertNoSymlinkAncestors(targetDir: string, boundary?: string): void {
  const resolvedDir = resolve(targetDir);
  const start =
    boundary && isSubpath(resolve(boundary), resolvedDir)
      ? resolve(boundary)
      : dirname(resolvedDir);

  // Follow allowed symlinks at or above the boundary (such as Stow/Chezmoi/Nix
  // dotfiles roots), but reject dangling symlinks or links to non-directories.
  try {
    const startStat = statSync(start);
    if (!startStat.isDirectory()) {
      throw new Errors.CLIError(
        `Expected directory at ${start}, found a non-directory entry.`,
        { exit: 1 },
      );
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      try {
        if (lstatSync(start).isSymbolicLink()) {
          throw new Errors.CLIError(
            `Refusing to traverse dangling symbolic link: ${start}`,
            { exit: 1 },
          );
        }
      } catch (lstatError) {
        if (
          !(
            lstatError &&
            typeof lstatError === "object" &&
            "code" in lstatError &&
            (lstatError as { code?: string }).code === "ENOENT"
          )
        ) {
          throw lstatError;
        }
      }
    } else {
      throw error;
    }
  }

  const rel = relative(start, resolvedDir);
  const segments = rel ? rel.split(sep).filter(Boolean) : [];

  let current = start;
  const checkPoints = segments.length > 0 ? segments : [""];
  for (const segment of checkPoints) {
    current = segment ? join(current, segment) : resolvedDir;
    try {
      const stat = lstatSync(current);
      if (stat.isSymbolicLink()) {
        throw new Errors.CLIError(
          `Refusing to traverse symbolic link: ${current}`,
          { exit: 1 },
        );
      }
      if (!stat.isDirectory()) {
        throw new Errors.CLIError(
          `Expected directory at ${current}, found a non-directory entry.`,
          { exit: 1 },
        );
      }
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error as { code?: string }).code === "ENOENT"
      ) {
        break;
      }
      throw error;
    }
  }
}

function assertRegularFileOrMissing(filePath: string): void {
  try {
    const stat = lstatSync(filePath);
    if (stat.isSymbolicLink()) {
      throw new Errors.CLIError(
        `Refusing to write through symbolic link: ${filePath}`,
        { exit: 1 },
      );
    }
    if (!stat.isFile()) {
      throw new Errors.CLIError(
        `Refusing to overwrite non-regular file: ${filePath}`,
        { exit: 1 },
      );
    }
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
}

function hasConnectFrontmatter(content: string): boolean {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return false;
  return /^name:\s*["']?primitive-connect["']?\s*$/im.test(match[1] ?? "");
}

export function applySkillFrontmatterName(
  markdown: string,
  normalizedName: string,
): string {
  if (normalizedName === DEFAULT_LIVE_SKILL_NAME) return markdown;
  const match = markdown.match(/^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/);
  if (!match) return markdown;
  const [, open, body, close] = match;
  const updatedBody = (body ?? "").replace(
    /^(name:\s*)(["']?)primitive\2(\s*)$/m,
    `$1$2${normalizedName}$2$3`,
  );
  return `${open}${updatedBody}${close}${markdown.slice(match[0].length)}`;
}

export function isSkillFilePresent(target: ResolvedSkillTarget): boolean {
  try {
    assertNoSymlinkAncestors(target.directory, target.boundary);
    const stat = lstatSync(target.filePath);
    return !stat.isSymbolicLink() && stat.isFile();
  } catch {
    return false;
  }
}

export function readInstalledSkillMeta(
  target: ResolvedSkillTarget,
): InstalledSkillMeta | null {
  try {
    assertNoSymlinkAncestors(target.directory, target.boundary);
    const dirStat = lstatSync(target.directory);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return null;

    const fileStat = lstatSync(target.filePath);
    if (
      fileStat.isSymbolicLink() ||
      !fileStat.isFile() ||
      fileStat.size > MAX_SKILL_BYTES
    ) {
      return null;
    }

    const metaStat = lstatSync(target.metaPath);
    if (
      metaStat.isSymbolicLink() ||
      !metaStat.isFile() ||
      metaStat.size > MAX_META_BYTES
    ) {
      return null;
    }

    const raw = JSON.parse(readFileSync(target.metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    if (
      typeof raw.etag !== "string" ||
      !SKILL_ETAG_RE.test(raw.etag) ||
      typeof raw.sha256 !== "string" ||
      typeof raw.name !== "string"
    ) {
      return null;
    }
    const currentHash = sha256Text(readFileSync(target.filePath, "utf8"));
    if (currentHash !== raw.sha256) {
      // Local file was edited or drifted; force refresh on next install/check.
      return null;
    }
    return {
      name: raw.name,
      version: typeof raw.version === "string" ? raw.version : "1",
      etag: raw.etag,
      sha256: raw.sha256,
      api_base_url:
        typeof raw.api_base_url === "string" ? raw.api_base_url : "",
      org_id: typeof raw.org_id === "string" ? raw.org_id : "",
      auth_method: typeof raw.auth_method === "string" ? raw.auth_method : null,
      installed_at:
        typeof raw.installed_at === "string" ? raw.installed_at : "",
    };
  } catch {
    return null;
  }
}

export function writeFileAtomically(
  filePath: string,
  content: string,
  boundary?: string,
): void {
  const parent = dirname(filePath);
  assertNoSymlinkAncestors(parent, boundary);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  assertNoSymlinkAncestors(parent, boundary);
  assertRegularFileOrMissing(filePath);
  const tempPath = join(parent, `.tmp-${basename(filePath)}-${randomUUID()}`);
  try {
    writeFileSync(tempPath, content, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    renameSync(tempPath, filePath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }
}

function readMarkerMetadata(metaPath: string): {
  exists: boolean;
  meta: InstalledSkillMeta | null;
} {
  let metaStat: ReturnType<typeof lstatSync>;
  try {
    metaStat = lstatSync(metaPath);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return { exists: false, meta: null };
    }
    throw error;
  }

  if (
    metaStat.isSymbolicLink() ||
    !metaStat.isFile() ||
    metaStat.size > MAX_META_BYTES
  ) {
    return { exists: true, meta: null };
  }

  try {
    const raw = JSON.parse(readFileSync(metaPath, "utf8")) as Record<
      string,
      unknown
    >;
    if (
      typeof raw.etag !== "string" ||
      !SKILL_ETAG_RE.test(raw.etag) ||
      typeof raw.sha256 !== "string" ||
      typeof raw.name !== "string"
    ) {
      return { exists: true, meta: null };
    }
    return {
      exists: true,
      meta: {
        name: raw.name,
        version: typeof raw.version === "string" ? raw.version : "1",
        etag: raw.etag,
        sha256: raw.sha256,
        api_base_url:
          typeof raw.api_base_url === "string" ? raw.api_base_url : "",
        org_id: typeof raw.org_id === "string" ? raw.org_id : "",
        auth_method:
          typeof raw.auth_method === "string" ? raw.auth_method : null,
        installed_at:
          typeof raw.installed_at === "string" ? raw.installed_at : "",
      },
    };
  } catch {
    return { exists: true, meta: null };
  }
}

export function installSkillToTarget(
  target: ResolvedSkillTarget,
  payload: {
    name: string;
    version: string;
    etag: string;
    apiBaseUrl: string;
    orgId: string;
    authMethod: string | null;
    markdown: string;
  },
  options: { force?: boolean } = {},
): InstallSkillTargetResult {
  assertNoSymlinkAncestors(target.directory, target.boundary);
  assertRegularFileOrMissing(target.filePath);
  assertRegularFileOrMissing(target.metaPath);

  const hadFile = isSkillFilePresent(target);
  const marker = readMarkerMetadata(target.metaPath);
  let locallyModified = false;

  if (hadFile) {
    const stat = lstatSync(target.filePath);
    let existingText: string | null = null;
    if (stat.size <= MAX_SKILL_BYTES) {
      existingText = readFileSync(target.filePath, "utf8");
      if (hasConnectFrontmatter(existingText)) {
        throw new Errors.CLIError(
          `Refusing to overwrite bundled "${CONNECT_SKILL_NAME}" skill at ${target.filePath}.`,
          { exit: 2 },
        );
      }
    }

    if (!marker.exists) {
      if (!options.force) {
        throw new Errors.CLIError(
          `Refusing to overwrite unmanaged skill file at ${target.filePath} (missing ${SKILL_META_FILENAME}). Pass --force to overwrite it, or pass --name to install under a different skill directory.`,
          { exit: 2 },
        );
      }
    } else if (marker.meta) {
      const currentHash =
        existingText !== null ? sha256Text(existingText) : null;
      if (currentHash === null || currentHash !== marker.meta.sha256) {
        locallyModified = true;
      }
    }
  }

  const normalizedName = validateSkillName(payload.name);
  const markdown = applySkillFrontmatterName(payload.markdown, normalizedName);
  const existing = readInstalledSkillMeta(target);
  const sha256 = sha256Text(markdown);
  if (
    !options.force &&
    existing &&
    existing.etag === payload.etag &&
    existing.sha256 === sha256
  ) {
    return { state: "unchanged", previousEtag: existing.etag };
  }

  const meta: InstalledSkillMeta = {
    name: normalizedName,
    version: payload.version,
    etag: payload.etag,
    sha256,
    api_base_url: payload.apiBaseUrl,
    org_id: payload.orgId,
    auth_method: payload.authMethod,
    installed_at: new Date().toISOString(),
  };

  writeFileAtomically(target.filePath, markdown, target.boundary);
  writeFileAtomically(
    target.metaPath,
    `${JSON.stringify(meta, null, 2)}\n`,
    target.boundary,
  );

  const warning = locallyModified
    ? `Overwrote locally modified ${target.filePath} with the live Primitive skill from the server.`
    : undefined;

  return {
    state: existing || hadFile ? "updated" : "installed",
    previousEtag: existing?.etag ?? marker.meta?.etag ?? null,
    ...(warning ? { warning } : {}),
  };
}
