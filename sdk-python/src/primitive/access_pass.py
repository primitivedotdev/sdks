from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import stat
import sys
import tempfile
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import httpx

from .api import DEFAULT_API_BASE_URL_1, DEFAULT_API_BASE_URL_2
from .client import PrimitiveClient

AGENT_PASS_PROFILE_ENV = "PRIMITIVE_AGENT_PASS_PROFILE"
AGENT_PROFILE_ENV = "PRIMITIVE_AGENT_PROFILE"
CONFIG_DIR_ENV = "PRIMITIVE_CONFIG_DIR"

_PROFILE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$")
_SESSION_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
)
_TOKEN_RE = re.compile(r"\b(pit_v1_[A-Za-z0-9_-]{16,256})\b")
_EXACT_TOKEN_RE = re.compile(r"^pit_v1_[A-Za-z0-9_-]{16,256}$")


class AccessPassAuthError(RuntimeError):
    """Raised when Access Pass resolution or claiming fails closed."""


@dataclass(frozen=True)
class AccessPassMetadata:
    pass_id: str | None
    key_id: str | None
    label: str
    mode: str
    api_base_url: str
    expires_at: str
    slice_summary: str | None
    claimed_at: str
    revoked_at: str | None
    binding: dict[str, str]
    purpose: str | None = None
    profile_hint: str | None = None
    mcp_url: str | None = None
    manage_url: str | None = None


@dataclass(frozen=True)
class ResolvedAccessPassAuth:
    api_key: str
    api_base_url: str
    source: Literal["explicit", "env", "agent-profile", "agent-pass"]
    access_pass: AccessPassMetadata | None = None
    base_url_overridden: bool = False


@dataclass(frozen=True)
class ClaimedAccessPass:
    client: PrimitiveClient
    access_pass: AccessPassMetadata
    reused: bool
    grant_summary: Any = None
    preview: Any = None
    guide: Any = None


def _normalize_base_url(url: str | None) -> str:
    if not url or not url.strip():
        return DEFAULT_API_BASE_URL_1
    return url.strip().rstrip("/")


def _is_localhost(hostname: str | None) -> bool:
    return (hostname or "").lower() in {"localhost", "127.0.0.1", "::1"}


def _validate_access_base_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise AccessPassAuthError("Access Pass URL is not a valid URL.")
    if parsed.username is not None or parsed.password is not None:
        raise AccessPassAuthError(
            "Access Pass URL must not include embedded credentials."
        )
    if parsed.scheme == "http" and not _is_localhost(parsed.hostname):
        raise AccessPassAuthError(
            "Access Pass URL must use https (or http only for localhost)."
        )
    clean_path = parsed.path.rstrip("/")
    lower_path = clean_path.lower()
    marker = "/v1/access/"
    idx = lower_path.find(marker)
    if idx != -1:
        base_path = clean_path[: idx + 3]
    elif lower_path == "/v1" or lower_path.endswith("/v1"):
        base_path = clean_path
    elif clean_path in {"", "/"}:
        base_path = "/v1"
    else:
        base_path = f"{clean_path}/v1"
    return f"{parsed.scheme}://{parsed.netloc}{base_path}"


def default_primitive_config_dir(
    env: Mapping[str, str] | None = None,
) -> Path:
    source = env if env is not None else os.environ
    explicit = source.get(CONFIG_DIR_ENV, "").strip()
    if explicit:
        return Path(explicit)
    xdg = source.get("XDG_CONFIG_HOME", "").strip()
    if xdg:
        return Path(xdg) / "primitive"
    if sys.platform == "win32":
        local_app_data = source.get("LOCALAPPDATA", "").strip()
        if local_app_data:
            return Path(local_app_data) / "primitive"
    return Path.home() / ".config" / "primitive"


def _validate_profile(profile: str) -> str:
    trimmed = profile.strip()
    if not _PROFILE_NAME_RE.match(trimmed):
        raise AccessPassAuthError(
            "Profile name must start with a letter or number and contain only "
            "letters, numbers, dots, underscores, or hyphens."
        )
    return trimmed


