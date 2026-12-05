from __future__ import annotations

import asyncio
import datetime
import importlib
import json
from pathlib import Path

import httpx
import pytest

from primitive import (
    PRIMITIVE_REASON_HEADER,
    PRIMITIVE_RUN_ID_HEADER,
    PrimitiveClient,
    sync_conversation,
    validate_activity_reason,
    validate_activity_run_id,
)

THREAD_ID = "11111111-1111-4111-8111-111111111111"
EMAIL_ID = "22222222-2222-4222-8222-222222222222"
ACTIVITY_ID = "33333333-3333-4333-8333-333333333333"

SAMPLE_ACTOR = {
    "kind": "org_key",
    "id": "44444444-4444-4444-8444-444444444444",
    "label": "Invoice Bot",
    "ownership": "personal_agent",
    "owner_user_id": "55555555-5555-4555-8555-555555555555",
    "owner_label": "Ashley",
    "agent_connection_id": None,
    "oauth_client_id": None,
}

SAMPLE_ACTIVITY = {
    "id": ACTIVITY_ID,
    "source": "agent",
    "thread_id": THREAD_ID,
    "email_id": EMAIL_ID,
    "sent_email_id": None,
    "actor": SAMPLE_ACTOR,
    "kind": "action",
    "action": "brex.upload_invoice",
    "status": "succeeded",
    "summary": "Uploaded invoice to Brex",
    "detail": None,
    "external_ref": {
        "system": "brex",
        "id": "inv_42",
        "url": "https://dashboard.brex.com/expenses/inv_42",
        "label": "Brex #inv_42",
    },
    "data": {"amount_cents": 42000},
    "run_id": "run_1",
    "trace_url": None,
    "idempotency_key": "inv_42:v1",
    "visibility": "thread",
    "revision": 1,
    "status_history": [],
    "started_at": "2026-12-04T19:00:00Z",
    "completed_at": "2026-12-04T19:00:01Z",
    "updated_by": None,
    "created_at": "2026-12-04T19:00:00Z",
    "updated_at": "2026-12-04T19:00:01Z",
    "occurred_at": "2026-12-04T19:00:00Z",
}


def test_validate_activity_headers() -> None:
    assert validate_activity_reason("  Check  invoices\t") == "Check invoices"
    assert validate_activity_run_id("  run_2026-12-04:1  ") == "run_2026-12-04:1"
    with pytest.raises(ValueError, match="newline"):
        validate_activity_reason("bad\r\nheader")
    with pytest.raises(ValueError, match="ASCII"):
        validate_activity_reason("bad \u2019 unicode")
    with pytest.raises(ValueError, match="ASCII"):
        validate_activity_reason("\ufeffbom")
    with pytest.raises(ValueError, match="ASCII"):
        validate_activity_reason("\x1fctrl")
    with pytest.raises(ValueError, match="empty"):
        validate_activity_reason("   ")
    with pytest.raises(ValueError, match="run_id"):
        validate_activity_run_id("has space")
    with pytest.raises(ValueError, match="run_id"):
        validate_activity_run_id("run_1\n")


