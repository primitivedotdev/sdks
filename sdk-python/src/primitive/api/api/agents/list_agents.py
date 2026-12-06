from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.agent_identity_ownership_kind import AgentIdentityOwnershipKind
from ...models.agent_identity_status import AgentIdentityStatus
from ...models.error_response import ErrorResponse
from ...models.list_agents_response_200 import ListAgentsResponse200
from ...types import UNSET, Unset
from typing import cast
from uuid import UUID



def _get_kwargs(
    *,
    status: AgentIdentityStatus | Unset = UNSET,
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    limit: int | Unset = 100,

) -> dict[str, Any]:
    

    

    params: dict[str, Any] = {}

    json_status: str | Unset = UNSET
    if not isinstance(status, Unset):
        json_status = status.value

    params["status"] = json_status

    json_ownership_kind: str | Unset = UNSET
    if not isinstance(ownership_kind, Unset):
        json_ownership_kind = ownership_kind.value

    params["ownership_kind"] = json_ownership_kind

    json_owner_user_id: str | Unset = UNSET
    if not isinstance(owner_user_id, Unset):
        json_owner_user_id = str(owner_user_id)
    params["owner_user_id"] = json_owner_user_id

    params["limit"] = limit


    params = {k: v for k, v in params.items() if v is not UNSET and v is not None}


    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/agents",
        "params": params,
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | ListAgentsResponse200 | None:
    if response.status_code == 200:
        response_200 = ListAgentsResponse200.from_dict(response.json())



        return response_200

    if response.status_code == 401:
        response_401 = ErrorResponse.from_dict(response.json())



        return response_401

    if response.status_code == 403:
        response_403 = ErrorResponse.from_dict(response.json())



        return response_403

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | ListAgentsResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient | Client,
    status: AgentIdentityStatus | Unset = UNSET,
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    limit: int | Unset = 100,

) -> Response[ErrorResponse | ListAgentsResponse200]:
    """ List durable agent identities in the organization

     Lists durable per-organization agent identities along with their active claimed addresses,
    credential counts, owner attribution, and lifecycle status.

    Args:
        status (AgentIdentityStatus | Unset):
        ownership_kind (AgentIdentityOwnershipKind | Unset):
        owner_user_id (UUID | Unset):
        limit (int | Unset):  Default: 100.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListAgentsResponse200]
     """


    kwargs = _get_kwargs(
        status=status,
ownership_kind=ownership_kind,
owner_user_id=owner_user_id,
limit=limit,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    *,
    client: AuthenticatedClient | Client,
    status: AgentIdentityStatus | Unset = UNSET,
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    limit: int | Unset = 100,

) -> ErrorResponse | ListAgentsResponse200 | None:
    """ List durable agent identities in the organization

     Lists durable per-organization agent identities along with their active claimed addresses,
    credential counts, owner attribution, and lifecycle status.

    Args:
        status (AgentIdentityStatus | Unset):
        ownership_kind (AgentIdentityOwnershipKind | Unset):
        owner_user_id (UUID | Unset):
        limit (int | Unset):  Default: 100.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListAgentsResponse200
     """


    return sync_detailed(
        client=client,
status=status,
ownership_kind=ownership_kind,
owner_user_id=owner_user_id,
limit=limit,

    ).parsed

async def asyncio_detailed(
    *,
    client: AuthenticatedClient | Client,
    status: AgentIdentityStatus | Unset = UNSET,
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    limit: int | Unset = 100,

) -> Response[ErrorResponse | ListAgentsResponse200]:
    """ List durable agent identities in the organization

     Lists durable per-organization agent identities along with their active claimed addresses,
    credential counts, owner attribution, and lifecycle status.

    Args:
        status (AgentIdentityStatus | Unset):
        ownership_kind (AgentIdentityOwnershipKind | Unset):
        owner_user_id (UUID | Unset):
        limit (int | Unset):  Default: 100.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ListAgentsResponse200]
     """


    kwargs = _get_kwargs(
        status=status,
ownership_kind=ownership_kind,
owner_user_id=owner_user_id,
limit=limit,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    *,
    client: AuthenticatedClient | Client,
    status: AgentIdentityStatus | Unset = UNSET,
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET,
    owner_user_id: UUID | Unset = UNSET,
    limit: int | Unset = 100,

) -> ErrorResponse | ListAgentsResponse200 | None:
    """ List durable agent identities in the organization

     Lists durable per-organization agent identities along with their active claimed addresses,
    credential counts, owner attribution, and lifecycle status.

    Args:
        status (AgentIdentityStatus | Unset):
        ownership_kind (AgentIdentityOwnershipKind | Unset):
        owner_user_id (UUID | Unset):
        limit (int | Unset):  Default: 100.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ListAgentsResponse200
     """


    return (await asyncio_detailed(
        client=client,
status=status,
ownership_kind=ownership_kind,
owner_user_id=owner_user_id,
limit=limit,

    )).parsed