_SAFE_SESSION_ID_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{3,63}$")

_EXTRA_SESSION_VARS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("antigravity", ("ANTIGRAVITY_CONVERSATION_ID", "ANTIGRAVITY_SESSION_ID")),
    ("cursor", ("CURSOR_SESSION_ID", "CURSOR_TRACE_ID")),
    ("windsurf", ("WINDSURF_SESSION_ID", "CODEIUM_SESSION_ID")),
    ("gemini", ("GEMINI_SESSION_ID", "GEMINI_CLI_SESSION_ID")),
    ("opencode", ("OPENCODE_SESSION_ID",)),
    ("agent", ("AIDER_SESSION_ID", "GOOSE_SESSION_ID", "AMP_THREAD_ID")),
)


def _sanitize_session_id(raw: str) -> str:
    lower = raw.strip().lower()
    if _SAFE_SESSION_ID_RE.match(lower):
        return lower
    return hashlib.sha256(lower.encode("utf-8")).hexdigest()[:32]


def _detect_session(
    env: Mapping[str, str],
) -> tuple[str, str] | None:
    explicit = env.get("PRIMITIVE_SESSION_ID", "").strip()
    if explicit:
        return ("primitive", _sanitize_session_id(explicit))
    candidates: list[tuple[str, str]] = []
    claude = env.get("CLAUDE_CODE_SESSION_ID", "").strip().lower()
    if claude and _SESSION_UUID_RE.match(claude):
        candidates.append(("claude", claude))
    codex = (
        (env.get("CODEX_THREAD_ID") or env.get("CODEX_SESSION_ID") or "")
        .strip()
        .lower()
    )
    if codex and _SESSION_UUID_RE.match(codex):
        candidates.append(("codex", codex))
    if len(candidates) > 1:
        raise AccessPassAuthError(
            "Multiple coding sessions detected in environment. Pass profile or "
            f"set {AGENT_PASS_PROFILE_ENV}."
        )
    if candidates:
        return candidates[0]
    for runtime, variables in _EXTRA_SESSION_VARS:
        for variable in variables:
            val = env.get(variable, "").strip()
            if val:
                return (runtime, _sanitize_session_id(val))
    return None


def _is_global_cli_auth_locked(config_dir: Path, now: datetime) -> bool:
    lock_path = config_dir / "cli-lock.json"
    raw = _read_json_if_present(lock_path, require_private=False)
    if raw is None or raw.get("locked") is not True:
        return False
    unlocked_until = raw.get("unlocked_until")
    if isinstance(unlocked_until, str) and unlocked_until.strip():
        try:
            current = (
                now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
            )
            if _parse_iso_datetime(unlocked_until.strip()) > current:
                return False
        except Exception:
            pass
    return True


def _resolve_slot(
    config_dir: Path,
    env: Mapping[str, str],
    explicit_profile: str | None = None,
) -> tuple[Path, dict[str, str]]:
    profile = (
        explicit_profile.strip()
        if explicit_profile and explicit_profile.strip()
        else env.get(AGENT_PASS_PROFILE_ENV, "").strip()
    )
    if profile:
        safe = _validate_profile(profile)
        return (
            config_dir / "agent-passes" / "profiles" / f"{safe}.json",
            {"kind": "profile", "profile": safe},
        )
    session = _detect_session(env)
    if session is not None:
        runtime, session_id = session
        return (
            config_dir / "agent-passes" / "sessions" / f"{runtime}-{session_id}.json",
            {"kind": "session", "runtime": runtime, "session": session_id},
        )
    return (
        config_dir / "agent-passes" / "default.json",
        {"kind": "default"},
    )


def _trim_wrapper_chars(value: str) -> str:
    leading = "\"'<>()`["
    trailing = "\"'<>()`].,;"
    return value.lstrip(leading).rstrip(trailing)