def test_python_activity_resource_and_headers() -> None:
    seen: list[tuple[str, str, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(
            (
                request.method,
                request.url.path,
                {k.lower(): v for k, v in request.headers.items()},
            ),
        )
        path = request.url.path
        if request.method == "POST" and path == f"/v1/threads/{THREAD_ID}/activities":
            return httpx.Response(
                201,
                json={
                    "success": True,
                    "data": {"activity": SAMPLE_ACTIVITY, "updated": False},
                },
            )
        if request.method == "POST" and path == f"/v1/emails/{EMAIL_ID}/activities":
            return httpx.Response(
                201,
                json={
                    "success": True,
                    "data": {"activity": SAMPLE_ACTIVITY, "updated": False},
                },
            )
        if (
            request.method == "PATCH"
            and path == f"/v1/threads/{THREAD_ID}/activities/{ACTIVITY_ID}"
        ):
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "activity": {
                            **SAMPLE_ACTIVITY,
                            "status": "needs_review",
                            "revision": 2,
                        },
                    },
                },
            )
        if request.method == "GET" and path == f"/v1/threads/{THREAD_ID}/timeline":
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "thread_id": THREAD_ID,
                        "items": [SAMPLE_ACTIVITY],
                        "next_cursor": None,
                    },
                },
            )
        if request.method == "GET" and path == "/v1/activity/mail":
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {"items": [SAMPLE_ACTIVITY], "next_cursor": None},
                },
            )
        if request.method == "GET" and path == "/v1/activity/mail/actors":
            return httpx.Response(
                200,
                json={
                    "success": True,
                    "data": {
                        "actors": [
                            {
                                "actor": SAMPLE_ACTOR,
                                "threads_touched": 3,
                                "verified_events": 9,
                                "work_total": 3,
                                "work_succeeded": 2,
                                "work_failed": 1,
                                "work_needs_review": 0,
                                "work_started": 0,
                                "work_skipped": 0,
                                "recent_actions": ["brex.upload_invoice"],
                                "first_active_at": "2026-12-01T00:00:00Z",
                                "last_active_at": "2026-12-04T19:00:00Z",
                            },
                        ],
                    },
                },
            )
        return httpx.Response(404, json={"success": False, "error": {"code": "not_found", "message": "not found"}})

    transport = httpx.MockTransport(handler)
    client = PrimitiveClient(
        "prim_test_key",
        api_base_url_1="https://api.example.test/v1",
        api_base_url_2="https://api.example.test/v1",
        reason="Default invoice pass",
        run_id="run_default_1",
        httpx_args={"transport": transport},
    )

    created = client.activity.log_thread(
        THREAD_ID,
        {
            "action": "brex.upload_invoice",
            "status": "succeeded",
            "summary": "Uploaded invoice to Brex",
        },
        idempotency_key="inv_42:v1",
    )
    assert str(created.activity.id) == ACTIVITY_ID
    assert seen[0][2][PRIMITIVE_REASON_HEADER.lower()] == "Default invoice pass"
    assert seen[0][2][PRIMITIVE_RUN_ID_HEADER.lower()] == "run_default_1"
    assert seen[0][2]["idempotency-key"] == "inv_42:v1"

    # with_options overrides defaults
    scoped = client.with_options(reason="Scoped reason", run_id="run_scoped_2")
    scoped.activity.log_email(EMAIL_ID, {"summary": "Anchored to email"})
    assert seen[1][2][PRIMITIVE_REASON_HEADER.lower()] == "Scoped reason"
    assert seen[1][2][PRIMITIVE_RUN_ID_HEADER.lower()] == "run_scoped_2"

    # Per-call overrides with_options
    updated = scoped.activity.update(
        THREAD_ID,
        ACTIVITY_ID,
        {"status": "needs_review"},
        reason="Per-call override",
        run_id="run_call_3",
    )
    assert updated.activity.revision == 2
    assert seen[2][2][PRIMITIVE_REASON_HEADER.lower()] == "Per-call override"
    assert seen[2][2][PRIMITIVE_RUN_ID_HEADER.lower()] == "run_call_3"

    timeline = client.activity.timeline(THREAD_ID, source="all", limit=20)
    assert len(timeline.items) == 1

    feed = client.activity.list(attention=True, limit=10)
    assert len(feed.items) == 1

    actors = client.activity.actors(limit=10)
    assert len(actors.actors) == 1
    assert actors.actors[0].actor.label == "Invoice Bot"

    # with_options(reason=None, run_id=None) clears __init__ defaults
    cleared = client.with_options(reason=None, run_id=None)
    cleared.activity.actors(limit=5)
    assert PRIMITIVE_REASON_HEADER.lower() not in seen[-1][2]
    assert PRIMITIVE_RUN_ID_HEADER.lower() not in seen[-1][2]

    # Case-insensitive override: kwarg beats lowercased extra_headers without duplicates
    scoped.activity.actors(
        limit=5,
        extra_headers={"x-primitive-reason": "from_extra"},
        reason="from_kwarg",
    )
    assert seen[-1][2][PRIMITIVE_REASON_HEADER.lower()] == "from_kwarg"

    with pytest.raises(ValueError, match="CSV"):
        client.activity.list(format_="csv")


