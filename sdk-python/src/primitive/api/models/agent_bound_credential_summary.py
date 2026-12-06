from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_credential_bind_kind import AgentCredentialBindKind
from typing import cast
from uuid import UUID
import datetime






T = TypeVar("T", bound="AgentBoundCredentialSummary")



@_attrs_define
class AgentBoundCredentialSummary:
    """ 
        Attributes:
            kind (AgentCredentialBindKind):
            id (UUID):
            label (None | str):
            prefix (None | str):
            revoked_at (datetime.datetime | None):
            created_at (datetime.datetime):
     """

    kind: AgentCredentialBindKind
    id: UUID
    label: None | str
    prefix: None | str
    revoked_at: datetime.datetime | None
    created_at: datetime.datetime





    def to_dict(self) -> dict[str, Any]:
        kind = self.kind.value

        id = str(self.id)

        label: None | str
        label = self.label

        prefix: None | str
        prefix = self.prefix

        revoked_at: None | str
        if isinstance(self.revoked_at, datetime.datetime):
            revoked_at = self.revoked_at.isoformat()
        else:
            revoked_at = self.revoked_at

        created_at = self.created_at.isoformat()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "kind": kind,
            "id": id,
            "label": label,
            "prefix": prefix,
            "revoked_at": revoked_at,
            "created_at": created_at,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        kind = AgentCredentialBindKind(d.pop("kind"))




        id = UUID(d.pop("id"))




        def _parse_label(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        label = _parse_label(d.pop("label"))


        def _parse_prefix(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        prefix = _parse_prefix(d.pop("prefix"))


        def _parse_revoked_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                revoked_at_type_0 = datetime.datetime.fromisoformat(data)



                return revoked_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        revoked_at = _parse_revoked_at(d.pop("revoked_at"))


        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))




        agent_bound_credential_summary = cls(
            kind=kind,
            id=id,
            label=label,
            prefix=prefix,
            revoked_at=revoked_at,
            created_at=created_at,
        )

        return agent_bound_credential_summary

