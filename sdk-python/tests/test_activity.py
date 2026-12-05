from __future__ import annotations

import httpx2
import pytest

from primitive import (
    PRIMITIVE_REASON_HEADER,
    PRIMITIVE_RUN_ID_HEADER,
    PrimitiveClient,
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

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(
            (
                request.method,
                request.url.path,
                {k.lower(): v for k, v in request.headers.items()},
            ),
        )
        path = request.url.path
        if request.method == "POST" and path == f"/v1/threads/{THREAD_ID}/activities":
            return httpx2.Response(
                201,
                json={
                    "success": True,
                    "data": {"activity": SAMPLE_ACTIVITY, "updated": False},
                },
            )
        if request.method == "POST" and path == f"/v1/emails/{EMAIL_ID}/activities":
            return httpx2.Response(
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
            return httpx2.Response(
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
            return httpx2.Response(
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
            return httpx2.Response(
                200,
                json={
                    "success": True,
                    "data": {"items": [SAMPLE_ACTIVITY], "next_cursor": None},
                },
            )
        if request.method == "GET" and path == "/v1/activity/mail/actors":
            return httpx2.Response(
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
        return httpx2.Response(404, json={"success": False, "error": {"code": "not_found", "message": "not found"}})

    transport = httpx2.MockTransport(handler)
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