def test_activity_since_until_accepts_datetime_and_iso_strings() -> None:
    seen_queries: list[tuple[str, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_queries.append((request.url.path, dict(request.url.params)))
        if request.url.path == "/v1/activity/mail":
            return httpx.Response(
                200,
                json={"success": True, "data": {"items": [], "next_cursor": None}},
            )
        if request.url.path == "/v1/activity/mail/actors":
            return httpx.Response(
                200,
                json={"success": True, "data": {"actors": []}},
            )
        return httpx.Response(404, json={"success": False, "error": {"code": "not_found"}})

    client = PrimitiveClient(
        "prim_test_key",
        api_base_url_1="https://api.example.test/v1",
        api_base_url_2="https://api.example.test/v1",
        httpx_args={"transport": httpx.MockTransport(handler)},
    )

    dt_since = datetime.datetime(2026, 12, 1, 0, 0, tzinfo=datetime.UTC)
    dt_until = datetime.datetime(2026, 12, 5, 12, 30, tzinfo=datetime.UTC)

    client.activity.list(
        since="2026-12-01T00:00:00Z",
        until=dt_until,
    )
    client.activity.actors(
        since=dt_since,
        until="2026-12-05T12:30:00+00:00",
    )

    async def run_async() -> None:
        await client.activity.alist(
            since="2026-12-02T00:00:00Z",
            until="2026-12-04T00:00:00Z",
        )
        await client.activity.aactors(
            since="2026-12-02T00:00:00Z",
            until=dt_until,
        )

    asyncio.run(run_async())

    assert len(seen_queries) == 4
    assert seen_queries[0][0] == "/v1/activity/mail"
    assert seen_queries[0][1]["since"].startswith("2026-12-01T00:00:00")
    assert seen_queries[0][1]["until"].startswith("2026-12-05T12:30:00")
    assert seen_queries[1][0] == "/v1/activity/mail/actors"
    assert seen_queries[1][1]["since"].startswith("2026-12-01T00:00:00")
    assert seen_queries[1][1]["until"].startswith("2026-12-05T12:30:00")
    assert seen_queries[2][0] == "/v1/activity/mail"
    assert seen_queries[2][1]["since"].startswith("2026-12-02T00:00:00")
    assert seen_queries[3][0] == "/v1/activity/mail/actors"
    assert seen_queries[3][1]["since"].startswith("2026-12-02T00:00:00")

    with pytest.raises(ValueError):
        client.activity.list(since="not-a-timestamp")
    with pytest.raises(ValueError):
        client.activity.actors(until="not-a-timestamp")
    with pytest.raises(ValueError):
        asyncio.run(client.activity.alist(since="bad-date"))
    with pytest.raises(ValueError):
        asyncio.run(client.activity.aactors(until="bad-date"))


def test_with_options_propagates_to_sync_conversation() -> None:
    seen: list[dict[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append({k.lower(): v for k, v in request.headers.items()})
        return httpx.Response(
            200,
            json={
                "success": True,
                "data": {
                    "thread_id": THREAD_ID,
                    "subject": "Invoice",
                    "messages": [],
                    "message_count": 0,
                    "truncated": False,
                    "cursor": "cur_1",
                    "has_more": False,
                },
            },
        )

    client = PrimitiveClient(
        "prim_test_key",
        api_base_url_1="https://api.example.test/v1",
        api_base_url_2="https://api.example.test/v1",
        reason="Default sync reason",
        run_id="run_default_sync",
        httpx_args={"transport": httpx.MockTransport(handler)},
    )

    scoped = client.with_options(reason="Scoped sync reason", run_id="run_scoped_sync")
    result = sync_conversation(scoped, EMAIL_ID)
    assert result.cursor == "cur_1"
    assert seen[0][PRIMITIVE_REASON_HEADER.lower()] == "Scoped sync reason"
    assert seen[0][PRIMITIVE_RUN_ID_HEADER.lower()] == "run_scoped_sync"

    cleared = client.with_options(reason=None, run_id=None)
    sync_conversation(cleared, EMAIL_ID)
    assert PRIMITIVE_REASON_HEADER.lower() not in seen[1]
    assert PRIMITIVE_RUN_ID_HEADER.lower() not in seen[1]


def test_with_options_propagates_to_events() -> None:
    fixture = json.loads(
        (Path(__file__).parents[2] / "test-fixtures/local-event-receiver.json").read_text()
    )
    seen: list[tuple[str, dict[str, str]]] = []

    async def fetch(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.path, {k.lower(): v for k, v in request.headers.items()}))
        if request.url.path.endswith("/pull"):
            data: object = {
                "delivery": fixture["delivery"],
                "backlog": 0,
                "gap_count": 0,
                "last_gap_reason": None,
                "retention_seconds": 86400,
                "handler_timeout_seconds": 30,
            }
        elif request.url.path.endswith("/complete"):
            data = {"result": "completed"}
        else:
            data = {
                "id": "endpoint-1",
                "kind": "pull",
                "receiver_capabilities": {
                    "completion_modes": ["sdk"],
                    "stream_protocols": ["primitive.events.v1"],
                },
            }
        return httpx.Response(200, json={"success": True, "data": data})

    async def scenario() -> None:
        client = PrimitiveClient(
            "pconn_test_key",
            api_base_url_1="https://api.example.test/v1",
            api_base_url_2="https://api.example.test/v1",
            reason="Default events reason",
            run_id="run_default_events",
            httpx_args={"transport": httpx.MockTransport(fetch)},
        )

        scoped = client.with_options(
            reason="Scoped events reason",
            run_id="run_scoped_events",
        )
        delivery = await scoped.events.wait(subscription="scoped_sub", transport="poll")
        assert delivery is not None
        await delivery.ack()

        assert len(seen) == 3
        for _, headers in seen:
            assert headers[PRIMITIVE_REASON_HEADER.lower()] == "Scoped events reason"
            assert headers[PRIMITIVE_RUN_ID_HEADER.lower()] == "run_scoped_events"

        seen.clear()
        cleared = client.with_options(reason=None, run_id=None)
        delivery2 = await cleared.events.wait(subscription="cleared_sub", transport="poll")
        assert delivery2 is not None
        await delivery2.ack()

        assert len(seen) == 3
        for _, headers in seen:
            assert PRIMITIVE_REASON_HEADER.lower() not in headers
            assert PRIMITIVE_RUN_ID_HEADER.lower() not in headers

    asyncio.run(scenario())


def test_client_module_all_exports() -> None:
    client_mod = importlib.import_module("primitive.client")
    for name in (
        "GRANT_FORBIDDEN_CODE",
        "GrantForbiddenError",
        "RateLimit",
        "SemanticSearchResponse",
    ):
        assert name in client_mod.__all__
        assert hasattr(client_mod, name)
