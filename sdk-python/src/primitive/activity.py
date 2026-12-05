from __future__ import annotations

import datetime
import re
from http import HTTPStatus
from typing import TYPE_CHECKING, Any
from uuid import UUID

from dateutil.parser import isoparse

from .api.api.activity.create_email_activity import (
    asyncio_detailed as create_email_activity_async_detailed,
)
from .api.api.activity.create_email_activity import (
    sync_detailed as create_email_activity_sync_detailed,
)
from .api.api.activity.create_thread_activity import (
    asyncio_detailed as create_thread_activity_async_detailed,
)
from .api.api.activity.create_thread_activity import (
    sync_detailed as create_thread_activity_sync_detailed,
)
from .api.api.activity.get_thread_timeline import (
    asyncio_detailed as get_thread_timeline_async_detailed,
)
from .api.api.activity.get_thread_timeline import (
    sync_detailed as get_thread_timeline_sync_detailed,
)
from .api.api.activity.list_mail_activity_actors import (
    asyncio_detailed as list_mail_activity_actors_async_detailed,
)
from .api.api.activity.list_mail_activity_actors import (
    sync_detailed as list_mail_activity_actors_sync_detailed,
)
from .api.api.activity.list_org_mail_activity import (
    asyncio_detailed as list_org_mail_activity_async_detailed,
)
from .api.api.activity.list_org_mail_activity import (
    sync_detailed as list_org_mail_activity_sync_detailed,
)
from .api.api.activity.update_thread_activity import (
    asyncio_detailed as update_thread_activity_async_detailed,
)
from .api.api.activity.update_thread_activity import (
    sync_detailed as update_thread_activity_sync_detailed,
)
from .api.models.activity_actor_ownership import ActivityActorOwnership
from .api.models.create_email_activity_input import CreateEmailActivityInput
from .api.models.create_email_activity_response_200 import (
    CreateEmailActivityResponse200,
)
from .api.models.create_email_activity_response_201 import (
    CreateEmailActivityResponse201,
)
from .api.models.create_thread_activity_input import CreateThreadActivityInput
from .api.models.create_thread_activity_response_200 import (
    CreateThreadActivityResponse200,
)
from .api.models.create_thread_activity_response_201 import (
    CreateThreadActivityResponse201,
)
from .api.models.create_thread_activity_result import CreateThreadActivityResult
from .api.models.get_thread_timeline_attention import GetThreadTimelineAttention
from .api.models.get_thread_timeline_include_private import (
    GetThreadTimelineIncludePrivate,
)
from .api.models.get_thread_timeline_order import GetThreadTimelineOrder
from .api.models.get_thread_timeline_response_200 import GetThreadTimelineResponse200
from .api.models.list_mail_activity_actors_include_private import (
    ListMailActivityActorsIncludePrivate,
)
from .api.models.list_mail_activity_actors_response_200 import (
    ListMailActivityActorsResponse200,
)
from .api.models.list_org_mail_activity_attention import (
    ListOrgMailActivityAttention,
)
from .api.models.list_org_mail_activity_format import ListOrgMailActivityFormat
from .api.models.list_org_mail_activity_include_private import (
    ListOrgMailActivityIncludePrivate,
)
from .api.models.list_org_mail_activity_response_200 import (
    ListOrgMailActivityResponse200,
)
from .api.models.mail_activity_actors_result import MailActivityActorsResult
from .api.models.org_mail_activity_result import OrgMailActivityResult
from .api.models.thread_activity_kind import ThreadActivityKind
from .api.models.thread_timeline_result import ThreadTimelineResult
from .api.models.timeline_source import TimelineSource
from .api.models.update_thread_activity_input import UpdateThreadActivityInput
from .api.models.update_thread_activity_response_200 import (
    UpdateThreadActivityResponse200,
)
from .api.models.update_thread_activity_result import UpdateThreadActivityResult
from .api.types import UNSET, Unset

if TYPE_CHECKING:
    from .client import PrimitiveClient

