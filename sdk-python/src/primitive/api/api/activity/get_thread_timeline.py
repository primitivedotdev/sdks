from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.activity_actor_ownership import ActivityActorOwnership
from ...models.error_response import ErrorResponse
from ...models.get_thread_timeline_attention import GetThreadTimelineAttention
from ...models.get_thread_timeline_include_private import GetThreadTimelineIncludePrivate
from ...models.get_thread_timeline_order import GetThreadTimelineOrder
from ...models.get_thread_timeline_response_200 import GetThreadTimelineResponse200
from ...models.thread_activity_kind import ThreadActivityKind
from ...models.timeline_source import TimelineSource
from ...types import UNSET, Unset
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    *,
    source: TimelineSource | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: GetThreadTimelineAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: GetThreadTimelineIncludePrivate | Unset = UNSET,
    order: GetThreadTimelineOrder | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> dict[str, Any]:
    

    

    params: dict[str, Any] = {}

    json_source: str | Unset = UNSET
    if not isinstance(source, Unset):
        json_source = source.value

    params["source"] = json_source

    json_kind: str | Unset = UNSET
    if not isinstance(kind, Unset):
        json_kind = kind.value

    params["kind"] = json_kind

    params["status"] = status

    json_attention: str | Unset = UNSET
    if not isinstance(attention, Unset):
        json_attention = attention.value

    params["attention"] = json_attention

    params["action"] = action

    json_actor_ownership: str | Unset = UNSET
    if not isinstance(actor_ownership, Unset):
        json_actor_ownership = actor_ownership.value

    params["actor_ownership"] = json_actor_ownership

    json_actor_id: str | Unset = UNSET
    if not isinstance(actor_id, Unset):
        json_actor_id = str(actor_id)
    params["actor_id"] = json_actor_id

    json_agent_id: str | Unset = UNSET
    if not isinstance(agent_id, Unset):
        json_agent_id = str(agent_id)
    params["agent_id"] = json_agent_id

    params["run_id"] = run_id

    params["ref_system"] = ref_system

    params["ref_id"] = ref_id

    json_include_private: str | Unset = UNSET
    if not isinstance(include_private, Unset):
        json_include_private = include_private.value

    params["include_private"] = json_include_private

    json_order: str | Unset = UNSET
    if not isinstance(order, Unset):
        json_order = order.value

    params["order"] = json_order

    params["limit"] = limit

    params["cursor"] = cursor


    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}


    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/threads/{id}/timeline".format(id=quote(str(id), safe=""),),
        "params": params,
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | GetThreadTimelineResponse200 | None:
    if response.status_code == 200:
        response_200 = GetThreadTimelineResponse200.from_dict(response.json())



        return response_200

    if response.status_code == 400:
        response_400 = ErrorResponse.from_dict(response.json())



        return response_400

    if response.status_code == 401:
        response_401 = ErrorResponse.from_dict(response.json())



        return response_401

    if response.status_code == 403:
        response_403 = ErrorResponse.from_dict(response.json())



        return response_403

    if response.status_code == 404:
        response_404 = ErrorResponse.from_dict(response.json())



        return response_404

    if response.status_code == 429:
        response_429 = ErrorResponse.from_dict(response.json())



        return response_429

    if response.status_code == 500:
        response_500 = ErrorResponse.from_dict(response.json())



        return response_500

    if response.status_code == 503:
        response_503 = ErrorResponse.from_dict(response.json())



        return response_503

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | GetThreadTimelineResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: GetThreadTimelineAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: GetThreadTimelineIncludePrivate | Unset = UNSET,
    order: GetThreadTimelineOrder | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | GetThreadTimelineResponse200]:
    """ Read the unified timeline of verified mail actions and agent work on a thread

     Returns a cursor-paginated timeline for a thread combining
    system-verified Primitive actions (`source: "primitive"`, such as
    `email.read`, `email.replied`, `email.sent`, `email.attachment_read`,
    along with any `X-Primitive-Reason` and `X-Primitive-Run-Id` headers)
    and agent-reported work records (`source: "agent"`). Strictly filtered
    by the caller's mail scope; `actor_only` activities are hidden from
    other callers unless `include_private=true` is passed with
    `activity:read`.

    Args:
        id (UUID):
        source (TimelineSource | Unset): Filter for timeline entry origin.
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (GetThreadTimelineAttention | Unset):
        action (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (GetThreadTimelineIncludePrivate | Unset):
        order (GetThreadTimelineOrder | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetThreadTimelineResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
source=source,
kind=kind,
status=status,
attention=attention,
action=action,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
order=order,
limit=limit,
cursor=cursor,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: GetThreadTimelineAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: GetThreadTimelineIncludePrivate | Unset = UNSET,
    order: GetThreadTimelineOrder | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | GetThreadTimelineResponse200 | None:
    """ Read the unified timeline of verified mail actions and agent work on a thread

     Returns a cursor-paginated timeline for a thread combining
    system-verified Primitive actions (`source: "primitive"`, such as
    `email.read`, `email.replied`, `email.sent`, `email.attachment_read`,
    along with any `X-Primitive-Reason` and `X-Primitive-Run-Id` headers)
    and agent-reported work records (`source: "agent"`). Strictly filtered
    by the caller's mail scope; `actor_only` activities are hidden from
    other callers unless `include_private=true` is passed with
    `activity:read`.

    Args:
        id (UUID):
        source (TimelineSource | Unset): Filter for timeline entry origin.
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (GetThreadTimelineAttention | Unset):
        action (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (GetThreadTimelineIncludePrivate | Unset):
        order (GetThreadTimelineOrder | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetThreadTimelineResponse200
     """


    return sync_detailed(
        id=id,
client=client,
source=source,
kind=kind,
status=status,
attention=attention,
action=action,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
order=order,
limit=limit,
cursor=cursor,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: GetThreadTimelineAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: GetThreadTimelineIncludePrivate | Unset = UNSET,
    order: GetThreadTimelineOrder | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | GetThreadTimelineResponse200]:
    """ Read the unified timeline of verified mail actions and agent work on a thread

     Returns a cursor-paginated timeline for a thread combining
    system-verified Primitive actions (`source: "primitive"`, such as
    `email.read`, `email.replied`, `email.sent`, `email.attachment_read`,
    along with any `X-Primitive-Reason` and `X-Primitive-Run-Id` headers)
    and agent-reported work records (`source: "agent"`). Strictly filtered
    by the caller's mail scope; `actor_only` activities are hidden from
    other callers unless `include_private=true` is passed with
    `activity:read`.

    Args:
        id (UUID):
        source (TimelineSource | Unset): Filter for timeline entry origin.
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (GetThreadTimelineAttention | Unset):
        action (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (GetThreadTimelineIncludePrivate | Unset):
        order (GetThreadTimelineOrder | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetThreadTimelineResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
source=source,
kind=kind,
status=status,
attention=attention,
action=action,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
order=order,
limit=limit,
cursor=cursor,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: GetThreadTimelineAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: GetThreadTimelineIncludePrivate | Unset = UNSET,
    order: GetThreadTimelineOrder | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | GetThreadTimelineResponse200 | None:
    """ Read the unified timeline of verified mail actions and agent work on a thread

     Returns a cursor-paginated timeline for a thread combining
    system-verified Primitive actions (`source: "primitive"`, such as
    `email.read`, `email.replied`, `email.sent`, `email.attachment_read`,
    along with any `X-Primitive-Reason` and `X-Primitive-Run-Id` headers)
    and agent-reported work records (`source: "agent"`). Strictly filtered
    by the caller's mail scope; `actor_only` activities are hidden from
    other callers unless `include_private=true` is passed with
    `activity:read`.

    Args:
        id (UUID):
        source (TimelineSource | Unset): Filter for timeline entry origin.
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (GetThreadTimelineAttention | Unset):
        action (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (GetThreadTimelineIncludePrivate | Unset):
        order (GetThreadTimelineOrder | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetThreadTimelineResponse200
     """


    return (await asyncio_detailed(
        id=id,
client=client,
source=source,
kind=kind,
status=status,
attention=attention,
action=action,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
order=order,
limit=limit,
cursor=cursor,

    )).parsed
