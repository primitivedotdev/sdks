from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.get_my_agent_response_200 import GetMyAgentResponse200
from typing import cast



def _get_kwargs(
    
) -> dict[str, Any]:
    

    

    

    _kwargs: dict[str, Any] = {
        "method": "get",
        "url": "/agents/me",
    }


    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | GetMyAgentResponse200 | None:
    if response.status_code == 200:
        response_200 = GetMyAgentResponse200.from_dict(response.json())



        return response_200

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

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | GetMyAgentResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | GetMyAgentResponse200]:
    """ Get the calling credential's own durable agent identity and claimed addresses

     Returns the bound agent identity, lifecycle status, pause details, and active claimed addresses with
    canonical From display names for the calling credential. Works for any bound credential without
    requiring org-admin permissions; returns 403 agent_binding_required for unbound credentials.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetMyAgentResponse200]
     """


    kwargs = _get_kwargs(
        
    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | GetMyAgentResponse200 | None:
    """ Get the calling credential's own durable agent identity and claimed addresses

     Returns the bound agent identity, lifecycle status, pause details, and active claimed addresses with
    canonical From display names for the calling credential. Works for any bound credential without
    requiring org-admin permissions; returns 403 agent_binding_required for unbound credentials.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetMyAgentResponse200
     """


    return sync_detailed(
        client=client,

    ).parsed

async def asyncio_detailed(
    *,
    client: AuthenticatedClient | Client,

) -> Response[ErrorResponse | GetMyAgentResponse200]:
    """ Get the calling credential's own durable agent identity and claimed addresses

     Returns the bound agent identity, lifecycle status, pause details, and active claimed addresses with
    canonical From display names for the calling credential. Works for any bound credential without
    requiring org-admin permissions; returns 403 agent_binding_required for unbound credentials.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | GetMyAgentResponse200]
     """


    kwargs = _get_kwargs(
        
    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    *,
    client: AuthenticatedClient | Client,

) -> ErrorResponse | GetMyAgentResponse200 | None:
    """ Get the calling credential's own durable agent identity and claimed addresses

     Returns the bound agent identity, lifecycle status, pause details, and active claimed addresses with
    canonical From display names for the calling credential. Works for any bound credential without
    requiring org-admin permissions; returns 403 agent_binding_required for unbound credentials.

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | GetMyAgentResponse200
     """


    return (await asyncio_detailed(
        client=client,

    )).parsed
