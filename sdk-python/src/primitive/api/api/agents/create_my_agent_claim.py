from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.create_agent_claim_input import CreateAgentClaimInput
from ...models.create_my_agent_claim_response_200 import CreateMyAgentClaimResponse200
from ...models.create_my_agent_claim_response_201 import CreateMyAgentClaimResponse201
from ...models.error_response import ErrorResponse
from typing import cast



def _get_kwargs(
    *,
    body: CreateAgentClaimInput,

) -> dict[str, Any]:
    headers: dict[str, Any] = {}


    

    

    _kwargs: dict[str, Any] = {
        "method": "post",
        "url": "/agents/me/claims",
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse | None:
    if response.status_code == 200:
        response_200 = CreateMyAgentClaimResponse200.from_dict(response.json())



        return response_200

    if response.status_code == 201:
        response_201 = CreateMyAgentClaimResponse201.from_dict(response.json())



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


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    *,
    client: AuthenticatedClient | Client,
    body: CreateAgentClaimInput,

) -> Response[CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse]:
    """ Create, upsert, or atomically acquire a cross-thread agent claim

     Atomically creates or updates a cross-thread claim keyed on (org_id, agent_id, idempotency_key).
    Mirrors thread claim semantics (if_absent, claim_ttl_seconds lease takeover, reclaim_statuses, 409
    carrying error.details.claim), plus retain_seconds (default 30 days on completion) so finished
    claims expire and keys become cleanly reusable. Refuses unbound credentials with 403
    agent_binding_required.

    Args:
        body (CreateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse]
     """


    kwargs = _get_kwargs(
        body=body,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    *,
    client: AuthenticatedClient | Client,
    body: CreateAgentClaimInput,

) -> CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse | None:
    """ Create, upsert, or atomically acquire a cross-thread agent claim

     Atomically creates or updates a cross-thread claim keyed on (org_id, agent_id, idempotency_key).
    Mirrors thread claim semantics (if_absent, claim_ttl_seconds lease takeover, reclaim_statuses, 409
    carrying error.details.claim), plus retain_seconds (default 30 days on completion) so finished
    claims expire and keys become cleanly reusable. Refuses unbound credentials with 403
    agent_binding_required.

    Args:
        body (CreateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse
     """


    return sync_detailed(
        client=client,
body=body,

    ).parsed

async def asyncio_detailed(
    *,
    client: AuthenticatedClient | Client,
    body: CreateAgentClaimInput,

) -> Response[CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse]:
    """ Create, upsert, or atomically acquire a cross-thread agent claim

     Atomically creates or updates a cross-thread claim keyed on (org_id, agent_id, idempotency_key).
    Mirrors thread claim semantics (if_absent, claim_ttl_seconds lease takeover, reclaim_statuses, 409
    carrying error.details.claim), plus retain_seconds (default 30 days on completion) so finished
    claims expire and keys become cleanly reusable. Refuses unbound credentials with 403
    agent_binding_required.

    Args:
        body (CreateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse]
     """


    kwargs = _get_kwargs(
        body=body,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    *,
    client: AuthenticatedClient | Client,
    body: CreateAgentClaimInput,

) -> CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse | None:
    """ Create, upsert, or atomically acquire a cross-thread agent claim

     Atomically creates or updates a cross-thread claim keyed on (org_id, agent_id, idempotency_key).
    Mirrors thread claim semantics (if_absent, claim_ttl_seconds lease takeover, reclaim_statuses, 409
    carrying error.details.claim), plus retain_seconds (default 30 days on completion) so finished
    claims expire and keys become cleanly reusable. Refuses unbound credentials with 403
    agent_binding_required.

    Args:
        body (CreateAgentClaimInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        CreateMyAgentClaimResponse200 | CreateMyAgentClaimResponse201 | ErrorResponse
     """


    return (await asyncio_detailed(
        client=client,
body=body,

    )).parsed
