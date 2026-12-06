from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_credential_bind_kind import AgentCredentialBindKind
from uuid import UUID






T = TypeVar("T", bound="BindAgentCredentialResult")



@_attrs_define
class BindAgentCredentialResult:
    """ 
        Attributes:
            bound (bool):
            agent_id (UUID):
            kind (AgentCredentialBindKind):
            credential_id (UUID):
            backfilled_activities (int):
            folded_collisions (int):
     """

    bound: bool
    agent_id: UUID
    kind: AgentCredentialBindKind
    credential_id: UUID
    backfilled_activities: int
    folded_collisions: int





    def to_dict(self) -> dict[str, Any]:
        bound = self.bound

        agent_id = str(self.agent_id)

        kind = self.kind.value

        credential_id = str(self.credential_id)

        backfilled_activities = self.backfilled_activities

        folded_collisions = self.folded_collisions


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "bound": bound,
            "agent_id": agent_id,
            "kind": kind,
            "credential_id": credential_id,
            "backfilled_activities": backfilled_activities,
            "folded_collisions": folded_collisions,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        bound = d.pop("bound")

        agent_id = UUID(d.pop("agent_id"))




        kind = AgentCredentialBindKind(d.pop("kind"))




        credential_id = UUID(d.pop("credential_id"))




        backfilled_activities = d.pop("backfilled_activities")

        folded_collisions = d.pop("folded_collisions")

        bind_agent_credential_result = cls(
            bound=bound,
            agent_id=agent_id,
            kind=kind,
            credential_id=credential_id,
            backfilled_activities=backfilled_activities,
            folded_collisions=folded_collisions,
        )

        return bind_agent_credential_result

