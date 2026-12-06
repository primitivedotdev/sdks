import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ACCEPT_EVENT_PY = `"""Commit an event before the CLI acknowledges it. No SDK or network required."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import uuid

INBOX = Path(__file__).resolve().parent / ".primitive-inbox"


def open_inbox():
    os.umask(0o077)
    INBOX.mkdir(mode=0o700, exist_ok=True)
    if INBOX.is_symlink() or not INBOX.is_dir():
        raise ValueError("Inbox must be a private directory")
    INBOX.chmod(0o700)
    path = INBOX / "events.sqlite3"
    fd = os.open(path, os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600)
    os.fchmod(fd, 0o600)
    os.close(fd)
    db = sqlite3.connect(path, timeout=5)
    db.execute("PRAGMA synchronous=FULL")
    db.execute("""CREATE TABLE IF NOT EXISTS events (
        event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL,
        delivery_id TEXT NOT NULL, body BLOB NOT NULL,
        received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        processed_at TEXT
    )""")
    return db


def accept_event(event_id, event_type, delivery_id, body):
    # Replace this ONE function with your agent's existing durable inbox write.
    # Return only after commit; event_id is the stable deduplication key.
    db = open_inbox()
    try:
        with db:
            db.execute("INSERT INTO events(event_id,event_type,delivery_id,body) VALUES(?,?,?,?) ON CONFLICT(event_id) DO NOTHING",
                       (event_id, event_type, delivery_id, body))
    finally:
        db.close()


def main():
    event_id = str(uuid.UUID(os.environ["PRIMITIVE_EVENT_ID"]))
    delivery_id = str(uuid.UUID(os.environ["PRIMITIVE_DELIVERY_ID"]))
    event_type = os.environ["PRIMITIVE_EVENT_TYPE"]
    if not event_type:
        raise ValueError("Missing event type")
    body = sys.stdin.buffer.read()
    if not isinstance(json.loads(body), dict):
        raise ValueError("Expected an event object")
    accept_event(event_id, event_type, delivery_id, body)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        # Never print the body, API keys or arbitrary exception messages.
        print("Event was not durably accepted", file=sys.stderr)
        sys.exit(1)
`;

export const PROCESS_EVENTS_PY = `"""A separate, restartable example processor using the REST API. Run one worker per inbox."""
import argparse
import fcntl
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from uuid import UUID
from accept_event import INBOX, open_inbox

DEFAULT_API_BASE_URL = "https://api.primitive.dev/v1"


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, msg, headers, fp)


_OPENER = urllib.request.build_opener(_NoRedirect)


def api_base_url():
    # This independent Python process does not read the CLI's saved config.
    origin = os.environ.get("PRIMITIVE_API_BASE_URL")
    if origin is None:
        return DEFAULT_API_BASE_URL
    cleaned = origin.strip().rstrip("/")
    if not cleaned:
        raise ValueError("PRIMITIVE_API_BASE_URL must not be empty")
    parsed = urllib.parse.urlsplit(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("PRIMITIVE_API_BASE_URL must be an http:// or https:// URL with a host")
    if parsed.query or parsed.fragment:
        raise ValueError("PRIMITIVE_API_BASE_URL must not include a query string or fragment")
    return cleaned


def api_key():
    raw = os.environ.get("PRIMITIVE_API_KEY", "")
    if "\\r" in raw or "\\n" in raw:
        raise ValueError("PRIMITIVE_API_KEY must not contain newline characters")
    key = raw.strip()
    if not key:
        raise ValueError("PRIMITIVE_API_KEY must be set")
    return key


def api_request(method, path, *, body=None, idempotency_key=None):
    url = api_base_url() + path
    headers = {
        "Authorization": "Bearer " + api_key(),
        "Accept": "application/json",
        "User-Agent": "primitive-listener-starter",
    }
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    if idempotency_key is not None:
        headers["Idempotency-Key"] = idempotency_key
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with _OPENER.open(req, timeout=30) as resp:
            parsed = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        with err:
            detail = ""
            try:
                err_body = json.loads(err.read(4096).decode("utf-8", errors="replace"))
                if isinstance(err_body, dict):
                    err_obj = err_body.get("error")
                    if isinstance(err_obj, dict):
                        parts = [str(err_obj[k]) for k in ("code", "message") if err_obj.get(k)]
                        detail = ": " + ": ".join(parts) if parts else ""
                    elif isinstance(err_obj, str) and err_obj:
                        detail = ": " + err_obj
            except Exception:
                pass
            raise RuntimeError(f"Primitive API {method} {path} failed with HTTP {err.code}{detail}") from None
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object from Primitive API {method} {path}")
    return parsed


def process_event(event_id, event_type, body, reply_text):
    payload = json.loads(body)
    if event_type != "email.received":
        # Payment, interaction and future events do not require email lookups.
        print(event_id, event_type, flush=True)
        return
    email_id = str(UUID(payload["email"]["id"]))
    conversation = api_request("GET", f"/emails/{email_id}/conversation")
    # Pass conversation["data"] to your agent/model. Work may take >30 seconds.
    _ = conversation
    print(event_id, event_type, "conversation loaded", flush=True)
    if reply_text is not None:
        # Sending is explicitly opt-in. Stable keys prevent duplicate replies
        # if the process stops after sending but before marking this row done.
        api_request(
            "POST",
            f"/emails/{email_id}/reply",
            body={"body_text": reply_text},
            idempotency_key="listener-reply-" + event_id,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="Process at most one pending event")
    parser.add_argument("--reply-text", help="Opt into sending this reply to each email")
    args = parser.parse_args()
    db = open_inbox()
    # Unix advisory lock prevents two processors from handling the same row.
    # The receiver never takes this lock and keeps accepting during long work.
    with open(INBOX / "processor.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        try:
            while True:
                row = db.execute("SELECT event_id,event_type,body FROM events WHERE processed_at IS NULL ORDER BY received_at,event_id LIMIT 1").fetchone()
                if row:
                    process_event(*row, args.reply_text)
                    with db:
                        db.execute("UPDATE events SET processed_at=CURRENT_TIMESTAMP WHERE event_id=?", (row[0],))
                if args.once:
                    return
                if row is None:
                    time.sleep(1)
        finally:
            db.close()


if __name__ == "__main__":
    main()
`;

