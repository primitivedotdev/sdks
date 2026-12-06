from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_address import AgentAddress





T = TypeVar("T", bound="AgentAddressResult")



@_attrs_define
class AgentAddressResult:
    """ 
        Attributes:
            address (AgentAddress):
     """

    address: AgentAddress





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_address import AgentAddress # noqa: PLC0415
        address = self.address.to_dict()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "address": address,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_address import AgentAddress # noqa: PLC0415
        d = dict(src_dict)
        address = AgentAddress.from_dict(d.pop("address"))




        agent_address_result = cls(
            address=address,
        )

        return agent_address_result