def _extract_url_with_token(raw: str) -> tuple[str, str] | None:
    for piece in raw.split():
        cleaned = _trim_wrapper_chars(piece)
        lower = cleaned.lower()
        if not lower.startswith("http://") and not lower.startswith("https://"):
            continue
        parsed = urlparse(cleaned)
        marker = "/v1/access/"
        idx = parsed.path.lower().find(marker)
        if idx == -1:
            continue
        remainder = parsed.path[idx + len(marker) :]
        token = remainder.split("/", 1)[0]
        if _EXACT_TOKEN_RE.match(token):
            return cleaned, token
    return None


def parse_access_pass_token_or_url(
    raw: str,
    *,
    api_base_url: str | None = None,
) -> tuple[str, str]:
    trimmed = raw.strip()
    if not trimmed:
        raise AccessPassAuthError(
            "Provide a presigned Access Pass URL or pit_v1_ token."
        )
    extracted = _extract_url_with_token(trimmed)
    if extracted is not None:
        matched_url, token = extracted
        inferred = _validate_access_base_url(matched_url)
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else inferred
        )
        return token, resolved_base
    token_match = _TOKEN_RE.search(trimmed)
    if token_match is not None:
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else DEFAULT_API_BASE_URL_2
        )
        return token_match.group(1), resolved_base
    raise AccessPassAuthError(
        "Input does not contain a valid Primitive Access Pass URL or pit_v1_ token."
    )


def _parse_iso_datetime(value: str) -> datetime:
    normalized = value.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _record_to_metadata(record: dict[str, Any]) -> AccessPassMetadata:
    binding_raw = record.get("binding")
    binding: dict[str, str] = {"kind": "default"}
    if isinstance(binding_raw, dict):
        binding = {str(k): str(v) for k, v in binding_raw.items() if isinstance(v, str)}
    return AccessPassMetadata(
        pass_id=record.get("pass_id")
        if isinstance(record.get("pass_id"), str)
        else None,
        key_id=record.get("key_id") if isinstance(record.get("key_id"), str) else None,
        label=str(record.get("label") or "Agent Pass"),
        mode=str(record.get("mode") or "read_only"),
        api_base_url=_validate_access_base_url(
            _normalize_base_url(str(record.get("api_base_url") or ""))
        ),
        expires_at=str(record["expires_at"]),
        slice_summary=(
            record.get("slice_summary")
            if isinstance(record.get("slice_summary"), str)
            else None
        ),
        claimed_at=str(record.get("claimed_at") or ""),
        revoked_at=(
            record.get("revoked_at")
            if isinstance(record.get("revoked_at"), str)
            else None
        ),
        binding=binding,
        purpose=(
            record.get("purpose") if isinstance(record.get("purpose"), str) else None
        ),
        profile_hint=(
            record.get("profile_hint")
            if isinstance(record.get("profile_hint"), str)
            else None
        ),
        mcp_url=(
            record.get("mcp_url") if isinstance(record.get("mcp_url"), str) else None
        ),
        manage_url=(
            record["manage_url"].strip()
            if isinstance(record.get("manage_url"), str)
            and record["manage_url"].strip()
            else None
        ),
    )


def _read_json_if_present(
    path: Path, *, require_private: bool = False
) -> dict[str, Any] | None:
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise AccessPassAuthError(
            f"Could not read Access Pass file at {path}: {exc}"
        ) from exc
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode):
        raise AccessPassAuthError(
            f"Refusing to read Access Pass file at {path}: expected a regular file."
        )
    if require_private and sys.platform != "win32" and (st.st_mode & 0o077) != 0:
        raise AccessPassAuthError(
            f"Refusing to read Access Pass file at {path}: permissions are too open (expected 0600)."
        )
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise AccessPassAuthError(
            f"Could not read Access Pass file at {path}: {exc}"
        ) from exc
    if not isinstance(loaded, dict):
        raise AccessPassAuthError(f"Access Pass file at {path} is malformed.")
    return loaded


