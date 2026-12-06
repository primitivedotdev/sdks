from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_identity_detail import AgentIdentityDetail





T = TypeVar("T", bound="AgentDetailResult")



@_attrs_define
class AgentDetailResult:
    """ 
        Attributes:
            agent (AgentIdentityDetail):
     """

    agent: AgentIdentityDetail





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        agent = self.agent.to_dict()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "agent": agent,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        d = dict(src_dict)
        agent = AgentIdentityDetail.from_dict(d.pop("agent"))




        agent_detail_result = cls(
            agent=agent,
        )

        return agent_detail_result

