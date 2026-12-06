from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_claim import AgentClaim





T = TypeVar("T", bound="AgentClaimWriteResult")



@_attrs_define
class AgentClaimWriteResult:
    """ 
        Attributes:
            claim (AgentClaim):
            updated (bool):
     """

    claim: AgentClaim
    updated: bool





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        claim = self.claim.to_dict()

        updated = self.updated


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "claim": claim,
            "updated": updated,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        d = dict(src_dict)
        claim = AgentClaim.from_dict(d.pop("claim"))




        updated = d.pop("updated")

        agent_claim_write_result = cls(
            claim=claim,
            updated=updated,
        )

        return agent_claim_write_result

