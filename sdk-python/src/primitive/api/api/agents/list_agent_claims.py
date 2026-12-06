from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.list_agent_claims_include_expired import ListAgentClaimsIncludeExpired
from ...models.list_agent_claims_response_200 import ListAgentClaimsResponse200
from ...types import UNSET, Unset
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    *,
    status: str | Unset = UNSET,
    action: str | Unset = UNSET,
    key_prefix: str | Unset = UNSET,
    include_expired: ListAgentClaimsIncludeExpired | Unset = ListAgentClaimsIncludeExpired.FALSE,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> dict[str, Any]:
    

    

    params: dict[str, Any] = {}

    params["status"] = status

    params["action"] = action

    params["key_prefix"] = key_prefix

    json_include_expired: str | Unset = UNSET
    if not isinstance(include_expired, Unset):
        json_include_expired = include_expired.value

    params["include_expired"] = json_include_expired

    params["limit"] = limit

    params["cursor"] = cursor


    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}


    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/agents/{id}/claims".format(id=quote(str(id), safe=""),),
        "params": params,
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | ListAgentClaimsResponse200 | None:
    if response.status_code == 200:
        response_200 = ListAgentClaimsResponse200.from_dict(response.json())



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

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | ListAgentClaimsResponse200]:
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
    status: str | Unset = UNSET,
    action: str | Unset = UNSET,
    key_prefix: str | Unset = UNSET,
    include_expired: ListAgentClaimsIncludeExpired | Unset = ListAgentClaimsIncludeExpired.FALSE,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | ListAgentClaimsResponse200]:
    """ List cross-thread claims for an agent identity (audit view)

     Lists cross-thread claims for one agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        status (str | Unset):
        action (str | Unset):
        key_prefix (str | Unset):
        include_expired (ListAgentClaimsIncludeExpired | Unset):  Default:
            ListAgentClaimsIncludeExpired.FALSE.
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListAgentClaimsResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
status=status,
action=action,
key_prefix=key_prefix,
include_expired=include_expired,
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
    status: str | Unset = UNSET,
    action: str | Unset = UNSET,
    key_prefix: str | Unset = UNSET,
    include_expired: ListAgentClaimsIncludeExpired | Unset = ListAgentClaimsIncludeExpired.FALSE,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | ListAgentClaimsResponse200 | None:
    """ List cross-thread claims for an agent identity (audit view)

     Lists cross-thread claims for one agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        status (str | Unset):
        action (str | Unset):
        key_prefix (str | Unset):
        include_expired (ListAgentClaimsIncludeExpired | Unset):  Default:
            ListAgentClaimsIncludeExpired.FALSE.
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListAgentClaimsResponse200
     """


    return sync_detailed(
        id=id,
client=client,
status=status,
action=action,
key_prefix=key_prefix,
include_expired=include_expired,
limit=limit,
cursor=cursor,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    status: str | Unset = UNSET,
    action: str | Unset = UNSET,
    key_prefix: str | Unset = UNSET,
    include_expired: ListAgentClaimsIncludeExpired | Unset = ListAgentClaimsIncludeExpired.FALSE,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> Response[ErrorResponse | ListAgentClaimsResponse200]:
    """ List cross-thread claims for an agent identity (audit view)

     Lists cross-thread claims for one agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        status (str | Unset):
        action (str | Unset):
        key_prefix (str | Unset):
        include_expired (ListAgentClaimsIncludeExpired | Unset):  Default:
            ListAgentClaimsIncludeExpired.FALSE.
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListAgentClaimsResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
status=status,
action=action,
key_prefix=key_prefix,
include_expired=include_expired,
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
    status: str | Unset = UNSET,
    action: str | Unset = UNSET,
    key_prefix: str | Unset = UNSET,
    include_expired: ListAgentClaimsIncludeExpired | Unset = ListAgentClaimsIncludeExpired.FALSE,
    limit: int | Unset = 50,
    cursor: str | Unset = UNSET,

) -> ErrorResponse | ListAgentClaimsResponse200 | None:
    """ List cross-thread claims for an agent identity (audit view)

     Lists cross-thread claims for one agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        status (str | Unset):
        action (str | Unset):
        key_prefix (str | Unset):
        include_expired (ListAgentClaimsIncludeExpired | Unset):  Default:
            ListAgentClaimsIncludeExpired.FALSE.
        limit (int | Unset):  Default: 50.
        cursor (str | Unset):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListAgentClaimsResponse200
     """


    return (await asyncio_detailed(
        id=id,
client=client,
status=status,
action=action,
key_prefix=key_prefix,
include_expired=include_expired,
limit=limit,
cursor=cursor,

    )).parsed
