# Temporary Access Passes and Live Scoped Skill

## Claiming a temporary Access Pass

When a user shares a temporary Access Pass URL (`https://api.primitive.dev/v1/access/pit_v1_...`) or `pit_v1_...` token, claim it through stdin so the secret stays out of process listings:

```sh
printf '%s' '<pass-url-or-token>' | primitive connect
```

- An active Access Pass binds to this agent session (auto-detecting `PRIMITIVE_SESSION_ID`, Claude Code, Codex, Antigravity, Cursor, Windsurf, Gemini CLI, OpenCode, and similar harnesses, or `--profile <name>`) and automatically dominates any global CLI login (`credentials.json`) or ambient `PRIMITIVE_API_KEY`.
- Never bypass an active Access Pass to use the user's global login instead, never print the returned API key, and do not auto-revoke the pass after answering unless the user explicitly asks to end access (it expires automatically).
- If you need more time, wider scope, or a production API key, send the user the management link returned by `primitive connect` or `primitive whoami` (`?action=extend&add=4h`, `?action=expand`, or `?action=promote`).

## Respecting global credential locks (`primitive lock`)

Users can lock their global CLI credentials (`credentials.json` and `PRIMITIVE_API_KEY`) with `primitive lock` so local agent sessions cannot accidentally use admin credentials.

- Active Access Passes (`primitive connect <url>`) and connected agent profiles (`PRIMITIVE_AGENT_PROFILE`) continue to work normally while locked.
- If a command fails because global credentials are locked, never run `primitive unlock` or try to work around the lock. Ask the user to share a scoped Access Pass (`primitive connect`) or to unlock manually in their own interactive terminal.

## Loading your live permission- and entitlement-scoped skill

After connecting (with an Access Pass, connected agent profile, or API key), pull the live skill document tailored to your exact active permissions and organization entitlements:

```sh
primitive skill            # print live scoped SKILL.md to stdout
primitive skill install    # write into local agent skill directories
primitive skill --check    # exits 0 if fresh, 2 if stale
```

The live skill only includes capabilities both your credential and the organization permit (such as staged reply and standalone drafts, email rules, mail activity coordination, or semantic search). Re-run `primitive skill` or `primitive skill --check` if the user expands your pass or changes org entitlements.