def _ensure_private_dir(dir_path: Path, stop_at: Path | None = None) -> None:
    dir_path.mkdir(parents=True, exist_ok=True)
    if sys.platform == "win32":
        return
    resolved_stop = stop_at.resolve() if stop_at is not None else None
    current = dir_path.resolve()
    while True:
        try:
            st = os.lstat(current)
            if stat.S_ISLNK(st.st_mode):
                raise AccessPassAuthError(
                    f"Refusing to use symlinked Access Pass directory at {current}."
                )
            os.chmod(current, 0o700)
        except AccessPassAuthError:
            raise
        except OSError:
            break
        if resolved_stop is None or current == resolved_stop:
            break
        parent = current.parent
        if parent == current:
            break
        current = parent


def _write_private_json_atomic(
    path: Path, payload: dict[str, Any], *, private_root: Path | None = None
) -> None:
    _ensure_private_dir(path.parent, private_root)
    try:
        existing = os.lstat(path)
        if stat.S_ISLNK(existing.st_mode):
            raise AccessPassAuthError(
                f"Refusing to overwrite symlinked Access Pass file at {path}."
            )
    except FileNotFoundError:
        pass
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2)
            handle.write("\n")
        if sys.platform != "win32":
            os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
        if sys.platform != "win32":
            os.chmod(path, 0o600)
    except Exception:
        with contextlib.suppress(OSError):
            tmp_path.unlink(missing_ok=True)
        raise


def _validate_pass_record(raw: dict[str, Any]) -> dict[str, Any]:
    if (
        raw.get("version") != 1
        or raw.get("auth_method") != "agent_pass"
        or not isinstance(raw.get("api_key"), str)
        or not raw["api_key"].strip()
        or not isinstance(raw.get("api_base_url"), str)
        or not raw["api_base_url"].strip()
        or not isinstance(raw.get("expires_at"), str)
    ):
        raise AccessPassAuthError("Saved Access Pass file is malformed.")
    try:
        _parse_iso_datetime(raw["expires_at"])
    except Exception as exc:
        raise AccessPassAuthError(
            "Saved Access Pass file has an invalid expires_at timestamp."
        ) from exc
    _validate_access_base_url(_normalize_base_url(raw["api_base_url"]))
    return raw


def _derive_slice_summary(
    data: dict[str, Any], grant_summary: dict[str, Any] | None
) -> str | None:
    explicit = data.get("slice_summary")
    if isinstance(explicit, str) and explicit.strip():
        return explicit.strip()
    mail_scope = (
        grant_summary.get("mail_scope")
        if isinstance(grant_summary, dict)
        and isinstance(grant_summary.get("mail_scope"), dict)
        else None
    )
    if not mail_scope:
        return None
    kind = mail_scope.get("kind")
    if kind == "snapshot":
        raw_label = mail_scope.get("snapshot_label")
        label = (
            raw_label.strip()
            if isinstance(raw_label, str) and raw_label.strip()
            else "Frozen snapshot"
        )
        count = mail_scope.get("snapshot_email_count")
        if isinstance(count, int):
            suffix = "email" if count == 1 else "emails"
            return f"{label} ({count} {suffix})"
        return label
    if kind == "org":
        return "Organization mailboxes"
    parts: list[str] = []
    addrs = mail_scope.get("addresses")
    if isinstance(addrs, list):
        clean_addrs = [a for a in addrs if isinstance(a, str) and a]
        if clean_addrs:
            parts.append(", ".join(clean_addrs))
    doms = mail_scope.get("domains")
    if isinstance(doms, list):
        clean_doms = [d for d in doms if isinstance(d, str) and d]
        if clean_doms:
            parts.append(f"domains: {', '.join(clean_doms)}")
    rules = mail_scope.get("rules")
    if isinstance(rules, list) and rules:
        parts.append(f"{len(rules)} rule(s)")
    return "; ".join(parts) if parts else None


