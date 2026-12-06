from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.activity_actor_ownership import ActivityActorOwnership
from ...models.error_response import ErrorResponse
from ...models.list_org_mail_activity_attention import ListOrgMailActivityAttention
from ...models.list_org_mail_activity_format import ListOrgMailActivityFormat
from ...models.list_org_mail_activity_include_private import ListOrgMailActivityIncludePrivate
from ...models.list_org_mail_activity_response_200 import ListOrgMailActivityResponse200
from ...models.thread_activity_kind import ThreadActivityKind
from ...models.timeline_source import TimelineSource
from ...types import UNSET, Unset
from typing import cast
from uuid import UUID
import datetime



def _get_kwargs(
    *,
    source: TimelineSource | Unset = UNSET,
    thread_id: UUID | Unset = UNSET,
    email_id: UUID | Unset = UNSET,
    sent_email_id: UUID | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: ListOrgMailActivityAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_kind: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    oauth_client_id: str | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: ListOrgMailActivityIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    format_: ListOrgMailActivityFormat | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> dict[str, Any]:
    

    

    params: dict[str, Any] = {}

    json_source: str | Unset = UNSET
    if not isinstance(source, Unset):
        json_source = source.value

    params["source"] = json_source

    json_thread_id: str | Unset = UNSET
    if not isinstance(thread_id, Unset):
        json_thread_id = str(thread_id)
    params["thread_id"] = json_thread_id

    json_email_id: str | Unset = UNSET
    if not isinstance(email_id, Unset):
        json_email_id = str(email_id)
    params["email_id"] = json_email_id

    json_sent_email_id: str | Unset = UNSET
    if not isinstance(sent_email_id, Unset):
        json_sent_email_id = str(sent_email_id)
    params["sent_email_id"] = json_sent_email_id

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

    params["actor_kind"] = actor_kind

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

    json_owner_user_id: str | Unset = UNSET
    if not isinstance(owner_user_id, Unset):
        json_owner_user_id = str(owner_user_id)
    params["owner_user_id"] = json_owner_user_id

    params["oauth_client_id"] = oauth_client_id

    params["run_id"] = run_id

    params["ref_system"] = ref_system

    params["ref_id"] = ref_id

    json_include_private: str | Unset = UNSET
    if not isinstance(include_private, Unset):
        json_include_private = include_private.value

    params["include_private"] = json_include_private

    json_since: str | Unset = UNSET
    if not isinstance(since, Unset):
        json_since = since.isoformat()
    params["since"] = json_since

    json_until: str | Unset = UNSET
    if not isinstance(until, Unset):
        json_until = until.isoformat()
    params["until"] = json_until

    json_format_: str | Unset = UNSET
    if not isinstance(format_, Unset):
        json_format_ = format_.value

    params["format"] = json_format_

    params["limit"] = limit

    params["cursor"] = cursor


    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}


    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/activity/mail",
        "params": params,
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | ListOrgMailActivityResponse200 | None:
    if response.status_code == 200:
        response_200 = ListOrgMailActivityResponse200.from_dict(response.json())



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


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | ListOrgMailActivityResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    thread_id: UUID | Unset = UNSET,
    email_id: UUID | Unset = UNSET,
    sent_email_id: UUID | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: ListOrgMailActivityAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_kind: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    oauth_client_id: str | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: ListOrgMailActivityIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    format_: ListOrgMailActivityFormat | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | ListOrgMailActivityResponse200]:
    """ Search verified mail actions and agent work across the organization

     Returns a cursor-paginated feed (JSON by default, or CSV when
    `format=csv`) of verified Primitive mail actions and agent-reported
    thread activities across all threads within the caller's mail scope.
    Filter by actor, human owner of a key or personal agent, OAuth client,
    action, status, run_id, or time window.

    Args:
        source (TimelineSource | Unset): Filter for timeline entry origin.
        thread_id (UUID | Unset):
        email_id (UUID | Unset):
        sent_email_id (UUID | Unset):
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (ListOrgMailActivityAttention | Unset):
        action (str | Unset):
        actor_kind (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        owner_user_id (UUID | Unset):
        oauth_client_id (str | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (ListOrgMailActivityIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        format_ (ListOrgMailActivityFormat | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListOrgMailActivityResponse200]
     """


    kwargs = _get_kwargs(
        source=source,
thread_id=thread_id,
email_id=email_id,
sent_email_id=sent_email_id,
kind=kind,
status=status,
attention=attention,
action=action,
actor_kind=actor_kind,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
owner_user_id=owner_user_id,
oauth_client_id=oauth_client_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
since=since,
until=until,
format_=format_,
limit=limit,
cursor=cursor,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    thread_id: UUID | Unset = UNSET,
    email_id: UUID | Unset = UNSET,
    sent_email_id: UUID | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: ListOrgMailActivityAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_kind: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    oauth_client_id: str | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: ListOrgMailActivityIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    format_: ListOrgMailActivityFormat | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | ListOrgMailActivityResponse200 | None:
    """ Search verified mail actions and agent work across the organization

     Returns a cursor-paginated feed (JSON by default, or CSV when
    `format=csv`) of verified Primitive mail actions and agent-reported
    thread activities across all threads within the caller's mail scope.
    Filter by actor, human owner of a key or personal agent, OAuth client,
    action, status, run_id, or time window.

    Args:
        source (TimelineSource | Unset): Filter for timeline entry origin.
        thread_id (UUID | Unset):
        email_id (UUID | Unset):
        sent_email_id (UUID | Unset):
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (ListOrgMailActivityAttention | Unset):
        action (str | Unset):
        actor_kind (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        owner_user_id (UUID | Unset):
        oauth_client_id (str | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (ListOrgMailActivityIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        format_ (ListOrgMailActivityFormat | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListOrgMailActivityResponse200
     """


    return sync_detailed(
        client=client,
source=source,
thread_id=thread_id,
email_id=email_id,
sent_email_id=sent_email_id,
kind=kind,
status=status,
attention=attention,
action=action,
actor_kind=actor_kind,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
owner_user_id=owner_user_id,
oauth_client_id=oauth_client_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
since=since,
until=until,
format_=format_,
limit=limit,
cursor=cursor,

    ).parsed

async def asyncio_detailed(
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    thread_id: UUID | Unset = UNSET,
    email_id: UUID | Unset = UNSET,
    sent_email_id: UUID | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: ListOrgMailActivityAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_kind: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    oauth_client_id: str | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: ListOrgMailActivityIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    format_: ListOrgMailActivityFormat | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | ListOrgMailActivityResponse200]:
    """ Search verified mail actions and agent work across the organization

     Returns a cursor-paginated feed (JSON by default, or CSV when
    `format=csv`) of verified Primitive mail actions and agent-reported
    thread activities across all threads within the caller's mail scope.
    Filter by actor, human owner of a key or personal agent, OAuth client,
    action, status, run_id, or time window.

    Args:
        source (TimelineSource | Unset): Filter for timeline entry origin.
        thread_id (UUID | Unset):
        email_id (UUID | Unset):
        sent_email_id (UUID | Unset):
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (ListOrgMailActivityAttention | Unset):
        action (str | Unset):
        actor_kind (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        owner_user_id (UUID | Unset):
        oauth_client_id (str | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (ListOrgMailActivityIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        format_ (ListOrgMailActivityFormat | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListOrgMailActivityResponse200]
     """


    kwargs = _get_kwargs(
        source=source,
thread_id=thread_id,
email_id=email_id,
sent_email_id=sent_email_id,
kind=kind,
status=status,
attention=attention,
action=action,
actor_kind=actor_kind,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
owner_user_id=owner_user_id,
oauth_client_id=oauth_client_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
since=since,
until=until,
format_=format_,
limit=limit,
cursor=cursor,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    *,
    client: AuthenticatedClient | Client,
    source: TimelineSource | Unset = UNSET,
    thread_id: UUID | Unset = UNSET,
    email_id: UUID | Unset = UNSET,
    sent_email_id: UUID | Unset = UNSET,
    kind: ThreadActivityKind | Unset = UNSET,
    status: str | Unset = UNSET,
    attention: ListOrgMailActivityAttention | Unset = UNSET,
    action: str | Unset = UNSET,
    actor_kind: str | Unset = UNSET,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    actor_id: UUID | Unset = UNSET,
    agent_id: UUID | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    oauth_client_id: str | Unset = UNSET,
    run_id: str | Unset = UNSET,
    ref_system: str | Unset = UNSET,
    ref_id: str | Unset = UNSET,
    include_private: ListOrgMailActivityIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    format_: ListOrgMailActivityFormat | Unset = UNSET,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | ListOrgMailActivityResponse200 | None:
    """ Search verified mail actions and agent work across the organization

     Returns a cursor-paginated feed (JSON by default, or CSV when
    `format=csv`) of verified Primitive mail actions and agent-reported
    thread activities across all threads within the caller's mail scope.
    Filter by actor, human owner of a key or personal agent, OAuth client,
    action, status, run_id, or time window.

    Args:
        source (TimelineSource | Unset): Filter for timeline entry origin.
        thread_id (UUID | Unset):
        email_id (UUID | Unset):
        sent_email_id (UUID | Unset):
        kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
        status (str | Unset):
        attention (ListOrgMailActivityAttention | Unset):
        action (str | Unset):
        actor_kind (str | Unset):
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        actor_id (UUID | Unset):
        agent_id (UUID | Unset):
        owner_user_id (UUID | Unset):
        oauth_client_id (str | Unset):
        run_id (str | Unset):
        ref_system (str | Unset):
        ref_id (str | Unset):
        include_private (ListOrgMailActivityIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        format_ (ListOrgMailActivityFormat | Unset):
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListOrgMailActivityResponse200
     """


    return (await asyncio_detailed(
        client=client,
source=source,
thread_id=thread_id,
email_id=email_id,
sent_email_id=sent_email_id,
kind=kind,
status=status,
attention=attention,
action=action,
actor_kind=actor_kind,
actor_ownership=actor_ownership,
actor_id=actor_id,
agent_id=agent_id,
owner_user_id=owner_user_id,
oauth_client_id=oauth_client_id,
run_id=run_id,
ref_system=ref_system,
ref_id=ref_id,
include_private=include_private,
since=since,
until=until,
format_=format_,
limit=limit,
cursor=cursor,

    )).parsed
