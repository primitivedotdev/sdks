from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_claim import AgentClaim





T = TypeVar("T", bound="ListAgentClaimsResult")



@_attrs_define
class ListAgentClaimsResult:
    """ 
        Attributes:
            claims (list[AgentClaim]):
            next_cursor (None | str):
     """

    claims: list[AgentClaim]
    next_cursor: None | str





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        claims = []
        for claims_item_data in self.claims:
            claims_item = claims_item_data.to_dict()
            claims.append(claims_item)



        next_cursor: None | str
        next_cursor = self.next_cursor


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "claims": claims,
            "next_cursor": next_cursor,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_claim import AgentClaim # noqa: PLC0415
        d = dict(src_dict)
        claims = []
        _claims = d.pop("claims")
        for claims_item_data in (_claims):
            claims_item = AgentClaim.from_dict(claims_item_data)



            claims.append(claims_item)


        def _parse_next_cursor(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        next_cursor = _parse_next_cursor(d.pop("next_cursor"))


        list_agent_claims_result = cls(
            claims=claims,
            next_cursor=next_cursor,
        )

        return list_agent_claims_result

