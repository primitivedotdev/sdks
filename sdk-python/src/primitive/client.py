from __future__ import annotations

import contextlib
import contextvars
import copy
import json
import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass, field
from http import HTTPStatus
from typing import Any, Literal, TypedDict, cast
from uuid import UUID

import httpx
from dateutil.parser import isoparse

from .activity import (
    PRIMITIVE_REASON_HEADER,
    PRIMITIVE_RUN_ID_HEADER,
    ActivityResource,
    validate_activity_reason,
    validate_activity_run_id,
)
from .api import (
    DEFAULT_API_BASE_URL_1,
    DEFAULT_API_BASE_URL_2,
    AuthenticatedClient,
)
from .api.api.search.semantic_search import (
    asyncio_detailed as semantic_search_async_detailed,
)
from .api.api.search.semantic_search import (
    sync_detailed as semantic_search_sync_detailed,
)
from .api.api.sending.reply_to_email import (
    asyncio_detailed as reply_to_email_async_detailed,
)
from .api.api.sending.reply_to_email import (
    sync_detailed as reply_to_email_sync_detailed,
)
from .api.api.sending.send_email import (
    asyncio_detailed as send_email_async_detailed,
)
from .api.api.sending.send_email import sync_detailed as send_email_sync_detailed
from .api.models.error_response import ErrorResponse
from .api.models.reply_input import ReplyInput as ApiReplyInput
from .api.models.reply_to_email_response_200 import ReplyToEmailResponse200
from .api.models.semantic_search_input import (
    SemanticSearchInput as ApiSemanticSearchInput,
)
from .api.models.semantic_search_input_corpus_item import (
    SemanticSearchInputCorpusItem,
)
from .api.models.semantic_search_input_include_item import (
    SemanticSearchInputIncludeItem,
)
from .api.models.semantic_search_input_mode import SemanticSearchInputMode
from .api.models.semantic_search_meta import (
    SemanticSearchMeta as ApiSemanticSearchMeta,
)
from .api.models.semantic_search_response_200 import SemanticSearchResponse200
from .api.models.semantic_search_result import (
    SemanticSearchResult as ApiSemanticSearchResult,
)
from .api.models.send_email_response_200 import SendEmailResponse200
from .api.models.send_mail_idempotency_replay import (
    SendMailIdempotencyReplay as ApiSendMailIdempotencyReplay,
)
from .api.models.send_mail_input import SendMailInput as ApiSendMailInput
from .api.models.send_mail_result import SendMailResult as ApiSendMailResult
from .api.types import UNSET
from .event_receiver import EventsResource
from .received_email import ReceivedEmail, format_address

EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
DISPLAY_EMAIL_REGEX = re.compile(r"^.+<[^\s@]+@[^\s@]+\.[^\s@]+>$")
MAX_FROM_HEADER_LENGTH = 998
MAX_TO_HEADER_LENGTH = 320


def _pop_header_ci(headers: dict[str, str], name: str) -> None:
    target = name.lower()
    for key in [k for k in headers if k.lower() == target]:
        del headers[key]


def _set_header_ci(headers: dict[str, str], name: str, value: str) -> None:
    _pop_header_ci(headers, name)
    headers[name] = value


def _merge_headers_ci(
    target: dict[str, str],
    source: Mapping[str, str] | None,
) -> None:
    if not source:
        return
    for key, value in source.items():
        _set_header_ci(target, key, value)


@dataclass(frozen=True, slots=True)
class _PerCallOptions:
    """Per-call HTTP options resolved from with_options defaults plus kwargs."""

    timeout: float | None = None
    extra_headers: dict[str, str] | None = None
    cleared_headers: frozenset[str] = frozenset()
    idempotency_key: str | None = None


@dataclass(frozen=True, slots=True)
class _ClientDefaults:
    """Defaults set via with_options; per-call kwargs override these."""

    timeout: httpx.Timeout | None = None
    extra_headers: dict[str, str] = field(default_factory=dict)
    cleared_headers: frozenset[str] = frozenset()


_per_call_options_var: contextvars.ContextVar[_PerCallOptions | None] = (
    contextvars.ContextVar("primitive_per_call_options", default=None)
)


def _apply_per_call_options_to_request(request: httpx.Request) -> None:
    """Mutate an in-flight httpx.Request to apply the active per-call options.

    Reads from the contextvar so the same request hook works for sync and async.
    Idempotent: if no options are set in the current context, this is a no-op.
    """
    opts = _per_call_options_var.get()
    if opts is None:
        return
    for name in opts.cleared_headers:
        request.headers.pop(name, None)
    if opts.extra_headers:
        for key, value in opts.extra_headers.items():
            request.headers[key] = value
    if opts.idempotency_key:
        request.headers["Idempotency-Key"] = opts.idempotency_key
    if opts.timeout is not None:
        request.extensions["timeout"] = httpx.Timeout(opts.timeout).as_dict()


def _sync_request_hook(request: httpx.Request) -> None:
    _apply_per_call_options_to_request(request)


async def _async_request_hook(request: httpx.Request) -> None:
    _apply_per_call_options_to_request(request)


def _install_request_hooks(api_client: AuthenticatedClient) -> None:
    """Eagerly construct the httpx clients and attach our request hook.

    Done once at PrimitiveClient init so that customer-supplied clients
    installed later via set_httpx_client also have hooks attached when we
    re-call this. The append is idempotent (same callable identity check).
    """
    sync_client = api_client.get_httpx_client()
    async_client = api_client.get_async_httpx_client()
    sync_hooks = sync_client.event_hooks.setdefault("request", [])
    if _sync_request_hook not in sync_hooks:
        sync_hooks.append(_sync_request_hook)
    async_hooks = async_client.event_hooks.setdefault("request", [])
    if _async_request_hook not in async_hooks:
        async_hooks.append(_async_request_hook)