def resolve_access_pass_auth(
    *,
    api_key: str | None = None,
    api_base_url: str | None = None,
    config_dir: str | Path | None = None,
    profile: str | None = None,
    env: Mapping[str, str] | None = None,
    now: datetime | None = None,
) -> ResolvedAccessPassAuth:
    """Resolve Primitive credentials for agent sessions, failing closed on expired passes."""
    source_env = env if env is not None else os.environ
    _ = now
    resolved_config_dir = (
        Path(config_dir)
        if config_dir is not None
        else default_primitive_config_dir(source_env)
    )
    raw_override_base = (
        api_base_url.strip()
        if api_base_url and api_base_url.strip()
        else source_env.get("PRIMITIVE_API_BASE_URL", "").strip()
    )

    if api_key and api_key.strip():
        if profile and profile.strip():
            raise AccessPassAuthError("Pass either api_key or profile, not both.")
        return ResolvedAccessPassAuth(
            api_key=api_key.strip(),
            api_base_url=_normalize_base_url(raw_override_base or None),
            source="explicit",
            base_url_overridden=bool(raw_override_base),
        )

    explicit_pass_profile = (
        profile.strip()
        if profile and profile.strip()
        else source_env.get(AGENT_PASS_PROFILE_ENV, "").strip()
    )
    if explicit_pass_profile:
        slot_path, _ = _resolve_slot(
            resolved_config_dir, source_env, explicit_pass_profile
        )
        raw = _read_json_if_present(slot_path, require_private=True)
        if raw is None:
            raise AccessPassAuthError(
                f'Access Pass profile "{explicit_pass_profile}" is not saved on this machine.'
            )
        record = _validate_pass_record(raw)
        if record.get("revoked_at"):
            raise AccessPassAuthError(
                f'Access Pass "{record.get("label", "Agent Pass")}" for profile '
                f'"{explicit_pass_profile}" has been revoked.'
            )
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else _validate_access_base_url(
                _normalize_base_url(str(record["api_base_url"]))
            )
        )
        return ResolvedAccessPassAuth(
            api_key=str(record["api_key"]),
            api_base_url=resolved_base,
            source="agent-pass",
            access_pass=_record_to_metadata(record),
            base_url_overridden=True,
        )

    agent_profile = source_env.get(AGENT_PROFILE_ENV, "").strip()
    if agent_profile:
        safe = _validate_profile(agent_profile)
        profile_path = (
            resolved_config_dir
            / "agent-connections"
            / "profiles"
            / safe
            / "connection.json"
        )
        raw = _read_json_if_present(profile_path, require_private=True)
        if (
            raw is None
            or not isinstance(raw.get("api_key"), str)
            or not raw["api_key"].strip()
        ):
            raise AccessPassAuthError(
                f'Connected agent profile "{safe}" selected by {AGENT_PROFILE_ENV} '
                "is not saved on this machine."
            )
        profile_base = (
            api_base_url.strip()
            if api_base_url and api_base_url.strip()
            else (
                raw.get("api_base_url")
                if isinstance(raw.get("api_base_url"), str)
                else None
            )
        )
        return ResolvedAccessPassAuth(
            api_key=str(raw["api_key"]),
            api_base_url=_normalize_base_url(profile_base),
            source="agent-profile",
            base_url_overridden=bool(profile_base),
        )

    slot_path, _ = _resolve_slot(resolved_config_dir, source_env)
    raw = _read_json_if_present(slot_path, require_private=True)
    if raw is not None:
        record = _validate_pass_record(raw)
        if record.get("revoked_at"):
            raise AccessPassAuthError(
                f'The bound Primitive Access Pass "{record.get("label", "Agent Pass")}" '
                "has been revoked. Request a fresh pass and reconnect."
            )
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else _validate_access_base_url(
                _normalize_base_url(str(record["api_base_url"]))
            )
        )
        return ResolvedAccessPassAuth(
            api_key=str(record["api_key"]),
            api_base_url=resolved_base,
            source="agent-pass",
            access_pass=_record_to_metadata(record),
            base_url_overridden=True,
        )

    env_key = source_env.get("PRIMITIVE_API_KEY", "").strip()
    if env_key:
        current_time = now if now is not None else datetime.now(timezone.utc)
        if _is_global_cli_auth_locked(resolved_config_dir, current_time):
            raise AccessPassAuthError(
                "Global Primitive credentials are locked (`primitive lock` is active). "
                "Claim a scoped Access Pass with `primitive connect <url>`, or ask the "
                "user to run `primitive unlock` in their terminal."
            )
        return ResolvedAccessPassAuth(
            api_key=env_key,
            api_base_url=_normalize_base_url(raw_override_base or None),
            source="env",
            base_url_overridden=bool(raw_override_base),
        )

    raise AccessPassAuthError(
        "No Primitive API key or active Access Pass was found. Set "
        "PRIMITIVE_API_KEY or run `primitive connect <url>`."
    )


