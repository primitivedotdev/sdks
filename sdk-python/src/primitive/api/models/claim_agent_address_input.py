from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset







T = TypeVar("T", bound="ClaimAgentAddressInput")



@_attrs_define
class ClaimAgentAddressInput:
    """ 
        Attributes:
            address (str):
            display_name (str):
            include_prior_history (bool | Unset):
            reclaim_retired (bool | Unset):
     """

    address: str
    display_name: str
    include_prior_history: bool | Unset = UNSET
    reclaim_retired: bool | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        address = self.address

        display_name = self.display_name

        include_prior_history = self.include_prior_history

        reclaim_retired = self.reclaim_retired


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "address": address,
            "display_name": display_name,
        })
        if include_prior_history is not UNSET:
            field_dict["include_prior_history"] = include_prior_history
        if reclaim_retired is not UNSET:
            field_dict["reclaim_retired"] = reclaim_retired

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        address = d.pop("address")

        display_name = d.pop("display_name")

        include_prior_history = d.pop("include_prior_history", UNSET)

        reclaim_retired = d.pop("reclaim_retired", UNSET)

        claim_agent_address_input = cls(
            address=address,
            display_name=display_name,
            include_prior_history=include_prior_history,
            reclaim_retired=reclaim_retired,
        )

        return claim_agent_address_input

