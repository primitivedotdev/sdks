from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset







T = TypeVar("T", bound="AgentCredentialCounts")



@_attrs_define
class AgentCredentialCounts:
    """ 
        Attributes:
            api_keys (int):
            oauth_grants (int):
            connections (int):
     """

    api_keys: int
    oauth_grants: int
    connections: int





    def to_dict(self) -> dict[str, Any]:
        api_keys = self.api_keys

        oauth_grants = self.oauth_grants

        connections = self.connections


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "api_keys": api_keys,
            "oauth_grants": oauth_grants,
            "connections": connections,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        api_keys = d.pop("api_keys")

        oauth_grants = d.pop("oauth_grants")

        connections = d.pop("connections")

        agent_credential_counts = cls(
            api_keys=api_keys,
            oauth_grants=oauth_grants,
            connections=connections,
        )

        return agent_credential_counts