class _NotGiven:
    """Sentinel for ``with_options`` to distinguish 'leave as-is' from 'reset'."""

    _instance: _NotGiven | None = None

    def __new__(cls) -> _NotGiven:
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

    def __repr__(self) -> str:
        return "NOT_GIVEN"

    def __bool__(self) -> bool:
        return False


_NOT_GIVEN = _NotGiven()


def _compose_options(
    defaults: _ClientDefaults,
    *,
    timeout: float | None,
    extra_headers: dict[str, str] | None,
    idempotency_key: str | None,
    reason: str | None = None,
    run_id: str | None = None,
) -> _PerCallOptions | None:
    """Merge with_options defaults with per-call kwargs (per-call wins)."""
    final_timeout: float | None
    if timeout is not None:
        final_timeout = timeout
    elif defaults.timeout is not None:
        # Pull a single read timeout out of the httpx.Timeout for the hook.
        # An all-None Timeout (from with_options(timeout=None)) is treated
        # as "no per-call override" because there is nothing to apply.
        read_value = defaults.timeout.read
        final_timeout = read_value if read_value is not None else None
    else:
        final_timeout = None

    final_extra_headers: dict[str, str] = {}
    _merge_headers_ci(final_extra_headers, defaults.extra_headers)
    _merge_headers_ci(final_extra_headers, extra_headers)
    if reason is not None:
        _set_header_ci(
            final_extra_headers,
            PRIMITIVE_REASON_HEADER,
            validate_activity_reason(reason),
        )
    if run_id is not None:
        _set_header_ci(
            final_extra_headers,
            PRIMITIVE_RUN_ID_HEADER,
            validate_activity_run_id(run_id),
        )

    final_cleared = defaults.cleared_headers
    if (
        final_timeout is None
        and not final_extra_headers
        and not final_cleared
        and not idempotency_key
    ):
        return None

    return _PerCallOptions(
        timeout=final_timeout,
        extra_headers=final_extra_headers or None,
        cleared_headers=final_cleared,
        idempotency_key=idempotency_key or None,
    )


@dataclass(frozen=True)
class SendThread:
    in_reply_to: str | None = None
    references: list[str] | None = None


class _OptionalSendAttachment(TypedDict, total=False):
    content_type: str


class SendAttachment(_OptionalSendAttachment):
    filename: str
    content_base64: str


SendIdempotencyKeySource = Literal["explicit", "auto_content", "function_trigger"]


@dataclass(frozen=True)
class SendIdempotency:
    """Why a send was answered with an existing send instead of being made.

    Present on ``SendResult`` only when ``idempotent_replay`` is true:
    nothing was sent for that request.
    """

    # ``explicit``: the request carried an idempotency key.
    # ``auto_content``: it carried none, so the API derived one from the
    # request content (recipients included) and a fixed 5-minute window.
    # ``function_trigger``: a keyless send made by a Function; the key came
    # from the content, the Function and the email or event that invoked it.
    key_source: SendIdempotencyKeySource
    # The send this request collapsed onto. Same value as ``SendResult.id``.
    original_sent_email_id: str
    # When that send was created (ISO 8601).
    original_created_at: str | None
    # Length of the content window (300) when an ``auto_content`` key matched
    # on content. None for ``explicit`` and ``function_trigger`` keys, which
    # have no window, and for a keyless reply matched because its parent
    # already has a reply (``dedup_reason == "parent_already_replied"``).
    window_seconds: int | None
    # Always True. The object is absent on a request that sent.
    replayed: bool = True


@dataclass(frozen=True)
class SendResult:
    id: str
    status: str
    accepted: list[str]
    rejected: list[str]
    #: None when a replayed send was stored without one.
    client_idempotency_key: str | None
    #: None when a replayed send was stored without one.
    request_id: str | None
    content_hash: str
    queue_id: str | None
    # True when the response replays a previously-recorded send keyed
    # by ``client_idempotency_key`` (same key, same canonical payload).
    # False on a fresh send and on gate-denied responses.
    idempotent_replay: bool = False
    delivery_status: str | None = None
    smtp_response_code: int | None = None
    smtp_response_text: str | None = None
    # Echoed requested execution time on a ``scheduled`` response
    # (ISO 8601). None on immediate sends.
    scheduled_at: str | None = None
    # Present only when ``idempotent_replay`` is true. Says how the key that
    # matched was derived and which earlier send answered this request.
    idempotency: SendIdempotency | None = None
    # Why the response was a replay: ``content_hash_match`` (the idempotency
    # key matched an earlier send) or ``parent_already_replied`` (a keyless
    # reply to an email that already has a reply). None on a fresh send.
    dedup_reason: str | None = None


@dataclass(frozen=True)
class RateLimit:
    """The ``ratelimit-*`` headers on a 429.

    They describe the limiter that rejected the request (the API limit, a send
    cap, or a per-resource limit) with that limiter's own window, so ``limit``
    and ``policy`` can differ from the API budget that successful responses
    report. Each field is ``None`` when its header is absent: some limiters
    report only a wait, in ``Retry-After``.
    """

    # ``ratelimit-limit``: the rejecting limiter's limit.
    limit: int | None = None
    # ``ratelimit-remaining``: requests left in that limiter.
    remaining: int | None = None
    # ``ratelimit-reset``: Unix time in seconds when that limiter resets.
    reset: int | None = None
    # ``ratelimit-policy``: that limiter as ``limit;w=seconds``.
    policy: str | None = None


