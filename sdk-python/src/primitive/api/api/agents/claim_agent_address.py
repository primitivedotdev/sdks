from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.claim_agent_address_input import ClaimAgentAddressInput
from ...models.claim_agent_address_response_201 import ClaimAgentAddressResponse201
from ...models.error_response import ErrorResponse
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    *,
    body: ClaimAgentAddressInput,

) -> dict[str, Any]:
    headers: dict[str, Any] = {}


    

    

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/agents/{id}/addresses".format(id=quote(str(id), safe=""),),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ClaimAgentAddressResponse201 | ErrorResponse | None:
    if response.status_code == 201:
        response_201 = ClaimAgentAddressResponse201.from_dict(response.json())



        return response_201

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

    if response.status_code == 409:
        response_409 = ErrorResponse.from_dict(response.json())



        return response_409

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ClaimAgentAddressResponse201 | ErrorResponse]:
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
    body: ClaimAgentAddressInput,

) -> Response[ClaimAgentAddressResponse201 | ErrorResponse]:
    """ Claim an optional mailbox address for an agent identity

     Claims an address on a verified organization domain with an enforced canonical From display name.
    Catch-all sending and receiving on unclaimed addresses remain unchanged.

    Args:
        id (UUID):
        body (ClaimAgentAddressInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ClaimAgentAddressResponse201 | ErrorResponse]
     """


    kwargs = _get_kwargs(
        id=id,
body=body,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: ClaimAgentAddressInput,

) -> ClaimAgentAddressResponse201 | ErrorResponse | None:
    """ Claim an optional mailbox address for an agent identity

     Claims an address on a verified organization domain with an enforced canonical From display name.
    Catch-all sending and receiving on unclaimed addresses remain unchanged.

    Args:
        id (UUID):
        body (ClaimAgentAddressInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ClaimAgentAddressResponse201 | ErrorResponse
     """


    return sync_detailed(
        id=id,
client=client,
body=body,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: ClaimAgentAddressInput,

) -> Response[ClaimAgentAddressResponse201 | ErrorResponse]:
    """ Claim an optional mailbox address for an agent identity

     Claims an address on a verified organization domain with an enforced canonical From display name.
    Catch-all sending and receiving on unclaimed addresses remain unchanged.

    Args:
        id (UUID):
        body (ClaimAgentAddressInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ClaimAgentAddressResponse201 | ErrorResponse]
     """


    kwargs = _get_kwargs(
        id=id,
body=body,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: ClaimAgentAddressInput,

) -> ClaimAgentAddressResponse201 | ErrorResponse | None:
    """ Claim an optional mailbox address for an agent identity

     Claims an address on a verified organization domain with an enforced canonical From display name.
    Catch-all sending and receiving on unclaimed addresses remain unchanged.

    Args:
        id (UUID):
        body (ClaimAgentAddressInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ClaimAgentAddressResponse201 | ErrorResponse
     """


    return (await asyncio_detailed(
        id=id,
client=client,
body=body,

    )).parsed
