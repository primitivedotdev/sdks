from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx2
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

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal calls
        calls += 1
        assert request.url.path == "/v1/access/claim"
        expires_at = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
        return httpx2.Response(
            200,
            json={
                "data": {
                    "api_key": "pm_live_py_pass_123",
                    "pass_id": "pass_py_1",
                    "key_id": "key_py_1",
                    "label": "Invoices Q1",
                    "mode": "read_and_draft",
                    "expires_at": expires_at,
                    "slice_summary": "Invoices & receipts (8 emails)",
                }
            },
        )

    transport = httpx2.MockTransport(handler)
    env = {
        "CLAUDE_CODE_SESSION_ID": SESSION_UUID,
        "PRIMITIVE_CONFIG_DIR": str(tmp_path),
    }
    url = f"https://api.primitive.dev/v1/access/{SAMPLE_TOKEN}"

    with httpx2.Client(transport=transport) as http_client:
        first = claim_access_pass(
            url,
            config_dir=tmp_path,
            env=env,
            http_client=http_client,
        )
        assert first.reused is False
        assert first.access_pass.label == "Invoices Q1"
        assert calls == 1

        second = claim_access_pass(
            url,
            config_dir=tmp_path,
            env=env,
            http_client=http_client,
        )
        assert second.reused is True
        assert calls == 1

    session_file = (
        tmp_path / "agent-passes" / "sessions" / f"claude-{SESSION_UUID}.json"
    )
    assert session_file.exists()
    assert (os.stat(session_file).st_mode & 0o777) == 0o600

    resolved = resolve_access_pass_auth(config_dir=tmp_path, env=env)
    assert resolved.source == "agent-pass"
    assert resolved.api_key == "pm_live_py_pass_123"

    client = create_client_from_session(config_dir=tmp_path, env=env)
    assert isinstance(client, PrimitiveClient)

    # Expired pass must fail closed.
    future = datetime.now(timezone.utc) + timedelta(hours=5)
    with pytest.raises(AccessPassAuthError):
        resolve_access_pass_auth(config_dir=tmp_path, env=env, now=future)


def test_parse_rejects_insecure_non_localhost_url() -> None:
    with pytest.raises(AccessPassAuthError):
        parse_access_pass_token_or_url(f"http://example.com/v1/access/{SAMPLE_TOKEN}")
