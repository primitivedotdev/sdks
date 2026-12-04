from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import sys
import tempfile
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import httpx2

from .api import DEFAULT_API_BASE_URL_1
from .client import PrimitiveClient

AGENT_PASS_PROFILE_ENV = "PRIMITIVE_AGENT_PASS_PROFILE"
AGENT_PROFILE_ENV = "PRIMITIVE_AGENT_PROFILE"
CONFIG_DIR_ENV = "PRIMITIVE_CONFIG_DIR"

_PROFILE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$")
_SESSION_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
)
_TOKEN_RE = re.compile(r"\b(pit_v1_[A-Za-z0-9_-]{16,256})\b")
_URL_WITH_TOKEN_RE = re.compile(
    r"https?://[^\s\"'<>]+?/v1/access/(pit_v1_[A-Za-z0-9_-]{16,256})(?:[/?#][^\s\"'<>]*)?",
    re.IGNORECASE,
)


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


@dataclass(frozen=True)
class ResolvedAccessPassAuth:
    api_key: str
    api_base_url: str
    source: Literal["explicit", "env", "agent-profile", "agent-pass"]
    access_pass: AccessPassMetadata | None = None


@dataclass(frozen=True)
class ClaimedAccessPass:
    client: PrimitiveClient
    access_pass: AccessPassMetadata
    reused: bool
    preview: Any = None
    guide: Any = None


def _normalize_base_url(url: str | None) -> str:
    if not url or not url.strip():
        return DEFAULT_API_BASE_URL_1
    return url.strip().rstrip("/")


def _is_localhost(hostname: str | None) -> bool:
    return hostname in {"localhost", "127.0.0.1", "::1"}


def _validate_access_base_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise AccessPassAuthError("Access Pass URL is not a valid URL.")
    if parsed.scheme == "http" and not _is_localhost(parsed.hostname):
        raise AccessPassAuthError(
            "Access Pass URL must use https (or http only for localhost)."
        )
    return f"{parsed.scheme}://{parsed.netloc}/v1"


def default_primitive_config_dir(
    env: Mapping[str, str] | None = None,
) -> Path:
    source = env if env is not None else os.environ
    explicit = source.get(CONFIG_DIR_ENV, "").strip()
    if explicit:
        return Path(explicit)
    if sys.platform == "win32":
        local_app_data = source.get("LOCALAPPDATA", "").strip()
        if local_app_data:
            return Path(local_app_data) / "primitive"
    xdg = source.get("XDG_CONFIG_HOME", "").strip()
    if xdg:
        return Path(xdg) / "primitive"
    return Path.home() / ".config" / "primitive"


def _validate_profile(profile: str) -> str:
    trimmed = profile.strip()
    if not _PROFILE_NAME_RE.match(trimmed):
        raise AccessPassAuthError(
            "Profile name must start with a letter or number and contain only "
            "letters, numbers, dots, underscores, or hyphens."
        )
    return trimmed


def _detect_session(
    env: Mapping[str, str],
) -> tuple[str, str] | None:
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
    return candidates[0] if candidates else None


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
    url_match = _URL_WITH_TOKEN_RE.search(trimmed)
    if url_match is not None:
        inferred = _validate_access_base_url(url_match.group(0))
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else inferred
        )
        return url_match.group(1), resolved_base
    token_match = _TOKEN_RE.search(trimmed)
    if token_match is not None:
        resolved_base = (
            _validate_access_base_url(_normalize_base_url(api_base_url))
            if api_base_url and api_base_url.strip()
            else DEFAULT_API_BASE_URL_1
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


def _is_expired(record: dict[str, Any], now: datetime) -> bool:
    if record.get("revoked_at"):
        return True
    try:
        return _parse_iso_datetime(str(record["expires_at"])) <= now
    except Exception:
        return True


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
        api_base_url=_normalize_base_url(str(record.get("api_base_url") or "")),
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
    )


