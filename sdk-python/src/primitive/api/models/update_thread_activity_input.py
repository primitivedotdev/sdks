from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.thread_activity_status import ThreadActivityStatus
from ..models.thread_activity_visibility import ThreadActivityVisibility
from typing import cast

if TYPE_CHECKING:
  from ..models.activity_external_ref import ActivityExternalRef
  from ..models.update_thread_activity_input_data import UpdateThreadActivityInputData





T = TypeVar("T", bound="UpdateThreadActivityInput")



@_attrs_define
class UpdateThreadActivityInput:
    """ 
        Attributes:
            status (ThreadActivityStatus | Unset): Outcome status of an agent-reported thread activity.
            summary (str | Unset):
            detail (None | str | Unset):
            external_ref (ActivityExternalRef | None | Unset):
            data (UpdateThreadActivityInputData | Unset):
            run_id (None | str | Unset):
            trace_url (None | str | Unset): Optional `http://` or `https://` URL linking to an execution trace for this
                activity.
            visibility (ThreadActivityVisibility | Unset): Visibility of a thread activity (`thread` is shared with scoped
                readers; `actor_only` is private to the creating actor unless an auditor passes `include_private=true`).
            claim_ttl_seconds (int | None | Unset): Optional lease duration in seconds (1 to 86400) when status is started
                (null clears).
            if_revision (int | Unset): Expected current revision for compare-and-set updates (returns 409 with
                error.details.activity on mismatch).
     """

    status: ThreadActivityStatus | Unset = UNSET
    summary: str | Unset = UNSET
    detail: None | str | Unset = UNSET
    external_ref: ActivityExternalRef | None | Unset = UNSET
    data: UpdateThreadActivityInputData | Unset = UNSET
    run_id: None | str | Unset = UNSET
    trace_url: None | str | Unset = UNSET
    visibility: ThreadActivityVisibility | Unset = UNSET
    claim_ttl_seconds: int | None | Unset = UNSET
    if_revision: int | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.update_thread_activity_input_data import UpdateThreadActivityInputData # noqa: PLC0415
        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value


        summary = self.summary

        detail: None | str | Unset
        if isinstance(self.detail, Unset):
            detail = UNSET
        else:
            detail = self.detail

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

        visibility: str | Unset = UNSET
        if not isinstance(self.visibility, Unset):
            visibility = self.visibility.value


        claim_ttl_seconds: int | None | Unset
        if isinstance(self.claim_ttl_seconds, Unset):
            claim_ttl_seconds = UNSET
        else:
            claim_ttl_seconds = self.claim_ttl_seconds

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
        if external_ref is not UNSET:
            field_dict["external_ref"] = external_ref
        if data is not UNSET:
            field_dict["data"] = data
        if run_id is not UNSET:
            field_dict["run_id"] = run_id
        if trace_url is not UNSET:
            field_dict["trace_url"] = trace_url
        if visibility is not UNSET:
            field_dict["visibility"] = visibility
        if claim_ttl_seconds is not UNSET:
            field_dict["claim_ttl_seconds"] = claim_ttl_seconds
        if if_revision is not UNSET:
            field_dict["if_revision"] = if_revision

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.update_thread_activity_input_data import UpdateThreadActivityInputData # noqa: PLC0415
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
        data: UpdateThreadActivityInputData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = UpdateThreadActivityInputData.from_dict(_data)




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


        _visibility = d.pop("visibility", UNSET)
        visibility: ThreadActivityVisibility | Unset
        if isinstance(_visibility,  Unset):
            visibility = UNSET
        else:
            visibility = ThreadActivityVisibility(_visibility)




        def _parse_claim_ttl_seconds(data: object) -> int | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(int | None | Unset, data)

        claim_ttl_seconds = _parse_claim_ttl_seconds(d.pop("claim_ttl_seconds", UNSET))


        if_revision = d.pop("if_revision", UNSET)

        update_thread_activity_input = cls(
            status=status,
            summary=summary,
            detail=detail,
            external_ref=external_ref,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            visibility=visibility,
            claim_ttl_seconds=claim_ttl_seconds,
            if_revision=if_revision,
        )

        return update_thread_activity_input

