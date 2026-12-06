from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.thread_activity_kind import ThreadActivityKind
from ..models.thread_activity_status import ThreadActivityStatus
from ..models.thread_activity_visibility import ThreadActivityVisibility
from typing import cast
from uuid import UUID

if TYPE_CHECKING:
  from ..models.activity_external_ref import ActivityExternalRef
  from ..models.create_thread_activity_input_data import CreateThreadActivityInputData





T = TypeVar("T", bound="CreateThreadActivityInput")



@_attrs_define
class CreateThreadActivityInput:
    """ 
        Attributes:
            summary (str):
            kind (ThreadActivityKind | Unset): Category of an agent-reported thread activity.
            action (str | Unset): Lowercase action slug (for example `brex.upload_invoice`).
            status (ThreadActivityStatus | Unset): Outcome status of an agent-reported thread activity.
            detail (None | str | Unset):
            email_id (UUID | Unset):
            sent_email_id (UUID | Unset):
            external_ref (ActivityExternalRef | None | Unset):
            data (CreateThreadActivityInputData | Unset):
            run_id (None | str | Unset):
            trace_url (None | str | Unset): Optional `http://` or `https://` URL linking to an execution trace for this
                activity.
            idempotency_key (str | Unset):
            if_absent (bool | Unset): When true with idempotency_key, atomically claim work only if no active or completed
                activity exists for this actor and key (takes over expired started claims; otherwise returns 409 with
                error.details.activity).
            claim_ttl_seconds (int | Unset): Optional lease duration in seconds (1 to 86400) for status started claims.
            visibility (ThreadActivityVisibility | Unset): Visibility of a thread activity (`thread` is shared with scoped
                readers; `actor_only` is private to the creating actor unless an auditor passes `include_private=true`).
     """

    summary: str
    kind: ThreadActivityKind | Unset = UNSET
    action: str | Unset = UNSET
    status: ThreadActivityStatus | Unset = UNSET
    detail: None | str | Unset = UNSET
    email_id: UUID | Unset = UNSET
    sent_email_id: UUID | Unset = UNSET
    external_ref: ActivityExternalRef | None | Unset = UNSET
    data: CreateThreadActivityInputData | Unset = UNSET
    run_id: None | str | Unset = UNSET
    trace_url: None | str | Unset = UNSET
    idempotency_key: str | Unset = UNSET
    if_absent: bool | Unset = UNSET
    claim_ttl_seconds: int | Unset = UNSET
    visibility: ThreadActivityVisibility | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.create_thread_activity_input_data import CreateThreadActivityInputData # noqa: PLC0415
        summary = self.summary

        kind: str | Unset = UNSET
        if not isinstance(self.kind, Unset):
            kind = self.kind.value


        action = self.action

        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value


        detail: None | str | Unset
        if isinstance(self.detail, Unset):
            detail = UNSET
        else:
            detail = self.detail

        email_id: str | Unset = UNSET
        if not isinstance(self.email_id, Unset):
            email_id = str(self.email_id)

        sent_email_id: str | Unset = UNSET
        if not isinstance(self.sent_email_id, Unset):
            sent_email_id = str(self.sent_email_id)

        external_ref: dict[str, Any] | None | Unset
        if isinstance(self.external_ref, Unset):
            external_ref = UNSET
        elif isinstance(self.external_ref, ActivityExternalRef):
            external_ref = self.external_ref.to_dict()
        else:
            external_ref = self.external_ref

        data: dict[str, Any] | Unset = UNSET
        if not isinstance(self.data, Unset):
            data = self.data.to_dict()

        run_id: None | str | Unset
        if isinstance(self.run_id, Unset):
            run_id = UNSET
        else:
            run_id = self.run_id

        trace_url: None | str | Unset
        if isinstance(self.trace_url, Unset):
            trace_url = UNSET
        else:
            trace_url = self.trace_url

        idempotency_key = self.idempotency_key

        if_absent = self.if_absent

        claim_ttl_seconds = self.claim_ttl_seconds

        visibility: str | Unset = UNSET
        if not isinstance(self.visibility, Unset):
            visibility = self.visibility.value



        field_dict: dict[str, Any] = {}

        field_dict.update({
            "summary": summary,
        })
        if kind is not UNSET:
            field_dict["kind"] = kind
        if action is not UNSET:
            field_dict["action"] = action
        if status is not UNSET:
            field_dict["status"] = status
        if detail is not UNSET:
            field_dict["detail"] = detail
        if email_id is not UNSET:
            field_dict["email_id"] = email_id
        if sent_email_id is not UNSET:
            field_dict["sent_email_id"] = sent_email_id
        if external_ref is not UNSET:
            field_dict["external_ref"] = external_ref
        if data is not UNSET:
            field_dict["data"] = data
        if run_id is not UNSET:
            field_dict["run_id"] = run_id
        if trace_url is not UNSET:
            field_dict["trace_url"] = trace_url
        if idempotency_key is not UNSET:
            field_dict["idempotency_key"] = idempotency_key
        if if_absent is not UNSET:
            field_dict["if_absent"] = if_absent
        if claim_ttl_seconds is not UNSET:
            field_dict["claim_ttl_seconds"] = claim_ttl_seconds
        if visibility is not UNSET:
            field_dict["visibility"] = visibility

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.create_thread_activity_input_data import CreateThreadActivityInputData # noqa: PLC0415
        d = dict(src_dict)
        summary = d.pop("summary")

        _kind = d.pop("kind", UNSET)
        kind: ThreadActivityKind | Unset
        if isinstance(_kind,  Unset):
            kind = UNSET
        else:
            kind = ThreadActivityKind(_kind)




        action = d.pop("action", UNSET)

        _status = d.pop("status", UNSET)
        status: ThreadActivityStatus | Unset
        if isinstance(_status,  Unset):
            status = UNSET
        else:
            status = ThreadActivityStatus(_status)




        def _parse_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        detail = _parse_detail(d.pop("detail", UNSET))


        _email_id = d.pop("email_id", UNSET)
        email_id: UUID | Unset
        if isinstance(_email_id,  Unset):
            email_id = UNSET
        else:
            email_id = UUID(_email_id)




        _sent_email_id = d.pop("sent_email_id", UNSET)
        sent_email_id: UUID | Unset
        if isinstance(_sent_email_id,  Unset):
            sent_email_id = UNSET
        else:
            sent_email_id = UUID(_sent_email_id)




        def _parse_external_ref(data: object) -> ActivityExternalRef | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, dict):
                    raise TypeError()
                external_ref_type_1 = ActivityExternalRef.from_dict(data)



                return external_ref_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(ActivityExternalRef | None | Unset, data)

        external_ref = _parse_external_ref(d.pop("external_ref", UNSET))


        _data = d.pop("data", UNSET)
        data: CreateThreadActivityInputData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = CreateThreadActivityInputData.from_dict(_data)




        def _parse_run_id(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        run_id = _parse_run_id(d.pop("run_id", UNSET))


        def _parse_trace_url(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        trace_url = _parse_trace_url(d.pop("trace_url", UNSET))


        idempotency_key = d.pop("idempotency_key", UNSET)

        if_absent = d.pop("if_absent", UNSET)

        claim_ttl_seconds = d.pop("claim_ttl_seconds", UNSET)

        _visibility = d.pop("visibility", UNSET)
        visibility: ThreadActivityVisibility | Unset
        if isinstance(_visibility,  Unset):
            visibility = UNSET
        else:
            visibility = ThreadActivityVisibility(_visibility)




        create_thread_activity_input = cls(
            summary=summary,
            kind=kind,
            action=action,
            status=status,
            detail=detail,
            email_id=email_id,
            sent_email_id=sent_email_id,
            external_ref=external_ref,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            idempotency_key=idempotency_key,
            if_absent=if_absent,
            claim_ttl_seconds=claim_ttl_seconds,
            visibility=visibility,
        )

        return create_thread_activity_input

