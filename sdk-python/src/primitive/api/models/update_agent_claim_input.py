from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.thread_activity_status import ThreadActivityStatus
from typing import cast
from uuid import UUID

if TYPE_CHECKING:
  from ..models.update_agent_claim_input_data import UpdateAgentClaimInputData





T = TypeVar("T", bound="UpdateAgentClaimInput")



@_attrs_define
class UpdateAgentClaimInput:
    """ 
        Attributes:
            status (ThreadActivityStatus | Unset): Outcome status of an agent-reported thread activity.
            summary (str | Unset):
            detail (None | str | Unset):
            data (UpdateAgentClaimInputData | Unset):
            run_id (None | str | Unset):
            trace_url (None | str | Unset):
            activity_id (None | Unset | UUID):
            sent_email_id (None | Unset | UUID):
            claim_ttl_seconds (int | None | Unset):
            retain_seconds (int | Unset): Optional new retention window in seconds (60 to 31536000), counted from this PATCH
                request. If omitted, any future retain_until set at creation is preserved, or defaults to 30 days from
                completion when transitioning to succeeded, failed, or skipped.
            if_revision (int | Unset): Optimistic compare-and-set revision; mismatch returns 409 carrying
                error.details.claim.
     """

    status: ThreadActivityStatus | Unset = UNSET
    summary: str | Unset = UNSET
    detail: None | str | Unset = UNSET
    data: UpdateAgentClaimInputData | Unset = UNSET
    run_id: None | str | Unset = UNSET
    trace_url: None | str | Unset = UNSET
    activity_id: None | Unset | UUID = UNSET
    sent_email_id: None | Unset | UUID = UNSET
    claim_ttl_seconds: int | None | Unset = UNSET
    retain_seconds: int | Unset = UNSET
    if_revision: int | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.update_agent_claim_input_data import UpdateAgentClaimInputData # noqa: PLC0415
        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value


        summary = self.summary

        detail: None | str | Unset
        if isinstance(self.detail, Unset):
            detail = UNSET
        else:
            detail = self.detail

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

        activity_id: None | str | Unset
        if isinstance(self.activity_id, Unset):
            activity_id = UNSET
        elif isinstance(self.activity_id, UUID):
            activity_id = str(self.activity_id)
        else:
            activity_id = self.activity_id

        sent_email_id: None | str | Unset
        if isinstance(self.sent_email_id, Unset):
            sent_email_id = UNSET
        elif isinstance(self.sent_email_id, UUID):
            sent_email_id = str(self.sent_email_id)
        else:
            sent_email_id = self.sent_email_id

        claim_ttl_seconds: int | None | Unset
        if isinstance(self.claim_ttl_seconds, Unset):
            claim_ttl_seconds = UNSET
        else:
            claim_ttl_seconds = self.claim_ttl_seconds

        retain_seconds = self.retain_seconds

        if_revision = self.if_revision


        field_dict: dict[str, Any] = {}

        field_dict.update({
        })
        if status is not UNSET:
            field_dict["status"] = status
        if summary is not UNSET:
            field_dict["summary"] = summary
        if detail is not UNSET:
            field_dict["detail"] = detail
        if data is not UNSET:
            field_dict["data"] = data
        if run_id is not UNSET:
            field_dict["run_id"] = run_id
        if trace_url is not UNSET:
            field_dict["trace_url"] = trace_url
        if activity_id is not UNSET:
            field_dict["activity_id"] = activity_id
        if sent_email_id is not UNSET:
            field_dict["sent_email_id"] = sent_email_id
        if claim_ttl_seconds is not UNSET:
            field_dict["claim_ttl_seconds"] = claim_ttl_seconds
        if retain_seconds is not UNSET:
            field_dict["retain_seconds"] = retain_seconds
        if if_revision is not UNSET:
            field_dict["if_revision"] = if_revision

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.update_agent_claim_input_data import UpdateAgentClaimInputData # noqa: PLC0415
        d = dict(src_dict)
        _status = d.pop("status", UNSET)
        status: ThreadActivityStatus | Unset
        if isinstance(_status,  Unset):
            status = UNSET
        else:
            status = ThreadActivityStatus(_status)




        summary = d.pop("summary", UNSET)

        def _parse_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        detail = _parse_detail(d.pop("detail", UNSET))


        _data = d.pop("data", UNSET)
        data: UpdateAgentClaimInputData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = UpdateAgentClaimInputData.from_dict(_data)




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


        def _parse_activity_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                activity_id_type_0 = UUID(data)



                return activity_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        activity_id = _parse_activity_id(d.pop("activity_id", UNSET))


        def _parse_sent_email_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                sent_email_id_type_0 = UUID(data)



                return sent_email_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        sent_email_id = _parse_sent_email_id(d.pop("sent_email_id", UNSET))


        def _parse_claim_ttl_seconds(data: object) -> int | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(int | None | Unset, data)

        claim_ttl_seconds = _parse_claim_ttl_seconds(d.pop("claim_ttl_seconds", UNSET))


        retain_seconds = d.pop("retain_seconds", UNSET)

        if_revision = d.pop("if_revision", UNSET)

        update_agent_claim_input = cls(
            status=status,
            summary=summary,
            detail=detail,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            activity_id=activity_id,
            sent_email_id=sent_email_id,
            claim_ttl_seconds=claim_ttl_seconds,
            retain_seconds=retain_seconds,
            if_revision=if_revision,
        )

        return update_agent_claim_input

