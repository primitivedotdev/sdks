from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast
from uuid import UUID
import datetime






T = TypeVar("T", bound="AgentSelfAddress")



@_attrs_define
class AgentSelfAddress:
    """ 
        Attributes:
            id (UUID):
            address (str):
            display_name (str):
            history_access_from (datetime.datetime):
     """

    id: UUID
    address: str
    display_name: str
    history_access_from: datetime.datetime





    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        address = self.address

        display_name = self.display_name

        history_access_from = self.history_access_from.isoformat()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "address": address,
            "display_name": display_name,
            "history_access_from": history_access_from,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        address = d.pop("address")

        display_name = d.pop("display_name")

        history_access_from = datetime.datetime.fromisoformat(d.pop("history_access_from"))




        agent_self_address = cls(
            id=id,
            address=address,
            display_name=display_name,
            history_access_from=history_access_from,
        )

        return agent_self_address