PRIMITIVE_REASON_HEADER = "X-Primitive-Reason"
PRIMITIVE_RUN_ID_HEADER = "X-Primitive-Run-Id"

_MAX_REASON_LENGTH = 500
_RUN_ID_RE = re.compile(r"\A[A-Za-z0-9._:/-]{1,128}\Z")
_CONTROL_RE = re.compile(r"[\r\n\x00]")
_HORIZONTAL_SPACE_RE = re.compile(r"[ \t]+")


def validate_activity_reason(raw: str) -> str:
    """Validate and normalize an X-Primitive-Reason header value."""
    if _CONTROL_RE.search(raw):
        raise ValueError(
            "reason must not contain newline or null control characters",
        )
    normalized = _HORIZONTAL_SPACE_RE.sub(" ", raw).strip(" \t")
    if not normalized:
        raise ValueError("reason must not be empty")
    for ch in normalized:
        code = ord(ch)
        if code < 0x20 or code > 0x7E:
            raise ValueError("reason must contain only printable ASCII characters")
    if len(normalized) > _MAX_REASON_LENGTH:
        raise ValueError(f"reason must be at most {_MAX_REASON_LENGTH} characters")
    return normalized


def validate_activity_run_id(raw: str) -> str:
    """Validate and normalize an X-Primitive-Run-Id header value."""
    trimmed = raw.strip(" \t")
    if not trimmed or not _RUN_ID_RE.fullmatch(trimmed):
        raise ValueError(
            "run_id must be 1 to 128 characters matching [A-Za-z0-9._:/-]",
        )
    return trimmed


def _coerce_uuid(value: str | UUID) -> UUID:
    return value if isinstance(value, UUID) else UUID(value)


def _coerce_optional_uuid(value: str | UUID | None) -> UUID | Unset:
    if value is None:
        return UNSET
    return _coerce_uuid(value)


def _coerce_optional_datetime(
    value: datetime.datetime | str | None,
) -> datetime.datetime | Unset:
    if value is None:
        return UNSET
    if isinstance(value, datetime.datetime):
        return value
    return isoparse(value)


