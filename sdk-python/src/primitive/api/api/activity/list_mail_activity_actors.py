from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.activity_actor_ownership import ActivityActorOwnership
from ...models.error_response import ErrorResponse
from ...models.list_mail_activity_actors_include_private import ListMailActivityActorsIncludePrivate
from ...models.list_mail_activity_actors_response_200 import ListMailActivityActorsResponse200
from ...types import UNSET, Unset
from typing import cast
from uuid import UUID
import datetime



def _get_kwargs(
    *,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    include_private: ListMailActivityActorsIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    limit: int | Unset = 50,

) -> dict[str, Any]:
    

    

    params: dict[str, Any] = {}

    json_actor_ownership: str | Unset = UNSET
    if not isinstance(actor_ownership, Unset):
        json_actor_ownership = actor_ownership.value

    params["actor_ownership"] = json_actor_ownership

    json_owner_user_id: str | Unset = UNSET
    if not isinstance(owner_user_id, Unset):
        json_owner_user_id = str(owner_user_id)
    params["owner_user_id"] = json_owner_user_id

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

    params["limit"] = limit


    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}


    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/activity/mail/actors",
        "params": params,
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | ListMailActivityActorsResponse200 | None:
    if response.status_code == 200:
        response_200 = ListMailActivityActorsResponse200.from_dict(response.json())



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


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | ListMailActivityActorsResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient | Client,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    include_private: ListMailActivityActorsIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    limit: int | Unset = 50,

) -> Response[ErrorResponse | ListMailActivityActorsResponse200]:
    """ List deployed agents, keys, functions, and apps with mail activity rollups

     Returns per-actor rollups (threads touched, verified mail actions, and
    agent work outcomes by status) for every agent, API key, Function,
    connected app, or member that touched mail within the caller's mail
    scope. Requires `mail.activity:read`.

    Args:
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        owner_user_id (UUID | Unset):
        include_private (ListMailActivityActorsIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        limit (int | Unset):  Default: 50.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListMailActivityActorsResponse200]
     """


    kwargs = _get_kwargs(
        actor_ownership=actor_ownership,
owner_user_id=owner_user_id,
include_private=include_private,
since=since,
until=until,
limit=limit,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    *,
    client: AuthenticatedClient | Client,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    include_private: ListMailActivityActorsIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    limit: int | Unset = 50,

) -> ErrorResponse | ListMailActivityActorsResponse200 | None:
    """ List deployed agents, keys, functions, and apps with mail activity rollups

     Returns per-actor rollups (threads touched, verified mail actions, and
    agent work outcomes by status) for every agent, API key, Function,
    connected app, or member that touched mail within the caller's mail
    scope. Requires `mail.activity:read`.

    Args:
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        owner_user_id (UUID | Unset):
        include_private (ListMailActivityActorsIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        limit (int | Unset):  Default: 50.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListMailActivityActorsResponse200
     """


    return sync_detailed(
        client=client,
actor_ownership=actor_ownership,
owner_user_id=owner_user_id,
include_private=include_private,
since=since,
until=until,
limit=limit,

    ).parsed

async def asyncio_detailed(
    *,
    client: AuthenticatedClient | Client,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    include_private: ListMailActivityActorsIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    limit: int | Unset = 50,

) -> Response[ErrorResponse | ListMailActivityActorsResponse200]:
    """ List deployed agents, keys, functions, and apps with mail activity rollups

     Returns per-actor rollups (threads touched, verified mail actions, and
    agent work outcomes by status) for every agent, API key, Function,
    connected app, or member that touched mail within the caller's mail
    scope. Requires `mail.activity:read`.

    Args:
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        owner_user_id (UUID | Unset):
        include_private (ListMailActivityActorsIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        limit (int | Unset):  Default: 50.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListMailActivityActorsResponse200]
     """


    kwargs = _get_kwargs(
        actor_ownership=actor_ownership,
owner_user_id=owner_user_id,
include_private=include_private,
since=since,
until=until,
limit=limit,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    *,
    client: AuthenticatedClient | Client,
    actor_ownership: ActivityActorOwnership | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    include_private: ListMailActivityActorsIncludePrivate | Unset = UNSET,
    since: datetime.datetime | Unset = UNSET,
    until: datetime.datetime | Unset = UNSET,
    limit: int | Unset = 50,

) -> ErrorResponse | ListMailActivityActorsResponse200 | None:
    """ List deployed agents, keys, functions, and apps with mail activity rollups

     Returns per-actor rollups (threads touched, verified mail actions, and
    agent work outcomes by status) for every agent, API key, Function,
    connected app, or member that touched mail within the caller's mail
    scope. Requires `mail.activity:read`.

    Args:
        actor_ownership (ActivityActorOwnership | Unset): Ownership classification for an actor
            that read, acted on, or annotated mail.
        owner_user_id (UUID | Unset):
        include_private (ListMailActivityActorsIncludePrivate | Unset):
        since (datetime.datetime | Unset):
        until (datetime.datetime | Unset):
        limit (int | Unset):  Default: 50.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListMailActivityActorsResponse200
     """


    return (await asyncio_detailed(
        client=client,
actor_ownership=actor_ownership,
owner_user_id=owner_user_id,
include_private=include_private,
since=since,
until=until,
limit=limit,

    )).parsed
