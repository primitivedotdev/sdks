from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_credential_bind_kind import AgentCredentialBindKind
from uuid import UUID






T = TypeVar("T", bound="UnbindAgentCredentialResult")



@_attrs_define
class UnbindAgentCredentialResult:
    """ 
        Attributes:
            unbound (bool):
            agent_id (UUID):
            kind (AgentCredentialBindKind):
            credential_id (UUID):
     """

    unbound: bool
    agent_id: UUID
    kind: AgentCredentialBindKind
    credential_id: UUID





    def to_dict(self) -> dict[str, Any]:
        unbound = self.unbound

        agent_id = str(self.agent_id)

        kind = self.kind.value

        credential_id = str(self.credential_id)


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "unbound": unbound,
            "agent_id": agent_id,
            "kind": kind,
            "credential_id": credential_id,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        unbound = d.pop("unbound")

        agent_id = UUID(d.pop("agent_id"))




        kind = AgentCredentialBindKind(d.pop("kind"))




        credential_id = UUID(d.pop("credential_id"))




        unbind_agent_credential_result = cls(
            unbound=unbound,
            agent_id=agent_id,
            kind=kind,
            credential_id=credential_id,
        )

        return unbind_agent_credential_result