class ActivityResource:
    """Verified mail activity events and agent-reported thread work logs."""

    def __init__(self, parent: PrimitiveClient) -> None:
        self._parent = parent

    def log_thread(
        self,
        thread_id: str | UUID,
        body: CreateThreadActivityInput | dict[str, Any],
        *,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> CreateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, CreateThreadActivityInput)
            else CreateThreadActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = create_thread_activity_sync_detailed(
                id=_coerce_uuid(thread_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code in (HTTPStatus.OK, HTTPStatus.CREATED) and isinstance(
            response.parsed,
            (CreateThreadActivityResponse200, CreateThreadActivityResponse201),
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def alog_thread(
        self,
        thread_id: str | UUID,
        body: CreateThreadActivityInput | dict[str, Any],
        *,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> CreateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, CreateThreadActivityInput)
            else CreateThreadActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await create_thread_activity_async_detailed(
                id=_coerce_uuid(thread_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code in (HTTPStatus.OK, HTTPStatus.CREATED) and isinstance(
            response.parsed,
            (CreateThreadActivityResponse200, CreateThreadActivityResponse201),
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    def log_email(
        self,
        email_id: str | UUID,
        body: CreateEmailActivityInput | dict[str, Any],
        *,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> CreateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, CreateEmailActivityInput)
            else CreateEmailActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = create_email_activity_sync_detailed(
                id=_coerce_uuid(email_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code in (HTTPStatus.OK, HTTPStatus.CREATED) and isinstance(
            response.parsed,
            (CreateEmailActivityResponse200, CreateEmailActivityResponse201),
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def alog_email(
        self,
        email_id: str | UUID,
        body: CreateEmailActivityInput | dict[str, Any],
        *,
        idempotency_key: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> CreateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, CreateEmailActivityInput)
            else CreateEmailActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=idempotency_key,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await create_email_activity_async_detailed(
                id=_coerce_uuid(email_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code in (HTTPStatus.OK, HTTPStatus.CREATED) and isinstance(
            response.parsed,
            (CreateEmailActivityResponse200, CreateEmailActivityResponse201),
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    def update(
        self,
        thread_id: str | UUID,
        activity_id: str | UUID,
        body: UpdateThreadActivityInput | dict[str, Any],
        *,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> UpdateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, UpdateThreadActivityInput)
            else UpdateThreadActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = update_thread_activity_sync_detailed(
                id=_coerce_uuid(thread_id),
                activity_id=_coerce_uuid(activity_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            UpdateThreadActivityResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def aupdate(
        self,
        thread_id: str | UUID,
        activity_id: str | UUID,
        body: UpdateThreadActivityInput | dict[str, Any],
        *,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> UpdateThreadActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        model = (
            body
            if isinstance(body, UpdateThreadActivityInput)
            else UpdateThreadActivityInput.from_dict(body)
        )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await update_thread_activity_async_detailed(
                id=_coerce_uuid(thread_id),
                activity_id=_coerce_uuid(activity_id),
                client=self._parent.api_client,
                body=model,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            UpdateThreadActivityResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    def timeline(
        self,
        thread_id: str | UUID,
        *,
        source: TimelineSource | str | None = None,
        kind: ThreadActivityKind | str | None = None,
        status: str | None = None,
        attention: bool | None = None,
        action: str | None = None,
        actor_ownership: ActivityActorOwnership | str | None = None,
        actor_id: str | UUID | None = None,
        filter_run_id: str | None = None,
        include_private: bool | None = None,
        order: GetThreadTimelineOrder | str | None = None,
        limit: int | None = None,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> ThreadTimelineResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = get_thread_timeline_sync_detailed(
                id=_coerce_uuid(thread_id),
                client=self._parent.api_client,
                source=(
                    TimelineSource(source) if isinstance(source, str) else source
                )
                if source is not None
                else UNSET,
                kind=(
                    ThreadActivityKind(kind) if isinstance(kind, str) else kind
                )
                if kind is not None
                else UNSET,
                status=status if status is not None else UNSET,
                attention=(
                    GetThreadTimelineAttention("true" if attention else "false")
                    if attention is not None
                    else UNSET
                ),
                action=action if action is not None else UNSET,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                actor_id=_coerce_optional_uuid(actor_id),
                run_id=filter_run_id if filter_run_id is not None else UNSET,
                include_private=(
                    GetThreadTimelineIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                order=(
                    GetThreadTimelineOrder(order) if isinstance(order, str) else order
                )
                if order is not None
                else UNSET,
                limit=limit if limit is not None else UNSET,
                cursor=cursor if cursor is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            GetThreadTimelineResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def atimeline(
        self,
        thread_id: str | UUID,
        *,
        source: TimelineSource | str | None = None,
        kind: ThreadActivityKind | str | None = None,
        status: str | None = None,
        attention: bool | None = None,
        action: str | None = None,
        actor_ownership: ActivityActorOwnership | str | None = None,
        actor_id: str | UUID | None = None,
        filter_run_id: str | None = None,
        include_private: bool | None = None,
        order: GetThreadTimelineOrder | str | None = None,
        limit: int | None = None,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> ThreadTimelineResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await get_thread_timeline_async_detailed(
                id=_coerce_uuid(thread_id),
                client=self._parent.api_client,
                source=(
                    TimelineSource(source) if isinstance(source, str) else source
                )
                if source is not None
                else UNSET,
                kind=(
                    ThreadActivityKind(kind) if isinstance(kind, str) else kind
                )
                if kind is not None
                else UNSET,
                status=status if status is not None else UNSET,
                attention=(
                    GetThreadTimelineAttention("true" if attention else "false")
                    if attention is not None
                    else UNSET
                ),
                action=action if action is not None else UNSET,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                actor_id=_coerce_optional_uuid(actor_id),
                run_id=filter_run_id if filter_run_id is not None else UNSET,
                include_private=(
                    GetThreadTimelineIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                order=(
                    GetThreadTimelineOrder(order) if isinstance(order, str) else order
                )
                if order is not None
                else UNSET,
                limit=limit if limit is not None else UNSET,
                cursor=cursor if cursor is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            GetThreadTimelineResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    def list(
        self,
        *,
        source: TimelineSource | str | None = None,
        thread_id: str | UUID | None = None,
        email_id: str | UUID | None = None,
        sent_email_id: str | UUID | None = None,
        kind: ThreadActivityKind | str | None = None,
        status: str | None = None,
        attention: bool | None = None,
        action: str | None = None,
        actor_kind: str | None = None,
        actor_ownership: ActivityActorOwnership | str | None = None,
        actor_id: str | UUID | None = None,
        owner_user_id: str | UUID | None = None,
        oauth_client_id: str | None = None,
        filter_run_id: str | None = None,
        include_private: bool | None = None,
        since: datetime.datetime | str | None = None,
        until: datetime.datetime | str | None = None,
        format_: ListOrgMailActivityFormat | str | None = None,
        limit: int | None = None,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> OrgMailActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        if format_ == "csv" or format_ == ListOrgMailActivityFormat.CSV:
            raise ValueError(
                "client.activity.list returns parsed JSON; to export CSV, call "
                "GET /v1/activity/mail?format=csv directly or use "
                "`primitive activity list --format csv`.",
            )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = list_org_mail_activity_sync_detailed(
                client=self._parent.api_client,
                source=(
                    TimelineSource(source) if isinstance(source, str) else source
                )
                if source is not None
                else UNSET,
                thread_id=_coerce_optional_uuid(thread_id),
                email_id=_coerce_optional_uuid(email_id),
                sent_email_id=_coerce_optional_uuid(sent_email_id),
                kind=(
                    ThreadActivityKind(kind) if isinstance(kind, str) else kind
                )
                if kind is not None
                else UNSET,
                status=status if status is not None else UNSET,
                attention=(
                    ListOrgMailActivityAttention("true" if attention else "false")
                    if attention is not None
                    else UNSET
                ),
                action=action if action is not None else UNSET,
                actor_kind=actor_kind if actor_kind is not None else UNSET,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                actor_id=_coerce_optional_uuid(actor_id),
                owner_user_id=_coerce_optional_uuid(owner_user_id),
                oauth_client_id=(
                    oauth_client_id if oauth_client_id is not None else UNSET
                ),
                run_id=filter_run_id if filter_run_id is not None else UNSET,
                include_private=(
                    ListOrgMailActivityIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                since=_coerce_optional_datetime(since),
                until=_coerce_optional_datetime(until),
                format_=(
                    ListOrgMailActivityFormat(format_)
                    if isinstance(format_, str)
                    else format_
                )
                if format_ is not None
                else UNSET,
                limit=limit if limit is not None else UNSET,
                cursor=cursor if cursor is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            ListOrgMailActivityResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def alist(
        self,
        *,
        source: TimelineSource | str | None = None,
        thread_id: str | UUID | None = None,
        email_id: str | UUID | None = None,
        sent_email_id: str | UUID | None = None,
        kind: ThreadActivityKind | str | None = None,
        status: str | None = None,
        attention: bool | None = None,
        action: str | None = None,
        actor_kind: str | None = None,
        actor_ownership: ActivityActorOwnership | str | None = None,
        actor_id: str | UUID | None = None,
        owner_user_id: str | UUID | None = None,
        oauth_client_id: str | None = None,
        filter_run_id: str | None = None,
        include_private: bool | None = None,
        since: datetime.datetime | str | None = None,
        until: datetime.datetime | str | None = None,
        format_: ListOrgMailActivityFormat | str | None = None,
        limit: int | None = None,
        cursor: str | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> OrgMailActivityResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        if format_ == "csv" or format_ == ListOrgMailActivityFormat.CSV:
            raise ValueError(
                "client.activity.alist returns parsed JSON; to export CSV, call "
                "GET /v1/activity/mail?format=csv directly or use "
                "`primitive activity list --format csv`.",
            )
        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await list_org_mail_activity_async_detailed(
                client=self._parent.api_client,
                source=(
                    TimelineSource(source) if isinstance(source, str) else source
                )
                if source is not None
                else UNSET,
                thread_id=_coerce_optional_uuid(thread_id),
                email_id=_coerce_optional_uuid(email_id),
                sent_email_id=_coerce_optional_uuid(sent_email_id),
                kind=(
                    ThreadActivityKind(kind) if isinstance(kind, str) else kind
                )
                if kind is not None
                else UNSET,
                status=status if status is not None else UNSET,
                attention=(
                    ListOrgMailActivityAttention("true" if attention else "false")
                    if attention is not None
                    else UNSET
                ),
                action=action if action is not None else UNSET,
                actor_kind=actor_kind if actor_kind is not None else UNSET,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                actor_id=_coerce_optional_uuid(actor_id),
                owner_user_id=_coerce_optional_uuid(owner_user_id),
                oauth_client_id=(
                    oauth_client_id if oauth_client_id is not None else UNSET
                ),
                run_id=filter_run_id if filter_run_id is not None else UNSET,
                include_private=(
                    ListOrgMailActivityIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                since=_coerce_optional_datetime(since),
                until=_coerce_optional_datetime(until),
                format_=(
                    ListOrgMailActivityFormat(format_)
                    if isinstance(format_, str)
                    else format_
                )
                if format_ is not None
                else UNSET,
                limit=limit if limit is not None else UNSET,
                cursor=cursor if cursor is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            ListOrgMailActivityResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    def actors(
        self,
        *,
        actor_ownership: ActivityActorOwnership | str | None = None,
        owner_user_id: str | UUID | None = None,
        include_private: bool | None = None,
        since: datetime.datetime | str | None = None,
        until: datetime.datetime | str | None = None,
        limit: int | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> MailActivityActorsResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = list_mail_activity_actors_sync_detailed(
                client=self._parent.api_client,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                owner_user_id=_coerce_optional_uuid(owner_user_id),
                include_private=(
                    ListMailActivityActorsIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                since=_coerce_optional_datetime(since),
                until=_coerce_optional_datetime(until),
                limit=limit if limit is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            ListMailActivityActorsResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")

    async def aactors(
        self,
        *,
        actor_ownership: ActivityActorOwnership | str | None = None,
        owner_user_id: str | UUID | None = None,
        include_private: bool | None = None,
        since: datetime.datetime | str | None = None,
        until: datetime.datetime | str | None = None,
        limit: int | None = None,
        reason: str | None = None,
        run_id: str | None = None,
        timeout: float | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> MailActivityActorsResult:
        from .client import (
            _install_request_hooks,
            _per_call_options_var,
            _raise_api_error,
        )

        _install_request_hooks(self._parent.api_client)
        token = self._parent._set_per_call_options(
            timeout=timeout,
            extra_headers=extra_headers,
            idempotency_key=None,
            reason=reason,
            run_id=run_id,
        )
        try:
            response = await list_mail_activity_actors_async_detailed(
                client=self._parent.api_client,
                actor_ownership=(
                    ActivityActorOwnership(actor_ownership)
                    if isinstance(actor_ownership, str)
                    else actor_ownership
                )
                if actor_ownership is not None
                else UNSET,
                owner_user_id=_coerce_optional_uuid(owner_user_id),
                include_private=(
                    ListMailActivityActorsIncludePrivate(
                        "true" if include_private else "false",
                    )
                    if include_private is not None
                    else UNSET
                ),
                since=_coerce_optional_datetime(since),
                until=_coerce_optional_datetime(until),
                limit=limit if limit is not None else UNSET,
            )
        finally:
            _per_call_options_var.reset(token)

        if response.status_code == HTTPStatus.OK and isinstance(
            response.parsed,
            ListMailActivityActorsResponse200,
        ):
            return response.parsed.data
        _raise_api_error(response)
        raise AssertionError("unreachable")
