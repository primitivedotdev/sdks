from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset







T = TypeVar("T", bound="ResumeAgentInput")



@_attrs_define
class ResumeAgentInput:
    """ 
        Attributes:
            release_held_sends (bool | Unset):  Default: False.
     """

    release_held_sends: bool | Unset = False





    def to_dict(self) -> dict[str, Any]:
        release_held_sends = self.release_held_sends


        field_dict: dict[str, Any] = {}

        field_dict.update({
        })
        if release_held_sends is not UNSET:
            field_dict["release_held_sends"] = release_held_sends

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        release_held_sends = d.pop("release_held_sends", UNSET)

        resume_agent_input = cls(
            release_held_sends=release_held_sends,
        )

        return resume_agent_input