def _read_json_if_present(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise AccessPassAuthError(
            f"Could not read Access Pass file at {path}: {exc}"
        ) from exc
    if not isinstance(loaded, dict):
        raise AccessPassAuthError(f"Access Pass file at {path} is malformed.")
    return loaded


def _write_private_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with contextlib.suppress(OSError):
        os.chmod(path.parent, 0o700)
    fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2)
            handle.write("\n")
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
        os.chmod(path, 0o600)
    except Exception:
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
    return raw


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
    current_time = now if now is not None else datetime.now(timezone.utc)
    resolved_config_dir = (
        Path(config_dir)
        if config_dir is not None
        else default_primitive_config_dir(source_env)
    )

    if api_key and api_key.strip():
        return ResolvedAccessPassAuth(
            api_key=api_key.strip(),
            api_base_url=_normalize_base_url(
                api_base_url or source_env.get("PRIMITIVE_API_BASE_URL")
            ),
            source="explicit",
        )

    env_key = source_env.get("PRIMITIVE_API_KEY", "").strip()
    if env_key:
        return ResolvedAccessPassAuth(
            api_key=env_key,
            api_base_url=_normalize_base_url(
                api_base_url or source_env.get("PRIMITIVE_API_BASE_URL")
            ),
            source="env",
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
        raw = _read_json_if_present(slot_path)
        if raw is None:
            raise AccessPassAuthError(
                f'Access Pass profile "{explicit_pass_profile}" is not saved on this machine.'
            )
        record = _validate_pass_record(raw)
        if _is_expired(record, current_time):
            raise AccessPassAuthError(
                f'Access Pass "{record.get("label", "Agent Pass")}" for profile '
                f'"{explicit_pass_profile}" has expired or been revoked.'
            )
        return ResolvedAccessPassAuth(
            api_key=str(record["api_key"]),
            api_base_url=_normalize_base_url(
                api_base_url or str(record["api_base_url"])
            ),
            source="agent-pass",
            access_pass=_record_to_metadata(record),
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
        raw = _read_json_if_present(profile_path)
        if (
            raw is None
            or not isinstance(raw.get("api_key"), str)
            or not raw["api_key"].strip()
        ):
            raise AccessPassAuthError(
                f'Connected agent profile "{safe}" selected by {AGENT_PROFILE_ENV} '
                "is not saved on this machine."
            )
        return ResolvedAccessPassAuth(
            api_key=str(raw["api_key"]),
            api_base_url=_normalize_base_url(
                api_base_url
                or (
                    raw.get("api_base_url")
                    if isinstance(raw.get("api_base_url"), str)
                    else None
                )
            ),
            source="agent-profile",
        )

    slot_path, _ = _resolve_slot(resolved_config_dir, source_env)
    raw = _read_json_if_present(slot_path)
    if raw is not None:
        record = _validate_pass_record(raw)
        if _is_expired(record, current_time):
            raise AccessPassAuthError(
                f'The bound Primitive Access Pass "{record.get("label", "Agent Pass")}" '
                "has expired or been revoked. Request a fresh pass and reconnect."
            )
        return ResolvedAccessPassAuth(
            api_key=str(record["api_key"]),
            api_base_url=_normalize_base_url(
                api_base_url or str(record["api_base_url"])
            ),
            source="agent-pass",
            access_pass=_record_to_metadata(record),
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
    return PrimitiveClient(
        resolved.api_key,
        api_base_url_1=resolved.api_base_url,
        api_base_url_2=resolved.api_base_url,
        **client_kwargs,
    )


def claim_access_pass(
    token_or_url: str,
    *,
    api_base_url: str | None = None,
    config_dir: str | Path | None = None,
    profile: str | None = None,
    bind_to_session: bool = True,
    env: Mapping[str, str] | None = None,
    http_client: httpx2.Client | None = None,
    now: datetime | None = None,
    **client_kwargs: Any,
) -> ClaimedAccessPass:
    """Claim a presigned Access Pass URL or pit_v1_ token with 0600 local idempotency cache."""
    source_env = env if env is not None else os.environ
    current_time = now if now is not None else datetime.now(timezone.utc)
    resolved_config_dir = (
        Path(config_dir)
        if config_dir is not None
        else default_primitive_config_dir(source_env)
    )
    token, target_base_url = parse_access_pass_token_or_url(
        token_or_url, api_base_url=api_base_url
    )
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    cache_path = resolved_config_dir / "agent-passes" / "claims" / f"{token_hash}.json"
    slot_path, binding = _resolve_slot(resolved_config_dir, source_env, profile)

    cached_raw = _read_json_if_present(cache_path)
    if cached_raw is not None:
        try:
            cached = _validate_pass_record(cached_raw)
            if not _is_expired(cached, current_time):
                if bind_to_session:
                    _write_private_json_atomic(
                        slot_path, {**cached, "binding": binding}
                    )
                meta = _record_to_metadata(cached)
                return ClaimedAccessPass(
                    client=PrimitiveClient(
                        str(cached["api_key"]),
                        api_base_url_1=meta.api_base_url,
                        api_base_url_2=meta.api_base_url,
                        **client_kwargs,
                    ),
                    access_pass=meta,
                    reused=True,
                )
        except AccessPassAuthError:
            pass

    own_client = http_client is None
    client = http_client or httpx2.Client(timeout=30.0)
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

    resolved_base = (
        _validate_access_base_url(data["api_base_url"].strip())
        if isinstance(data.get("api_base_url"), str) and data["api_base_url"].strip()
        else target_base_url
    )
    expires_at = (
        data["expires_at"]
        if isinstance(data.get("expires_at"), str) and data["expires_at"].strip()
        else (current_time + timedelta(hours=4)).isoformat()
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
        "label": str(data.get("label") or "Agent Pass"),
        "mode": str(data.get("mode") or "read_only"),
        "expires_at": expires_at,
        "slice_summary": (
            data.get("slice_summary")
            if isinstance(data.get("slice_summary"), str)
            else None
        ),
        "claimed_at": current_time.isoformat(),
        "revoked_at": None,
        "token_sha256": token_hash,
        "binding": binding,
    }
    _write_private_json_atomic(cache_path, record)
    if bind_to_session:
        _write_private_json_atomic(slot_path, record)

    meta = _record_to_metadata(record)
    return ClaimedAccessPass(
        client=PrimitiveClient(
            str(record["api_key"]),
            api_base_url_1=meta.api_base_url,
            api_base_url_2=meta.api_base_url,
            **client_kwargs,
        ),
        access_pass=meta,
        reused=False,
        preview=data.get("preview"),
        guide=data.get("guide"),
    )
