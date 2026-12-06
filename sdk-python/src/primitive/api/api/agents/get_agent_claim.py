from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.get_agent_claim_response_200 import GetAgentClaimResponse200
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    claim_id: UUID,

) -> dict[str, Any]:
    

    

    

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/agents/{id}/claims/{claim_id}".format(id=quote(str(id), safe=""),claim_id=quote(str(claim_id), safe=""),),
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | GetAgentClaimResponse200 | None:
    if response.status_code == 200:
        response_200 = GetAgentClaimResponse200.from_dict(response.json())



        return response_200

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


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | GetAgentClaimResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    id: UUID,
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | GetAgentClaimResponse200]:
    """ Get one cross-thread claim for an agent identity (audit view)

     Returns one cross-thread claim for an agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        claim_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetAgentClaimResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
claim_id=claim_id,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    id: UUID,
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | GetAgentClaimResponse200 | None:
    """ Get one cross-thread claim for an agent identity (audit view)

     Returns one cross-thread claim for an agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        claim_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetAgentClaimResponse200
     """


    return sync_detailed(
        id=id,
claim_id=claim_id,
client=client,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | GetAgentClaimResponse200]:
    """ Get one cross-thread claim for an agent identity (audit view)

     Returns one cross-thread claim for an agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        claim_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetAgentClaimResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
claim_id=claim_id,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    id: UUID,
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | GetAgentClaimResponse200 | None:
    """ Get one cross-thread claim for an agent identity (audit view)

     Returns one cross-thread claim for an agent identity, including activity_id and sent_email_id audit
    links. Visible only to the agent itself, its owner or owning group members, and org admins.

    Args:
        id (UUID):
        claim_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetAgentClaimResponse200
     """


    return (await asyncio_detailed(
        id=id,
claim_id=claim_id,
client=client,

    )).parsed
