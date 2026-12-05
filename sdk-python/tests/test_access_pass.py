from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from primitive import (
    AccessPassAuthError,
    PrimitiveClient,
    claim_access_pass,
    create_client_from_session,
    parse_access_pass_token_or_url,
    resolve_access_pass_auth,
)

SESSION_UUID = "33333333-3333-4333-8333-333333333333"
SAMPLE_TOKEN = "pit_v1_PythonSdkTestToken1234567890abcd"


def test_claim_and_session_auto_resolution_idempotent_and_fail_closed(
    tmp_path: Path,
) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        assert request.url.path == "/v1/access/claim"
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
        return httpx.Response(
            200,
            json={
                "data": {
                    "api_key": "pm_live_py_pass_123",
                    "key_id": "key_py_1",
                    "key_prefix": "pm_live_py",
                    "org_id": "org_py_1",
                    "api_base_url": "https://api.primitive.dev/v1",
                    "mcp_url": "https://www.primitive.dev/mcp",
                    "manage_url": "https://on.primitive.dev/passes/pass_py_1",
                    "profile_hint": "invoices-q1",
                    "purpose": "Audit Q1 invoices",
                    "expires_at": expires_at,
                    "grant_summary": {
                        "mode": "read_and_draft",
                        "label": "Invoices Q1",
                        "purpose": "Audit Q1 invoices",
                        "permissions": ["mail:read", "mail.draft:reply"],
                        "mail_scope": {
                            "kind": "snapshot",
                            "addresses": [],
                            "domains": [],
                            "rules": ["snap_1"],
                            "snapshot_id": "snap_1",
                            "snapshot_label": "Invoices & receipts",
                            "snapshot_email_count": 8,
                        },
                        "can": ["Read mail"],
                        "cannot": ["Send mail"],
                        "rate_limit_per_minute": 60,
                    },
                    "guide": "Guide",
                    "preview": {"total_matched": 8, "recent_emails": []},
                }
            },
        )

    transport = httpx.MockTransport(handler)
    env = {
        "CLAUDE_CODE_SESSION_ID": SESSION_UUID,
        "PRIMITIVE_CONFIG_DIR": str(tmp_path),
    }
    url = f"https://api.primitive.dev/v1/access/{SAMPLE_TOKEN}"

    with httpx.Client(transport=transport) as http_client:
        first = claim_access_pass(
            url,
            config_dir=tmp_path,
            env=env,
            http_client=http_client,
        )
        assert first.reused is False
        assert first.access_pass.label == "Invoices Q1"
        assert first.access_pass.mode == "read_and_draft"
        assert first.access_pass.slice_summary == "Invoices & receipts (8 emails)"
        assert first.access_pass.purpose == "Audit Q1 invoices"
        assert (
            first.access_pass.manage_url == "https://on.primitive.dev/passes/pass_py_1"
        )
        assert calls == 1

        second = claim_access_pass(
            url,
            config_dir=tmp_path,
            env=env,
            http_client=http_client,
            now=datetime.now(timezone.utc) + timedelta(hours=5),
        )
        assert second.reused is True
        assert (
            second.access_pass.manage_url == "https://on.primitive.dev/passes/pass_py_1"
        )
        assert calls == 1

    session_file = (
        tmp_path / "agent-passes" / "sessions" / f"claude-{SESSION_UUID}.json"
    )
    assert session_file.exists()
    assert (os.stat(session_file).st_mode & 0o777) == 0o600

    # Session pass takes precedence over ambient PRIMITIVE_API_KEY.
    resolved = resolve_access_pass_auth(
        config_dir=tmp_path,
        env={**env, "PRIMITIVE_API_KEY": "prim_ambient_ignored"},
    )
    assert resolved.source == "agent-pass"
    assert resolved.api_key == "pm_live_py_pass_123"

    client = create_client_from_session(config_dir=tmp_path, env=env)
    assert isinstance(client, PrimitiveClient)

    # A pass past its initial local expires_at still resolves to the bound pass
    # (so server-side extensions keep working) and never falls back to PRIMITIVE_API_KEY.
    future = datetime.now(timezone.utc) + timedelta(hours=5)
    resolved_past_local = resolve_access_pass_auth(
        config_dir=tmp_path,
        env={**env, "PRIMITIVE_API_KEY": "prim_ambient_ignored"},
        now=future,
    )
    assert resolved_past_local.source == "agent-pass"
    assert resolved_past_local.api_key == "pm_live_py_pass_123"


def test_parse_rejects_insecure_non_localhost_url() -> None:
    with pytest.raises(AccessPassAuthError):
        parse_access_pass_token_or_url(f"http://example.com/v1/access/{SAMPLE_TOKEN}")
    token, base = parse_access_pass_token_or_url(
        f"`https://www.primitive.dev/api/v1/access/{SAMPLE_TOKEN}`"
    )
    assert token == SAMPLE_TOKEN
    assert base == "https://www.primitive.dev/api/v1"
    bare_token, bare_base = parse_access_pass_token_or_url(SAMPLE_TOKEN)
    assert bare_token == SAMPLE_TOKEN
    assert bare_base == "https://api.primitive.dev/v1"
