from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.send_complete_thread_claim_kind import SendCompleteThreadClaimKind
from ..models.send_complete_thread_claim_status import SendCompleteThreadClaimStatus
from typing import cast
from uuid import UUID

if TYPE_CHECKING:
  from ..models.send_complete_thread_claim_data import SendCompleteThreadClaimData





T = TypeVar("T", bound="SendCompleteThreadClaim")



@_attrs_define
class SendCompleteThreadClaim:
    """ 
        Attributes:
            kind (SendCompleteThreadClaimKind):
            thread_id (UUID): UUID of the thread owning the activity claim.
            activity_id (UUID): UUID of the thread activity claim to complete.
            if_revision (int): Expected current revision of the activity; stale revisions abort the send with 409 conflict.
            status (SendCompleteThreadClaimStatus | Unset): Outcome status recorded when the server accepts the outbound
                email. Defaults to succeeded. Default: SendCompleteThreadClaimStatus.SUCCEEDED.
            summary (str | Unset):
            detail (None | str | Unset):
            data (SendCompleteThreadClaimData | Unset):
     """

    kind: SendCompleteThreadClaimKind
    thread_id: UUID
    activity_id: UUID
    if_revision: int
    status: SendCompleteThreadClaimStatus | Unset = SendCompleteThreadClaimStatus.SUCCEEDED
    summary: str | Unset = UNSET
    detail: None | str | Unset = UNSET
    data: SendCompleteThreadClaimData | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.send_complete_thread_claim_data import SendCompleteThreadClaimData # noqa: PLC0415
        kind = self.kind.value

        thread_id = str(self.thread_id)

        activity_id = str(self.activity_id)

        if_revision = self.if_revision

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


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "kind": kind,
            "thread_id": thread_id,
            "activity_id": activity_id,
            "if_revision": if_revision,
        })
        if status is not UNSET:
            field_dict["status"] = status
        if summary is not UNSET:
            field_dict["summary"] = summary
        if detail is not UNSET:
            field_dict["detail"] = detail
        if data is not UNSET:
            field_dict["data"] = data

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.send_complete_thread_claim_data import SendCompleteThreadClaimData # noqa: PLC0415
        d = dict(src_dict)
        kind = SendCompleteThreadClaimKind(d.pop("kind"))




        thread_id = UUID(d.pop("thread_id"))




        activity_id = UUID(d.pop("activity_id"))




        if_revision = d.pop("if_revision")

        _status = d.pop("status", UNSET)
        status: SendCompleteThreadClaimStatus | Unset
        if isinstance(_status,  Unset):
            status = UNSET
        else:
            status = SendCompleteThreadClaimStatus(_status)




        summary = d.pop("summary", UNSET)

        def _parse_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        detail = _parse_detail(d.pop("detail", UNSET))


        _data = d.pop("data", UNSET)
        data: SendCompleteThreadClaimData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = SendCompleteThreadClaimData.from_dict(_data)




        send_complete_thread_claim = cls(
            kind=kind,
            thread_id=thread_id,
            activity_id=activity_id,
            if_revision=if_revision,
            status=status,
            summary=summary,
            detail=detail,
            data=data,
        )

        return send_complete_thread_claim

