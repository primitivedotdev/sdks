from http import HTTPStatus
from typing import Any, cast
from urllib.parse import quote

import httpx

from ...client import AuthenticatedClient, Client
from ...types import Response, UNSET
from ... import errors

from ...models.error_response import ErrorResponse
from ...models.update_thread_activity_input import UpdateThreadActivityInput
from ...models.update_thread_activity_response_200 import UpdateThreadActivityResponse200
from typing import cast
from uuid import UUID



def _get_kwargs(
    id: UUID,
    activity_id: UUID,
    *,
    body: UpdateThreadActivityInput,

) -> dict[str, Any]:
    headers: dict[str, Any] = {}


    

    

    _kwargs: dict[str, Any] = {
        "method": "patch",
        "url": "/threads/{id}/activities/{activity_id}".format(id=quote(str(id), safe=""),activity_id=quote(str(activity_id), safe=""),),
    }

    _kwargs["json"] = body.to_dict()

    headers["Content-Type"] = "application/json"

    _kwargs["headers"] = headers
    return _kwargs



def _parse_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> ErrorResponse | UpdateThreadActivityResponse200 | None:
    if response.status_code == 200:
        response_200 = UpdateThreadActivityResponse200.from_dict(response.json())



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

    if response.status_code == 503:
        response_503 = ErrorResponse.from_dict(response.json())



        return response_503

    if client.raise_on_unexpected_status:
        raise errors.UnexpectedStatus(response.status_code, response.content)
    else:
        return None


def _build_response(*, client: AuthenticatedClient | Client, response: httpx.Response) -> Response[ErrorResponse | UpdateThreadActivityResponse200]:
    return Response(
        status_code=HTTPStatus(response.status_code),
        content=response.content,
        headers=response.headers,
        parsed=_parse_response(client=client, response=response),
    )


def sync_detailed(
    id: UUID,
    activity_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateThreadActivityInput,

) -> Response[ErrorResponse | UpdateThreadActivityResponse200]:
    """ Update an existing thread activity

     Updates the status, summary, detail, external_ref, data, run_id,
    trace_url, or visibility of a thread activity. The creating actor may
    update any field; an organization member with `mail.activity:write`
    covering the thread may resolve a `needs_review` or `handoff` activity.

    Args:
        id (UUID):
        activity_id (UUID):
        body (UpdateThreadActivityInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | UpdateThreadActivityResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
activity_id=activity_id,
body=body,

    )

    response = client.get_httpx_client().request(
        **kwargs,
    )

    return _build_response(client=client, response=response)

def sync(
    id: UUID,
    activity_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateThreadActivityInput,

) -> ErrorResponse | UpdateThreadActivityResponse200 | None:
    """ Update an existing thread activity

     Updates the status, summary, detail, external_ref, data, run_id,
    trace_url, or visibility of a thread activity. The creating actor may
    update any field; an organization member with `mail.activity:write`
    covering the thread may resolve a `needs_review` or `handoff` activity.

    Args:
        id (UUID):
        activity_id (UUID):
        body (UpdateThreadActivityInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | UpdateThreadActivityResponse200
     """


    return sync_detailed(
        id=id,
activity_id=activity_id,
client=client,
body=body,

    ).parsed

async def asyncio_detailed(
    id: UUID,
    activity_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateThreadActivityInput,

) -> Response[ErrorResponse | UpdateThreadActivityResponse200]:
    """ Update an existing thread activity

     Updates the status, summary, detail, external_ref, data, run_id,
    trace_url, or visibility of a thread activity. The creating actor may
    update any field; an organization member with `mail.activity:write`
    covering the thread may resolve a `needs_review` or `handoff` activity.

    Args:
        id (UUID):
        activity_id (UUID):
        body (UpdateThreadActivityInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        Response[ErrorResponse | UpdateThreadActivityResponse200]
     """


    kwargs = _get_kwargs(
        id=id,
activity_id=activity_id,
body=body,

    )

    response = await client.get_async_httpx_client().request(
        **kwargs
    )

    return _build_response(client=client, response=response)

async def asyncio(
    id: UUID,
    activity_id: UUID,
    *,
    client: AuthenticatedClient | Client,
    body: UpdateThreadActivityInput,

) -> ErrorResponse | UpdateThreadActivityResponse200 | None:
    """ Update an existing thread activity

     Updates the status, summary, detail, external_ref, data, run_id,
    trace_url, or visibility of a thread activity. The creating actor may
    update any field; an organization member with `mail.activity:write`
    covering the thread may resolve a `needs_review` or `handoff` activity.

    Args:
        id (UUID):
        activity_id (UUID):
        body (UpdateThreadActivityInput):

    Raises:
        errors.UnexpectedStatus: If the server returns an undocumented status code and Client.raise_on_unexpected_status is True.
        httpx.TimeoutException: If the request takes longer than Client.timeout.

    Returns:
        ErrorResponse | UpdateThreadActivityResponse200
     """


    return (await asyncio_detailed(
        id=id,
activity_id=activity_id,
client=client,
body=body,

    )).parsed