class PrimitiveAPIError(Exception):
    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        code: str | None = None,
        gates: list[dict[str, Any]] | None = None,
        request_id: str | None = None,
        retry_after: int | None = None,
        details: dict[str, Any] | None = None,
        payload: Any = None,
        rate_limit: RateLimit | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.gates = gates
        self.request_id = request_id
        self.retry_after = retry_after
        self.details = details
        self.payload = payload
        # The rejecting limiter's ``ratelimit-*`` headers on a 429. None on
        # other statuses, and on a 429 that carried none of those headers.
        self.rate_limit = rate_limit



GRANT_FORBIDDEN_CODE = "grant_forbidden"


class GrantForbiddenError(PrimitiveAPIError):
    """A 403 ``grant_forbidden``: the credential's grant lacks a permission.

    Returned when the credential's grant does not include a permission the
    operation requires; ``permission`` and ``reason`` say which one and why.
    It is a ``PrimitiveAPIError``, so existing ``except PrimitiveAPIError``
    handlers keep catching it. Fields the server omitted are ``None``.
    """

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        code: str | None = None,
        gates: list[dict[str, Any]] | None = None,
        request_id: str | None = None,
        retry_after: int | None = None,
        details: dict[str, Any] | None = None,
        payload: Any = None,
        rate_limit: RateLimit | None = None,
    ) -> None:
        super().__init__(
            message,
            status_code=status_code,
            code=code or GRANT_FORBIDDEN_CODE,
            gates=gates,
            request_id=request_id,
            retry_after=retry_after,
            details=details,
            payload=payload,
            rate_limit=rate_limit,
        )
        raw: dict[str, Any] = details if isinstance(details, dict) else {}

        def text(key: str) -> str | None:
            value = raw.get(key)
            return value if isinstance(value, str) else None

        # The permission the operation requires, such as ``mail:send``.
        self.permission: str | None = text("permission")
        # The kind of credential that was refused, such as ``org_key``.
        self.credential_kind: str | None = text("credential_kind")
        self.grant_template_key: str | None = text("grant_template_key")
        self.credential_grant_id: str | None = text("credential_grant_id")
        self.catalog_version: str | None = text("catalog_version")
        # Why the grant refused, such as ``permission_missing``.
        self.reason: str | None = text("reason")
        # A further permission the operation requires, when that one is missing.
        self.missing: str | None = text("missing")
        resource = raw.get("resource")
        self.resource: dict[str, str] | None = None
        if isinstance(resource, dict):
            resource_type = cast(dict[str, Any], resource).get("type")
            resource_id = cast(dict[str, Any], resource).get("id")
            if isinstance(resource_type, str) and isinstance(resource_id, str):
                self.resource = {"type": resource_type, "id": resource_id}


def _api_error_class(code: object) -> type[PrimitiveAPIError]:
    return GrantForbiddenError if code == GRANT_FORBIDDEN_CODE else PrimitiveAPIError


def _validate_address_header(field_name: str, value: str) -> None:
    value_length = len(value.strip())
    max_length = (
        MAX_FROM_HEADER_LENGTH if field_name == "from" else MAX_TO_HEADER_LENGTH
    )
    if value_length < 3:
        raise ValueError(f"{field_name} must be at least 3 characters")
    if value_length > max_length:
        raise ValueError(f"{field_name} must be at most {max_length} characters")


def _validate_email_address(field_name: str, value: str) -> None:
    if not EMAIL_REGEX.fullmatch(value) and not DISPLAY_EMAIL_REGEX.fullmatch(value):
        raise ValueError(f"{field_name} must be a valid email address")


def _build_reply_input(
    *,
    body_text: str | None,
    body_html: str | None,
    from_email: str | None,
    attachments: list[SendAttachment] | None,
    wait: bool | None,
) -> ApiReplyInput:
    """Build the small ReplyInput body the server's reply endpoint expects.

    Recipients, subject, and threading headers are derived server-side
    from the inbound row, so this body only carries caller-controlled
    reply fields.
    """
    payload: dict[str, Any] = {}
    if body_text is not None:
        payload["body_text"] = body_text
    if body_html is not None:
        payload["body_html"] = body_html
    if from_email is not None:
        payload["from"] = from_email
    if attachments is not None:
        payload["attachments"] = attachments
    if wait is not None:
        payload["wait"] = wait
    return ApiReplyInput.from_dict(payload)


def _unwrap_reply_response(response: Any) -> SendResult:
    """Map a reply_to_email response into the public SendResult shape.

    Reply responses share the SendMailResult envelope with send_email,
    so the success path delegates to _map_send_result for a single
    source of truth on field-name normalization.
    """
    if response.status_code == HTTPStatus.OK and isinstance(
        response.parsed,
        ReplyToEmailResponse200,
    ):
        if response.parsed.data is UNSET:
            raise PrimitiveAPIError(
                "Primitive API returned no send result",
                status_code=int(response.status_code),
                payload=response.content,
            )
        return _map_send_result(cast(ApiSendMailResult, response.parsed.data))

    _raise_api_error(response)
    raise AssertionError("unreachable")