def create_client_from_session(
    *,
    api_key: str | None = None,
    api_base_url: str | None = None,
    config_dir: str | Path | None = None,
    profile: str | None = None,
    env: Mapping[str, str] | None = None,
    **client_kwargs: Any,
) -> PrimitiveClient:
    """Create a PrimitiveClient automatically from env, session Access Pass, or profile."""
    resolved = resolve_access_pass_auth(
        api_key=api_key,
        api_base_url=api_base_url,
        config_dir=config_dir,
        profile=profile,
        env=env,
    )
    kwargs = dict(client_kwargs)
    if resolved.base_url_overridden:
        kwargs.setdefault("api_base_url_1", resolved.api_base_url)
        kwargs.setdefault("api_base_url_2", resolved.api_base_url)
    return PrimitiveClient(resolved.api_key, **kwargs)


def claim_access_pass(
    token_or_url: str,
    *,
    api_base_url: str | None = None,
    config_dir: str | Path | None = None,
    profile: str | None = None,
    bind_to_session: bool = True,
    env: Mapping[str, str] | None = None,
    http_client: httpx.Client | None = None,
    now: datetime | None = None,
    **client_kwargs: Any,
) -> ClaimedAccessPass:
    """Claim a presigned Access Pass URL or pit_v1_ token with 0600 local idempotency cache."""
    source_env = env if env is not None else os.environ
    current_time = now if now is not None else datetime.now(timezone.utc)
    if current_time.tzinfo is None:
        current_time = current_time.replace(tzinfo=timezone.utc)
    resolved_config_dir = (
        Path(config_dir)
        if config_dir is not None
        else default_primitive_config_dir(source_env)
    )
    pass_root = resolved_config_dir / "agent-passes"
    token, target_base_url = parse_access_pass_token_or_url(
        token_or_url, api_base_url=api_base_url
    )
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    cache_path = pass_root / "claims" / f"{token_hash}.json"
    slot_path: Path | None = None
    binding: dict[str, str] = {"kind": "default"}
    if bind_to_session:
        slot_path, binding = _resolve_slot(resolved_config_dir, source_env, profile)

    cached_raw = _read_json_if_present(cache_path, require_private=True)
    if cached_raw is not None:
        try:
            cached = _validate_pass_record(cached_raw)
            if not cached.get("revoked_at"):
                effective = (
                    {**cached, "binding": binding} if bind_to_session else cached
                )
                if bind_to_session and slot_path is not None:
                    _write_private_json_atomic(
                        slot_path, effective, private_root=pass_root
                    )
                meta = _record_to_metadata(effective)
                kwargs = dict(client_kwargs)
                kwargs.setdefault("api_base_url_1", meta.api_base_url)
                kwargs.setdefault("api_base_url_2", meta.api_base_url)
                return ClaimedAccessPass(
                    client=PrimitiveClient(str(effective["api_key"]), **kwargs),
                    access_pass=meta,
                    reused=True,
                )
        except AccessPassAuthError:
            pass

    own_client = http_client is None
    client = http_client or httpx.Client(timeout=30.0)
    try:
        response = client.post(
            f"{target_base_url}/access/claim",
            json={"token": token},
            headers={"accept": "application/json"},
        )
    except Exception as exc:
        raise AccessPassAuthError(f"Could not claim Access Pass: {exc}") from exc
    finally:
        if own_client:
            client.close()

    try:
        payload = response.json()
    except Exception:
        payload = None

    if response.status_code >= 400:
        msg = f"HTTP {response.status_code}"
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict) and isinstance(err.get("message"), str):
                msg = err["message"]
        raise AccessPassAuthError(f"Could not claim Access Pass: {msg}")

    data = (
        payload.get("data")
        if isinstance(payload, dict) and isinstance(payload.get("data"), dict)
        else payload
    )
    if (
        not isinstance(data, dict)
        or not isinstance(data.get("api_key"), str)
        or not data["api_key"]
    ):
        raise AccessPassAuthError(
            "Primitive returned an unexpected Access Pass claim response."
        )

    grant_summary = (
        data.get("grant_summary")
        if isinstance(data.get("grant_summary"), dict)
        else None
    )
    resolved_base = (
        _validate_access_base_url(data["api_base_url"].strip())
        if isinstance(data.get("api_base_url"), str) and data["api_base_url"].strip()
        else target_base_url
    )
    raw_expires_at = data.get("expires_at")
    if isinstance(raw_expires_at, str) and raw_expires_at.strip():
        try:
            _parse_iso_datetime(raw_expires_at.strip())
            expires_at = raw_expires_at.strip()
        except Exception:
            expires_at = (current_time + timedelta(hours=4)).isoformat()
    else:
        expires_at = (current_time + timedelta(hours=4)).isoformat()

    raw_label = (
        grant_summary.get("label")
        if grant_summary and isinstance(grant_summary.get("label"), str)
        else data.get("label")
    )
    label = (
        raw_label.strip()
        if isinstance(raw_label, str) and raw_label.strip()
        else "Agent Pass"
    )
    raw_mode = (
        grant_summary.get("mode")
        if grant_summary and isinstance(grant_summary.get("mode"), str)
        else data.get("mode")
    )
    mode = (
        raw_mode.strip()
        if isinstance(raw_mode, str) and raw_mode.strip()
        else "read_only"
    )
    raw_purpose = data.get("purpose")
    if not isinstance(raw_purpose, str) or not raw_purpose.strip():
        raw_purpose = grant_summary.get("purpose") if grant_summary else None
    purpose = (
        raw_purpose.strip()
        if isinstance(raw_purpose, str) and raw_purpose.strip()
        else None
    )

    record: dict[str, Any] = {
        "version": 1,
        "auth_method": "agent_pass",
        "api_key": data["api_key"],
        "api_base_url": resolved_base,
        "pass_id": data.get("pass_id")
        if isinstance(data.get("pass_id"), str)
        else None,
        "key_id": data.get("key_id") if isinstance(data.get("key_id"), str) else None,
        "label": label,
        "mode": mode,
        "purpose": purpose,
        "profile_hint": (
            data["profile_hint"].strip()
            if isinstance(data.get("profile_hint"), str)
            and data["profile_hint"].strip()
            else None
        ),
        "mcp_url": (
            data["mcp_url"].strip()
            if isinstance(data.get("mcp_url"), str) and data["mcp_url"].strip()
            else None
        ),
        "manage_url": (
            data["manage_url"].strip()
            if isinstance(data.get("manage_url"), str) and data["manage_url"].strip()
            else None
        ),
        "expires_at": expires_at,
        "slice_summary": _derive_slice_summary(data, grant_summary),
        "claimed_at": current_time.isoformat(),
        "revoked_at": None,
        "token_sha256": token_hash,
        "binding": binding,
    }
    _write_private_json_atomic(cache_path, record, private_root=pass_root)
    if bind_to_session and slot_path is not None:
        _write_private_json_atomic(slot_path, record, private_root=pass_root)

    meta = _record_to_metadata(record)
    kwargs = dict(client_kwargs)
    kwargs.setdefault("api_base_url_1", meta.api_base_url)
    kwargs.setdefault("api_base_url_2", meta.api_base_url)
    return ClaimedAccessPass(
        client=PrimitiveClient(str(record["api_key"]), **kwargs),
        access_pass=meta,
        reused=False,
        grant_summary=grant_summary,
        preview=data.get("preview"),
        guide=data.get("guide"),
    )
