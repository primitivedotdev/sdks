from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.release_agent_address_response_200 import ReleaseAgentAddressResponse200
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    address_id: UUID,

) -> dict[str, Any]:
    

    

    

    _kwargs: dict[str, Any] = {
        "method": "delete",
        "url": "/agents/{id}/addresses/{address_id}".format(id=quote(str(id), safe=""),address_id=quote(str(address_id), safe=""),),
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | ReleaseAgentAddressResponse200 | None:
    if response.status_code == 200:
        response_200 = ReleaseAgentAddressResponse200.from_dict(response.json())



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

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | ReleaseAgentAddressResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    id: UUID,
    address_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | ReleaseAgentAddressResponse200]:
    """ Release a claimed mailbox address from an agent identity

     Releases an active claimed address from an agent identity and records it as retired.

    Args:
        id (UUID):
        address_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ReleaseAgentAddressResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
address_id=address_id,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    id: UUID,
    address_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | ReleaseAgentAddressResponse200 | None:
    """ Release a claimed mailbox address from an agent identity

     Releases an active claimed address from an agent identity and records it as retired.

    Args:
        id (UUID):
        address_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ReleaseAgentAddressResponse200
     """


    return sync_detailed(
        id=id,
address_id=address_id,
client=client,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    address_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | ReleaseAgentAddressResponse200]:
    """ Release a claimed mailbox address from an agent identity

     Releases an active claimed address from an agent identity and records it as retired.

    Args:
        id (UUID):
        address_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | ReleaseAgentAddressResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
address_id=address_id,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    id: UUID,
    address_id: UUID,
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | ReleaseAgentAddressResponse200 | None:
    """ Release a claimed mailbox address from an agent identity

     Releases an active claimed address from an agent identity and records it as retired.

    Args:
        id (UUID):
        address_id (UUID):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | ReleaseAgentAddressResponse200
     """


    return (await asyncio_detailed(
        id=id,
address_id=address_id,
client=client,

    )).parsed