export function listenStarterFiles(): Record<string, string> {
  return {
    "accept_event.py": ACCEPT_EVENT_PY,
    "process_events.py": PROCESS_EVENTS_PY,
    ".gitignore": ".primitive-inbox/\n.venv/\n.env\n.env.*\n__pycache__/\n",
    "README.md": `# Receive events locally

Python 3.11+ standard library only; the optional processor uses a Unix advisory lock (macOS/Linux).

1. Connect the Primitive CLI with a connected-agent credential (\`primitive agent connect\`, or set \`PRIMITIVE_API_KEY\` to a \`pconn_\` key).
2. Start receiving (no Python dependencies needed):

    primitive listen --subscription my-agent --exec 'python3 accept_event.py'

The hook receives the full existing JSON body on stdin and the canonical event
type, stable occurrence UUID, and attempt UUID in PRIMITIVE_EVENT_TYPE,
PRIMITIVE_EVENT_ID, and PRIMITIVE_DELIVERY_ID. No webhook signature verification
headers are invented: delivery comes from the authenticated CLI connection.

Replace only accept_event() with your agent's existing durable inbox write.
Commit before returning, deduplicate by event_id, and raise on failure. Keep
model calls and other slow work outside this hook. Exit 0 acknowledges receipt.
The included SQLite example preserves the first body and delivery metadata for
each occurrence; later attempts do not overwrite it.

## Separate processing example

    export PRIMITIVE_API_KEY='<your key>'
    python3 process_events.py

The worker calls the Primitive REST API directly using Python's standard library
(OpenAPI spec: https://www.primitive.dev/openapi.json) to load the conversation
by email ID. Related events are handled without email lookups. Replace
process_event() with your agent work.
The independent Python worker does not read saved CLI configuration. For a custom
API environment, explicitly export PRIMITIVE_API_BASE_URL in its terminal.
Without an override it uses https://api.primitive.dev/v1.
It runs independently of the CLI, so processing can exceed 30 seconds. --once
processes at most one row. A failure leaves the row pending and exits; fix the
cause and restart. A stopped worker resumes pending rows on its next run.

No mail is sent by default. --reply-text 'Your message' explicitly enables a
reply for every email processed, sending a POST /v1/emails/{id}/reply request
with a stable idempotency key. Other external effects also need idempotency:
restarting after an effect but before the local commit can repeat processing.

The app owns .primitive-inbox/events.sqlite3 (directory 0700, files 0600). It
contains private event bodies and must stay out of git. Completed rows remain
for your retention policy; back up or prune them according to your needs.
This is a starting application, not a CLI-managed queue or worker service.
`,
  };
}

export function writeListenStarter({ outDir }: { outDir: string }): void {
  // Atomic create refuses existing directories, including symlinks.
  mkdirSync(outDir, { recursive: false, mode: 0o700 });
  try {
    for (const [name, contents] of Object.entries(listenStarterFiles())) {
      writeFileSync(join(outDir, name), contents, { flag: "wx", mode: 0o600 });
    }
  } catch (error) {
    rmSync(outDir, { recursive: true, force: true });
    throw error;
  }
}