def _build_send_input(
    *,
    from_email: str,
    to: str,
    subject: str,
    body_text: str | None = None,
    body_html: str | None = None,
    thread: SendThread | None = None,
    wait: bool | None = None,
    wait_timeout_ms: int | None = None,
    scheduled_at: str | None = None,
) -> ApiSendMailInput:
    _validate_address_header("from", from_email)
    _validate_address_header("to", to)
    _validate_email_address("to", to)

    if subject.strip() == "":
        raise ValueError("subject must be a non-empty string")

    if not body_text and not body_html:
        raise ValueError("one of body_text or body_html is required")

    if wait_timeout_ms is not None and not 1000 <= wait_timeout_ms <= 30000:
        raise ValueError("wait_timeout_ms must be between 1000 and 30000")

    # Time-window bounds (future, <= 30 days) are left to the server so a
    # skewed client clock can't reject a valid request; the structural
    # incompatibility below is clock-independent.
    if scheduled_at is not None and wait:
        raise ValueError(
            "wait cannot be combined with scheduled_at "
            "(a scheduled send resolves after this request completes)"
        )

    payload: dict[str, Any] = {
        "from": from_email,
        "to": to,
        "subject": subject,
    }
    if body_text is not None:
        payload["body_text"] = body_text
    if body_html is not None:
        payload["body_html"] = body_html

    if thread is not None:
        if thread.in_reply_to:
            payload["in_reply_to"] = thread.in_reply_to
        if thread.references:
            payload["references"] = thread.references
    if wait is not None:
        payload["wait"] = wait
    if wait_timeout_ms is not None:
        payload["wait_timeout_ms"] = wait_timeout_ms
    if scheduled_at is not None:
        payload["scheduled_at"] = scheduled_at

    return ApiSendMailInput.from_dict(payload)


def _coerce_error_payload(content: Any) -> dict[str, Any] | None:
    """Best-effort fallback for response shapes the generated client did not parse.

    The generated SDK only typed the status codes declared in the OpenAPI spec.
    Anything else (today, the most common one is 429) lands here as raw bytes
    and would otherwise raise an opaque "Primitive API request failed".
    """
    if content is None:
        return None
    raw = bytes(content) if not isinstance(content, (str, bytes)) else content
    if isinstance(raw, str):
        raw = raw.encode("utf-8", errors="replace")
    if not raw:
        return None
    try:
        decoded = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        return None
    return decoded if isinstance(decoded, dict) else None


def _retry_after_from_headers(headers: Any) -> int | None:
    if headers is None:
        return None
    try:
        raw = headers.get("retry-after") or headers.get("Retry-After")
    except AttributeError:
        return None
    if raw is None:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _header_value(headers: Any, name: str) -> str | None:
    if headers is None:
        return None
    try:
        value = headers.get(name)
        if value is None:
            # Plain dicts are case-sensitive; httpx headers are not.
            value = next(
                (v for k, v in headers.items() if str(k).lower() == name),
                None,
            )
    except AttributeError:
        return None
    return None if value is None else str(value).strip()


def _int_header(headers: Any, name: str) -> int | None:
    raw = _header_value(headers, name)
    if raw is None or not raw.isdigit():
        return None
    return int(raw)


def _rate_limit_from_headers(status_code: int, headers: Any) -> RateLimit | None:
    # On a 429 the ``ratelimit-*`` headers describe the limiter that rejected
    # the request. On other statuses they describe the API budget instead, so
    # they are not attached to those errors.
    if status_code != 429:
        return None
    rate_limit = RateLimit(
        limit=_int_header(headers, "ratelimit-limit"),
        remaining=_int_header(headers, "ratelimit-remaining"),
        reset=_int_header(headers, "ratelimit-reset"),
        policy=_header_value(headers, "ratelimit-policy") or None,
    )
    if rate_limit == RateLimit():
        return None
    return rate_limit


def _raise_api_error(response: Any) -> None:
    status_code = int(response.status_code)
    parsed = response.parsed
    headers = getattr(response, "headers", None)
    retry_after = _retry_after_from_headers(headers)
    rate_limit = _rate_limit_from_headers(status_code, headers)

    if isinstance(parsed, ErrorResponse):
        gates = (
            [gate.to_dict() for gate in parsed.error.gates]
            if parsed.error.gates is not UNSET and parsed.error.gates
            else None
        )
        request_id = (
            cast(str, parsed.error.request_id)
            if parsed.error.request_id is not UNSET
            else None
        )
        details = (
            cast(Any, parsed.error.details).to_dict()
            if parsed.error.details is not UNSET
            else None
        )
        raise _api_error_class(parsed.error.code.value)(
            parsed.error.message,
            status_code=status_code,
            code=parsed.error.code.value,
            gates=gates,
            request_id=request_id,
            retry_after=retry_after,
            rate_limit=rate_limit,
            details=details,
            payload=parsed.to_dict(),
        )

    fallback = _coerce_error_payload(getattr(response, "content", None))
    if fallback is not None and isinstance(fallback.get("error"), dict):
        err = fallback["error"]
        raise _api_error_class(err.get("code"))(
            str(err.get("message") or "Primitive API request failed"),
            status_code=status_code,
            code=err.get("code"),
            gates=err.get("gates"),
            request_id=err.get("request_id"),
            retry_after=retry_after,
            rate_limit=rate_limit,
            details=err.get("details"),
            payload=fallback,
        )

    raise PrimitiveAPIError(
        "Primitive API request failed",
        status_code=status_code,
        retry_after=retry_after,
        rate_limit=rate_limit,
        payload=fallback if fallback is not None else parsed,
    )


