from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.update_agent_claim_input import UpdateAgentClaimInput
from ...models.update_my_agent_claim_response_200 import UpdateMyAgentClaimResponse200
from typing import cast
from uuid import UUID



def _get_kwargs(
    claim_id: UUID,
    *,
    body: UpdateAgentClaimInput,

) -> dict[str, Any]:
    headers: dict[str, Any] = {}


    

    

    _kwargs: dict[str, Any] = {
        "method": "patch",
        "url": "/agents/me/claims/{claim_id}".format(claim_id=quote(str(claim_id), safe=""),),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | UpdateMyAgentClaimResponse200 | None:
    if response.status_code == 200:
        response_200 = UpdateMyAgentClaimResponse200.from_dict(response.json())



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

    if response.status_code == 409:
        response_409 = ErrorResponse.from_dict(response.json())



        return response_409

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


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | UpdateMyAgentClaimResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateAgentClaimInput,

) -> Response[ErrorResponse | UpdateMyAgentClaimResponse200]:
    """ Update or complete a cross-thread claim owned by the calling bound agent

     Updates status, summary, detail, data, audit links (activity_id, sent_email_id), lease TTL, or
    retention on a claim owned by the calling bound agent. Pass if_revision for optimistic compare-and-
    set (mismatch returns 409 with error.details.claim).

    Args:
        claim_id (UUID):
        body (UpdateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | UpdateMyAgentClaimResponse200]
     """


    kwargs = _get_kwargs(
        claim_id=claim_id,
body=body,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateAgentClaimInput,

) -> ErrorResponse | UpdateMyAgentClaimResponse200 | None:
    """ Update or complete a cross-thread claim owned by the calling bound agent

     Updates status, summary, detail, data, audit links (activity_id, sent_email_id), lease TTL, or
    retention on a claim owned by the calling bound agent. Pass if_revision for optimistic compare-and-
    set (mismatch returns 409 with error.details.claim).

    Args:
        claim_id (UUID):
        body (UpdateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | UpdateMyAgentClaimResponse200
     """


    return sync_detailed(
        claim_id=claim_id,
client=client,
body=body,

    ).parsed

async def asyncio_detailed(
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateAgentClaimInput,

) -> Response[ErrorResponse | UpdateMyAgentClaimResponse200]:
    """ Update or complete a cross-thread claim owned by the calling bound agent

     Updates status, summary, detail, data, audit links (activity_id, sent_email_id), lease TTL, or
    retention on a claim owned by the calling bound agent. Pass if_revision for optimistic compare-and-
    set (mismatch returns 409 with error.details.claim).

    Args:
        claim_id (UUID):
        body (UpdateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | UpdateMyAgentClaimResponse200]
     """


    kwargs = _get_kwargs(
        claim_id=claim_id,
body=body,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    claim_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateAgentClaimInput,

) -> ErrorResponse | UpdateMyAgentClaimResponse200 | None:
    """ Update or complete a cross-thread claim owned by the calling bound agent

     Updates status, summary, detail, data, audit links (activity_id, sent_email_id), lease TTL, or
    retention on a claim owned by the calling bound agent. Pass if_revision for optimistic compare-and-
    set (mismatch returns 409 with error.details.claim).

    Args:
        claim_id (UUID):
        body (UpdateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | UpdateMyAgentClaimResponse200
     """


    return (await asyncio_detailed(
        claim_id=claim_id,
client=client,
body=body,

    )).parsed
