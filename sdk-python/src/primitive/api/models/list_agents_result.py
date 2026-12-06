from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_identity import AgentIdentity





T = TypeVar("T", bound="ListAgentsResult")



@_attrs_define
class ListAgentsResult:
    """ 
        Attributes:
            agents (list[AgentIdentity]):
     """

    agents: list[AgentIdentity]





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_identity import AgentIdentity # noqa: PLC0415
        agents = []
        for agents_item_data in self.agents:
            agents_item = agents_item_data.to_dict()
            agents.append(agents_item)




        field_dict: dict[str, Any] = {}

        field_dict.update({
            "agents": agents,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_identity import AgentIdentity # noqa: PLC0415
        d = dict(src_dict)
        agents = []
        _agents = d.pop("agents")
        for agents_item_data in (_agents):
            agents_item = AgentIdentity.from_dict(agents_item_data)



            agents.append(agents_item)


        list_agents_result = cls(
            agents=agents,
        )

        return list_agents_result