def _map_send_result(result: ApiSendMailResult) -> SendResult:
    queue_id: str | None = (
        None if result.queue_id is UNSET else cast(str, result.queue_id)
    )
    delivery_status: str | None = (
        None
        if result.delivery_status is UNSET
        else cast(Any, result.delivery_status).value
    )
    smtp_response_code: int | None = (
        None
        if result.smtp_response_code is UNSET
        else cast(int | None, result.smtp_response_code)
    )
    smtp_response_text: str | None = (
        None
        if result.smtp_response_text is UNSET
        else cast(str, result.smtp_response_text)
    )
    scheduled_at: str | None = (
        None
        if result.scheduled_at is UNSET
        else cast(Any, result.scheduled_at).isoformat()
    )
    replay = result.idempotency
    idempotency: SendIdempotency | None = None
    if isinstance(replay, ApiSendMailIdempotencyReplay):
        idempotency = SendIdempotency(
            key_source=replay.key_source.value,
            original_sent_email_id=str(replay.original_sent_email_id),
            original_created_at=(
                None
                if replay.original_created_at is None
                else replay.original_created_at.isoformat()
            ),
            window_seconds=replay.window_seconds,
        )
    dedup_reason: str | None = (
        result.dedup_reason if isinstance(result.dedup_reason, str) else None
    )
    return SendResult(
        id=result.id,
        status=result.status.value,
        accepted=result.accepted,
        rejected=result.rejected,
        client_idempotency_key=result.client_idempotency_key,
        request_id=result.request_id,
        content_hash=result.content_hash,
        queue_id=queue_id,
        idempotent_replay=result.idempotent_replay,
        idempotency=idempotency,
        dedup_reason=dedup_reason,
        delivery_status=delivery_status,
        smtp_response_code=smtp_response_code,
        smtp_response_text=smtp_response_text,
        scheduled_at=scheduled_at,
    )


def _build_forward_text(email: ReceivedEmail, intro: str | None) -> str:
    parts = []
    if intro:
        parts.extend([intro.strip(), ""])

    parts.extend(
        [
            "---------- Forwarded message ----------",
            f"From: {format_address(email.sender)}",
            f"To: {email.raw.email.headers.to}",
            f"Subject: {email.subject or ''}",
        ]
    )

    if email.raw.email.headers.date:
        parts.append(f"Date: {email.raw.email.headers.date}")
    if email.thread.message_id:
        parts.append(f"Message-ID: {email.thread.message_id}")

    parts.extend(["", email.text or ""])
    return "\n".join(parts).rstrip()


def _resolve_reply_payload(
    text: str | dict[str, Any],
) -> tuple[
    str | None,
    str | None,
    str | None,
    list[SendAttachment] | None,
    bool | None,
]:
    """Normalize a reply input into caller-controlled reply fields.

    The high-level ``reply()`` accepts either a bare string (treated as
    text) or a dict with ``text`` / ``html`` / ``from`` /
    ``attachments`` / ``wait``. ``subject`` is intentionally not
    accepted; a custom subject silently breaks Gmail's threading because
    Gmail's Conversation View needs a normalized-subject match in
    addition to References.
    """
    payload = {"text": text} if isinstance(text, str) else text
    # Reject subject before the empty-body check so a caller passing
    # ONLY a subject (e.g. `client.reply(email, {"subject": "X"})`)
    # gets the informative subject-rejection message instead of the
    # generic "reply requires text or html".
    if "subject" in payload:
        raise ValueError(
            "subject overrides are not supported on reply: a custom subject "
            "breaks Gmail's threading. Use client.send() if you need full control.",
        )
    body_text = payload.get("text")
    body_html = payload.get("html")
    if not body_text and not body_html:
        raise ValueError("reply requires text or html")
    raw_from = payload.get("from")
    raw_attachments = payload.get("attachments")
    raw_wait = payload.get("wait")
    return (
        body_text if isinstance(body_text, str) else None,
        body_html if isinstance(body_html, str) else None,
        raw_from if isinstance(raw_from, str) else None,
        cast(list[SendAttachment], raw_attachments)
        if isinstance(raw_attachments, list)
        else None,
        raw_wait if isinstance(raw_wait, bool) else None,
    )


@dataclass(frozen=True)
class SemanticSearchResponse:
    """A page of semantic-search results plus pagination meta.

    Returned by :meth:`PrimitiveClient.semantic_search`. ``data`` is the
    ranked rows; ``meta.cursor`` is non-null when there is another page.
    """

    data: list[ApiSemanticSearchResult]
    meta: ApiSemanticSearchMeta


def _build_semantic_search_input(
    *,
    query: str,
    mode: str = "hybrid",
    corpus: list[str] | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    include: list[str] | None = None,
    limit: int = 10,
    cursor: str | None = None,
) -> ApiSemanticSearchInput:
    # Pass every field to the constructor so the attrs validators /
    # converters run for the request object. Mutating fields after
    # construction would bypass them.
    return ApiSemanticSearchInput(
        query=query,
        mode=SemanticSearchInputMode(mode),
        limit=limit,
        corpus=(
            [SemanticSearchInputCorpusItem(c) for c in corpus]
            if corpus is not None
            else UNSET
        ),
        # isoparse (python-dateutil) accepts the full ISO-8601 grammar,
        # which is wider than datetime.fromisoformat, so caller-supplied
        # dates keep parsing as they did before.
        date_from=isoparse(date_from) if date_from is not None else UNSET,
        date_to=isoparse(date_to) if date_to is not None else UNSET,
        include=(
            [SemanticSearchInputIncludeItem(i) for i in include]
            if include is not None
            else UNSET
        ),
        cursor=cursor if cursor is not None else UNSET,
    )


