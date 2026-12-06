from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_claim import AgentClaim





T = TypeVar("T", bound="AgentClaimDetailResult")



@_attrs_define
class AgentClaimDetailResult:
    """ 
        Attributes:
            claim (AgentClaim):
     """

    claim: AgentClaim





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        claim = self.claim.to_dict()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "claim": claim,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        d = dict(src_dict)
        claim = AgentClaim.from_dict(d.pop("claim"))




        agent_claim_detail_result = cls(
            claim=claim,
        )

        return agent_claim_detail_result

