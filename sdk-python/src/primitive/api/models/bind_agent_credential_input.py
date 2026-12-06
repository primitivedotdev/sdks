from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_credential_bind_kind import AgentCredentialBindKind
from uuid import UUID






T = TypeVar("T", bound="BindAgentCredentialInput")



@_attrs_define
class BindAgentCredentialInput:
    """ 
        Attributes:
            credential_id (UUID):
            kind (AgentCredentialBindKind | Unset):
     """

    credential_id: UUID
    kind: AgentCredentialBindKind | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        credential_id = str(self.credential_id)

        kind: str | Unset = UNSET
        if not isinstance(self.kind, Unset):
            kind = self.kind.value



        field_dict: dict[str, Any] = {}

        field_dict.update({
            "credential_id": credential_id,
        })
        if kind is not UNSET:
            field_dict["kind"] = kind

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        credential_id = UUID(d.pop("credential_id"))




        _kind = d.pop("kind", UNSET)
        kind: AgentCredentialBindKind | Unset
        if isinstance(_kind,  Unset):
            kind = UNSET
        else:
            kind = AgentCredentialBindKind(_kind)




        bind_agent_credential_input = cls(
            credential_id=credential_id,
            kind=kind,
        )

        return bind_agent_credential_input