class PrimitiveClient:
    _defaults: _ClientDefaults

    def __init__(
        self,
        api_key: str | None = None,
        *,
        api_base_url_1: str | None = None,
        api_base_url_2: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        **client_kwargs: Any,
    ) -> None:
        # The dual-host rename moved `base_url` to `api_base_url_1`.
        # Without this guard, a caller still passing `base_url=...`
        # would have the value swallowed by **client_kwargs and then
        # forwarded into AuthenticatedClient(base_url=api_base_url_1,
        # **client_kwargs), yielding a confusing "got multiple values
        # for keyword argument 'base_url'" traceback pointing at
        # internal SDK code. Catch it here and raise a clear error
        # that names the rename explicitly.
        if "base_url" in client_kwargs:
            raise TypeError(
                "PrimitiveClient no longer accepts `base_url`; the dual-host "
                "rename split it into `api_base_url_1` (primary API host) and "
                "`api_base_url_2` (attachments-supporting message host). Pass "
                "`api_base_url_1=...` instead of `base_url=...`.",
            )
        resolved_key = api_key
        resolved_base_1 = api_base_url_1 or DEFAULT_API_BASE_URL_1
        resolved_base_2 = api_base_url_2 or DEFAULT_API_BASE_URL_2
        if resolved_key is None:
            from .access_pass import resolve_access_pass_auth

            resolved = resolve_access_pass_auth(api_base_url=api_base_url_1)
            resolved_key = resolved.api_key
            if api_base_url_1 is None:
                resolved_base_1 = resolved.api_base_url
            if api_base_url_2 is None:
                resolved_base_2 = resolved.api_base_url

        if reason is not None or run_id is not None:
            existing_headers = client_kwargs.get("headers")
            merged_init_headers: dict[str, str] = {}
            if isinstance(existing_headers, Mapping):
                _merge_headers_ci(
                    merged_init_headers,
                    {str(k): str(v) for k, v in existing_headers.items()},
                )
            if reason is not None:
                _set_header_ci(
                    merged_init_headers,
                    PRIMITIVE_REASON_HEADER,
                    validate_activity_reason(reason),
                )
            if run_id is not None:
                _set_header_ci(
                    merged_init_headers,
                    PRIMITIVE_RUN_ID_HEADER,
                    validate_activity_run_id(run_id),
                )
            client_kwargs = {**client_kwargs, "headers": merged_init_headers}

        # The primary AuthenticatedClient targets api_base_url_1 and is
        # what callers passing `client=primitive_client.api_client` to a
        # generated operation get. /send-mail and /emails/{id}/reply route
        # to the host-2 client via api_send_client; the send() / reply()
        # wrappers below pick the right client internally. Customers don't
        # see the split.
        self.api_client = AuthenticatedClient(
            base_url=resolved_base_1,
            token=resolved_key,
            **client_kwargs,
        )
        self.api_send_client = AuthenticatedClient(
            base_url=resolved_base_2,
            token=resolved_key,
            **client_kwargs,
        )
        self._defaults = _ClientDefaults()
        self.events = EventsResource(
            self.api_client,
            request_context=self._apply_request_options,
        )
        self.activity = ActivityResource(self)
        _install_request_hooks(self.api_client)
        _install_request_hooks(self.api_send_client)

    def with_options(
        self,
        *,
        timeout: float | None | _NotGiven = _NOT_GIVEN,
        extra_headers: dict[str, str] | None = None,
        reason: str | None | _NotGiven = _NOT_GIVEN,
        run_id: str | None | _NotGiven = _NOT_GIVEN,
    ) -> PrimitiveClient:
        """Return a clone of this client with new default request options.

        Per-call kwargs on ``send``/``reply``/``forward`` still override the defaults
        set here. ``idempotency_key`` is intentionally omitted because it is
        a per-call concern, never a client default.

        ``timeout`` is three-state: omitted leaves the clone's timeout
        unchanged, ``None`` clears any timeout (httpx's "no timeout"), and
        a float sets the timeout. ``extra_headers`` merges on top of the
        clone's current defaults; the merge-only model means there is no
        way to "remove" a header that an earlier ``with_options`` call
        added, so callers who need a clean baseline should construct a
        fresh client.

        The clone shares both underlying clients (``api_client`` for
        host 1 and ``api_send_client`` for host 2, plus their underlying
        httpx clients) with the base; defaults are stored on the
        PrimitiveClient itself, applied per-request via a contextvar.
        """
        if isinstance(timeout, _NotGiven):
            merged_timeout = self._defaults.timeout
        elif timeout is None:
            merged_timeout = httpx.Timeout(None)
        else:
            merged_timeout = httpx.Timeout(timeout)

        merged_headers: dict[str, str] = {}
        _merge_headers_ci(merged_headers, self._defaults.extra_headers)
        _merge_headers_ci(merged_headers, extra_headers)
        cleared_headers = set(self._defaults.cleared_headers)
        if extra_headers:
            for key in extra_headers:
                cleared_headers.discard(key.lower())
        if not isinstance(reason, _NotGiven):
            if reason is None:
                _pop_header_ci(merged_headers, PRIMITIVE_REASON_HEADER)
                cleared_headers.add(PRIMITIVE_REASON_HEADER.lower())
            else:
                _set_header_ci(
                    merged_headers,
                    PRIMITIVE_REASON_HEADER,
                    validate_activity_reason(reason),
                )
                cleared_headers.discard(PRIMITIVE_REASON_HEADER.lower())
        if not isinstance(run_id, _NotGiven):
            if run_id is None:
                _pop_header_ci(merged_headers, PRIMITIVE_RUN_ID_HEADER)
                cleared_headers.add(PRIMITIVE_RUN_ID_HEADER.lower())
            else:
                _set_header_ci(
                    merged_headers,
                    PRIMITIVE_RUN_ID_HEADER,
                    validate_activity_run_id(run_id),
                )
                cleared_headers.discard(PRIMITIVE_RUN_ID_HEADER.lower())

        clone = copy.copy(self)
        clone._defaults = _ClientDefaults(
            timeout=merged_timeout,
            extra_headers=merged_headers,
            cleared_headers=frozenset(cleared_headers),
        )
        clone.events = EventsResource(
            clone.api_client,
            request_context=clone._apply_request_options,
        )
        clone.activity = ActivityResource(clone)
        return clone

    @contextlib.contextmanager
    def _apply_request_options(
        self,
        *,
        api_client: AuthenticatedClient | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
    ) -> Iterator[None]:
        target = api_client or self.api_client
        _install_request_hooks(target)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            yield
        finally:
            _per_call_options_var.reset(token)

    def _set_per_call_options(
        self,
        *,
        timeout: float | None,
        extra_headers: dict[str, str] | None,
        idempotency_key: str | None,
        reason: str | None = None,
        run_id: str | None = None,
    ) -> contextvars.Token[_PerCallOptions | None]:
        """Compose final options and bind them to the contextvar.

        Returns the token so callers can reset() in a finally block.
        """
        opts = _compose_options(
            self._defaults,
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        return _per_call_options_var.set(opts)

    def send(
        self,
        *,
        from_email: str,
        to: str,
        subject: str,
        body_text: str | None = None,
        body_html: str | None = None,
        thread: SendThread | None = None,
        wait: bool | None = None,
        wait_timeout_ms: int | None = None,
        scheduled_at: str | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        # Make sure hooks are present in case the user installed a custom
        # httpx client via api_client.set_httpx_client(...) after init.
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            # /send-mail routes to api_send_client (host 2) so attachment
            # sends work without the customer thinking about it.
            response = send_email_sync_detailed(
                client=self.api_send_client,
                body=_build_send_input(
                    from_email=from_email,
                    to=to,
                    subject=subject,
                    body_text=body_text,
                    body_html=body_html,
                    thread=thread,
                    wait=wait,
                    wait_timeout_ms=wait_timeout_ms,
                    scheduled_at=scheduled_at,
                ),
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            SendEmailResponse200,
        ):
            if response.parsed.data is UNSET:
                raise PrimitiveAPIError(
                    "Primitive API returned no send result",
                    status_code=int(response.status_code),
                    payload=response.content,
                )
            return _map_send_result(cast(ApiSendMailResult, response.parsed.data))

        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def asend(
        self,
        *,
        from_email: str,
        to: str,
        subject: str,
        body_text: str | None = None,
        body_html: str | None = None,
        thread: SendThread | None = None,
        wait: bool | None = None,
        wait_timeout_ms: int | None = None,
        scheduled_at: str | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            # /send-mail routes to api_send_client (host 2).
            response = await send_email_async_detailed(
                client=self.api_send_client,
                body=_build_send_input(
                    from_email=from_email,
                    to=to,
                    subject=subject,
                    body_text=body_text,
                    body_html=body_html,
                    thread=thread,
                    wait=wait,
                    wait_timeout_ms=wait_timeout_ms,
                    scheduled_at=scheduled_at,
                ),
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            SendEmailResponse200,
        ):
            if response.parsed.data is UNSET:
                raise PrimitiveAPIError(
                    "Primitive API returned no send result",
                    status_code=int(response.status_code),
                    payload=response.content,
                )
            return _map_send_result(cast(ApiSendMailResult, response.parsed.data))

        _raise_api_error(response)
        raise AssertionError("unreachable")

    def semantic_search(
        self,
        *,
        query: str,
        mode: Literal["hybrid", "semantic", "keyword"] = "hybrid",
        corpus: list[Literal["inbound", "outbound"]] | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        include: list[Literal["coverage"]] | None = None,
        limit: int = 10,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SemanticSearchResponse:
        """Semantic / hybrid / keyword search across received and sent mail.

        ``POST /v1/semantic-search`` on the search host. Returns ranked
        rows; each row carries the fields it matched, a match-centered
        excerpt, and an additive score breakdown. Page with the prior
        response's ``meta.cursor``.

        Requires the Pro plan and the ``semantic_search_enabled``
        entitlement; otherwise raises :class:`PrimitiveAPIError` with
        ``status_code=403``.
        """
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            # /v1/semantic-search lives on the same worker host as
            # /send-mail, reachable through api_send_client (host 2).
            response = semantic_search_sync_detailed(
                client=self.api_send_client,
                body=_build_semantic_search_input(
                    query=query,
                    mode=mode,
                    corpus=cast("list[str] | None", corpus),
                    date_from=date_from,
                    date_to=date_to,
                    include=cast("list[str] | None", include),
                    limit=limit,
                    cursor=cursor,
                ),
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            SemanticSearchResponse200,
        ):
            return SemanticSearchResponse(
                data=response.parsed.data,
                meta=response.parsed.meta,
            )

        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def asemantic_search(
        self,
        *,
        query: str,
        mode: Literal["hybrid", "semantic", "keyword"] = "hybrid",
        corpus: list[Literal["inbound", "outbound"]] | None = None,
        date_from: str | None = None,
        date_to: str | None = None,
        include: list[Literal["coverage"]] | None = None,
        limit: int = 10,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SemanticSearchResponse:
        """Async variant of :meth:`semantic_search`."""
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await semantic_search_async_detailed(
                client=self.api_send_client,
                body=_build_semantic_search_input(
                    query=query,
                    mode=mode,
                    corpus=cast("list[str] | None", corpus),
                    date_from=date_from,
                    date_to=date_to,
                    include=cast("list[str] | None", include),
                    limit=limit,
                    cursor=cursor,
                ),
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            SemanticSearchResponse200,
        ):
            return SemanticSearchResponse(
                data=response.parsed.data,
                meta=response.parsed.meta,
            )

        _raise_api_error(response)
        raise AssertionError("unreachable")

    def reply(
        self,
        email: ReceivedEmail,
        text: str | dict[str, Any],
        *,
        from_email: str | None = None,
        attachments: list[SendAttachment] | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        """Reply to an inbound email.

        Calls ``POST /emails/{id}/reply`` on the server. Recipients,
        subject (``Re: <parent>``), and threading headers are derived
        server-side from the inbound row. ``text`` can be a bare
        string or a dict with ``text`` / ``html`` / ``from`` /
        ``attachments`` / ``wait``. ``from_email`` and ``attachments``
        are kwarg shorthands for the same overrides.
        ``subject`` is intentionally not accepted because Gmail's
        threading needs a normalized-subject match in addition to
        References.
        """
        body_text, body_html, dict_from, dict_attachments, wait = (
            _resolve_reply_payload(text)
        )
        return self._do_reply(
            email_id=email.id,
            body_text=body_text,
            body_html=body_html,
            from_email=from_email or dict_from,
            attachments=attachments if attachments is not None else dict_attachments,
            wait=wait,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
            timeout=timeout,
            extra_headers=extra_headers,
        )

    async def areply(
        self,
        email: ReceivedEmail,
        text: str | dict[str, Any],
        *,
        from_email: str | None = None,
        attachments: list[SendAttachment] | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        """Async version of :meth:`reply`."""
        body_text, body_html, dict_from, dict_attachments, wait = (
            _resolve_reply_payload(text)
        )
        return await self._ado_reply(
            email_id=email.id,
            body_text=body_text,
            body_html=body_html,
            from_email=from_email or dict_from,
            attachments=attachments if attachments is not None else dict_attachments,
            wait=wait,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
            timeout=timeout,
            extra_headers=extra_headers,
        )

    def _do_reply(
        self,
        *,
        email_id: str,
        body_text: str | None,
        body_html: str | None,
        from_email: str | None,
        attachments: list[SendAttachment] | None,
        wait: bool | None,
        idempotency_key: str | None,
        reason: str | None,
        run_id: str | None,
        timeout: float | None,
        extra_headers: dict[str, str] | None,
    ) -> SendResult:
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = reply_to_email_sync_detailed(
                id=UUID(email_id),
                client=self.api_send_client,
                body=_build_reply_input(
                    body_text=body_text,
                    body_html=body_html,
                    from_email=from_email,
                    attachments=attachments,
                    wait=wait,
                ),
            )
        finally:
            _per_call_options_var.reset(token)
        return _unwrap_reply_response(response)

    async def _ado_reply(
        self,
        *,
        email_id: str,
        body_text: str | None,
        body_html: str | None,
        from_email: str | None,
        attachments: list[SendAttachment] | None,
        wait: bool | None,
        idempotency_key: str | None,
        reason: str | None,
        run_id: str | None,
        timeout: float | None,
        extra_headers: dict[str, str] | None,
    ) -> SendResult:
        _install_request_hooks(self.api_send_client)
        token = self._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await reply_to_email_async_detailed(
                id=UUID(email_id),
                client=self.api_send_client,
                body=_build_reply_input(
                    body_text=body_text,
                    body_html=body_html,
                    from_email=from_email,
                    attachments=attachments,
                    wait=wait,
                ),
            )
        finally:
            _per_call_options_var.reset(token)
        return _unwrap_reply_response(response)

    def forward(
        self,
        email: ReceivedEmail,
        *,
        to: str,
        body_text: str | None = None,
        subject: str | None = None,
        from_email: str | None = None,
        scheduled_at: str | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        # Forward composes the per-call options once at this layer; the
        # inner send() will set its own contextvar token from these same
        # kwargs, which is fine because the token-based reset restores
        # whatever this frame had set when send() returns.
        return self.send(
            from_email=from_email or email.received_by,
            to=to,
            subject=subject or email.forward_subject,
            body_text=_build_forward_text(email, body_text),
            scheduled_at=scheduled_at,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
            timeout=timeout,
            extra_headers=extra_headers,
        )

    async def aforward(
        self,
        email: ReceivedEmail,
        *,
        to: str,
        body_text: str | None = None,
        subject: str | None = None,
        from_email: str | None = None,
        scheduled_at: str | None = None,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> SendResult:
        return await self.asend(
            from_email=from_email or email.received_by,
            to=to,
            subject=subject or email.forward_subject,
            body_text=_build_forward_text(email, body_text),
            scheduled_at=scheduled_at,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
            timeout=timeout,
            extra_headers=extra_headers,
        )


def create_client(
    api_key: str,
    *,
    api_base_url_1: str = DEFAULT_API_BASE_URL_1,
    api_base_url_2: str = DEFAULT_API_BASE_URL_2,
    **client_kwargs: Any,
) -> PrimitiveClient:
    return PrimitiveClient(
        api_key,
        api_base_url_1=api_base_url_1,
        api_base_url_2=api_base_url_2,
        **client_kwargs,
    )


def client(
    api_key: str,
    *,
    api_base_url_1: str = DEFAULT_API_BASE_URL_1,
    api_base_url_2: str = DEFAULT_API_BASE_URL_2,
    **client_kwargs: Any,
) -> PrimitiveClient:
    return PrimitiveClient(
        api_key,
        api_base_url_1=api_base_url_1,
        api_base_url_2=api_base_url_2,
        **client_kwargs,
    )


__all__ = [
    "GRANT_FORBIDDEN_CODE",
    "GrantForbiddenError",
    "PrimitiveAPIError",
    "PrimitiveClient",
    "RateLimit",
    "SemanticSearchResponse",
    "SendAttachment",
    "SendIdempotency",
    "SendIdempotencyKeySource",
    "SendResult",
    "SendThread",
    "client",
    "create_client",
]
