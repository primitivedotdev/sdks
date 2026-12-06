import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const generatedRoot = resolve(scriptDir, "../src/api");
const MEMORY_JSON_VALUE_TYPE = `export type MemoryJsonValue = string | number | boolean | Array<MemoryJsonValue> | {
    [key: string]: MemoryJsonValue;
} | null;`;
const MEMORY_JSON_VALUE_PATTERN =
  /export type MemoryJsonValue = [\s\S]*?;\n\n\/\*\*\n \* Memory scope\./;

function visit(directory: string, files: string[] = []): string[] {
  for (const entry of readdirSync(directory)) {
    const entryPath = join(directory, entry);
    const stats = statSync(entryPath);

    if (stats.isDirectory()) {
      visit(entryPath, files);
      continue;
    }

    if (entryPath.endsWith(".ts")) {
      files.push(entryPath);
    }
  }

  return files;
}

function addJsExtension(file: string, specifier: string): string {
  if (!specifier.startsWith("./") && !specifier.startsWith("../")) {
    return specifier;
  }

  if (specifier.endsWith(".js") || specifier.endsWith(".json")) {
    return specifier;
  }

  const absolute = resolve(dirname(file), specifier);
  if (existsSync(absolute) && statSync(absolute).isDirectory() && existsSync(join(absolute, "index.ts"))) {
    return `${specifier}/index.js`;
  }

  if (existsSync(`${absolute}.ts`)) {
    return `${specifier}.js`;
  }

  return `${specifier}.js`;
}

// @hey-api/openapi-ts emits `headers: { 'Content-Type': 'application/json',
// ...options.headers }` on every operation that has a request body in the
// spec, regardless of whether the body is required or optional. For
// optional-body operations (testFunction, cli_logout, start_cli_login,
// search_emails) this sends the header without a payload when the caller
// omits the body, which is wrong on the wire. Wrap the header in a
// runtime check so it only fires when a body is present. Required-body
// operations are unaffected (body is always defined by the type system).
function guardOptionalBodyContentType(content: string): string {
  return content.replace(
    /(headers:\s*\{\n\s*)'Content-Type':\s*'application\/json',\n(\s*\.\.\.options\.headers\n\s*\})/g,
    "$1...(options.body !== undefined && { 'Content-Type': 'application/json' }),\n$2",
  );
}

// @hey-api/openapi-ts currently treats the OpenAPI 3.1 `type: "null"` branch
// of this recursive JSON schema as `unknown`, which widens the entire generated
// alias. Keep the public schema standards-compliant, then repair this one alias
// so downstream SDK users get the exact JSON type.
function fixMemoryJsonValueType(file: string, content: string): string {
  if (!content.includes("export type MemoryJsonValue =")) {
    return content;
  }

  const updated = content.replace(
    MEMORY_JSON_VALUE_PATTERN,
    `${MEMORY_JSON_VALUE_TYPE}

/**
 * Memory scope.`,
  );

  if (updated === content || !updated.includes(MEMORY_JSON_VALUE_TYPE)) {
    throw new Error(
      `Unable to repair generated MemoryJsonValue type in ${file}. The codegen output shape changed; update fixMemoryJsonValueType before publishing.`,
    );
  }

  return updated;
}

// Add first-class `reason` and `runId` request options onto the generated
// fetch client `Config` so generated operation calls accept them directly
// without hand-building `X-Primitive-Reason` / `X-Primitive-Run-Id` headers.
function addActivityRequestOptions(file: string, content: string): string {
  if (!file.endsWith("client/types.gen.ts")) return content;
  if (content.includes("reason?: string | null;")) return content;
  const target = "  throwOnError?: T['throwOnError'];\n}";
  if (!content.includes(target)) {
    throw new Error(
      `Unable to inject reason/runId onto Config in ${file}. Update addActivityRequestOptions.`,
    );
  }
  return content.replace(
    target,
    `  throwOnError?: T['throwOnError'];
  /** Optional per-request reason sent as \`X-Primitive-Reason\`. Pass \`null\` to suppress a client default. */
  reason?: string | null;
  /** Optional per-request correlation ID sent as \`X-Primitive-Run-Id\`. Pass \`null\` to suppress a client default. */
  runId?: string | null;
}`,
  );
}

for (const file of visit(generatedRoot)) {
  const content = readFileSync(file, "utf8");
  let updated = content
    .replace(/(from\s+['"])(\.{1,2}\/[^'"]+)(['"])/g, (_, prefix, specifier, suffix) => {
      return `${prefix}${addJsExtension(file, specifier)}${suffix}`;
    })
    .replace(/(import\(\s*['"])(\.{1,2}\/[^'"]+)(['"]\s*\))/g, (_, prefix, specifier, suffix) => {
      return `${prefix}${addJsExtension(file, specifier)}${suffix}`;
    });
  updated = guardOptionalBodyContentType(updated);
  updated = fixMemoryJsonValueType(file, updated);
  updated = addActivityRequestOptions(file, updated);

  if (updated !== content) {
    writeFileSync(file, updated);
  }
}
