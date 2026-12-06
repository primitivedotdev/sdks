from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.send_complete_agent_claim_kind import SendCompleteAgentClaimKind
from ..models.send_complete_agent_claim_status import SendCompleteAgentClaimStatus
from typing import cast
from uuid import UUID

if TYPE_CHECKING:
  from ..models.send_complete_agent_claim_data import SendCompleteAgentClaimData





T = TypeVar("T", bound="SendCompleteAgentClaim")



@_attrs_define
class SendCompleteAgentClaim:
    """ 
        Attributes:
            kind (SendCompleteAgentClaimKind):
            claim_id (UUID): UUID of the cross-thread agent claim to complete.
            if_revision (int): Expected current revision of the claim; stale revisions abort the send with 409 conflict.
            status (SendCompleteAgentClaimStatus | Unset): Outcome status recorded when the server accepts the outbound
                email. Defaults to succeeded. Default: SendCompleteAgentClaimStatus.SUCCEEDED.
            summary (str | Unset):
            detail (None | str | Unset):
            data (SendCompleteAgentClaimData | Unset):
            activity_id (None | Unset | UUID): Optional thread activity UUID to audit-link on the completed agent claim.
            retain_seconds (int | Unset): Retention TTL in seconds counted from this completion.
     """

    kind: SendCompleteAgentClaimKind
    claim_id: UUID
    if_revision: int
    status: SendCompleteAgentClaimStatus | Unset = SendCompleteAgentClaimStatus.SUCCEEDED
    summary: str | Unset = UNSET
    detail: None | str | Unset = UNSET
    data: SendCompleteAgentClaimData | Unset = UNSET
    activity_id: None | Unset | UUID = UNSET
    retain_seconds: int | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.send_complete_agent_claim_data import SendCompleteAgentClaimData # noqa: PLC0415
        kind = self.kind.value

        claim_id = str(self.claim_id)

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

        activity_id: None | str | Unset
        if isinstance(self.activity_id, Unset):
            activity_id = UNSET
        elif isinstance(self.activity_id, UUID):
            activity_id = str(self.activity_id)
        else:
            activity_id = self.activity_id

        retain_seconds = self.retain_seconds


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "kind": kind,
            "claim_id": claim_id,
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
        if activity_id is not UNSET:
            field_dict["activity_id"] = activity_id
        if retain_seconds is not UNSET:
            field_dict["retain_seconds"] = retain_seconds

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.send_complete_agent_claim_data import SendCompleteAgentClaimData # noqa: PLC0415
        d = dict(src_dict)
        kind = SendCompleteAgentClaimKind(d.pop("kind"))




        claim_id = UUID(d.pop("claim_id"))




        if_revision = d.pop("if_revision")

        _status = d.pop("status", UNSET)
        status: SendCompleteAgentClaimStatus | Unset
        if isinstance(_status,  Unset):
            status = UNSET
        else:
            status = SendCompleteAgentClaimStatus(_status)




        summary = d.pop("summary", UNSET)

        def _parse_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        detail = _parse_detail(d.pop("detail", UNSET))


        _data = d.pop("data", UNSET)
        data: SendCompleteAgentClaimData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = SendCompleteAgentClaimData.from_dict(_data)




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


        retain_seconds = d.pop("retain_seconds", UNSET)

        send_complete_agent_claim = cls(
            kind=kind,
            claim_id=claim_id,
            if_revision=if_revision,
            status=status,
            summary=summary,
            detail=detail,
            data=data,
            activity_id=activity_id,
            retain_seconds=retain_seconds,
        )

        return send_complete_agent_claim

