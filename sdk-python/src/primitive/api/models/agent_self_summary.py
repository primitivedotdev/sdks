from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_identity_operator_kind import AgentIdentityOperatorKind
from ..models.agent_identity_ownership_kind import AgentIdentityOwnershipKind
from ..models.agent_identity_status import AgentIdentityStatus
from typing import cast
from uuid import UUID
import datetime

if TYPE_CHECKING:
  from ..models.agent_self_address import AgentSelfAddress





T = TypeVar("T", bound="AgentSelfSummary")



@_attrs_define
class AgentSelfSummary:
    """ 
        Attributes:
            id (UUID):
            org_id (UUID):
            slug (str):
            name (str):
            description (None | str):
            ownership_kind (AgentIdentityOwnershipKind):
            operator_kind (AgentIdentityOperatorKind):
            status (AgentIdentityStatus):
            paused_at (datetime.datetime | None):
            paused_reason (None | str):
            addresses (list[AgentSelfAddress]):
     """

    id: UUID
    org_id: UUID
    slug: str
    name: str
    description: None | str
    ownership_kind: AgentIdentityOwnershipKind
    operator_kind: AgentIdentityOperatorKind
    status: AgentIdentityStatus
    paused_at: datetime.datetime | None
    paused_reason: None | str
    addresses: list[AgentSelfAddress]





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_self_address import AgentSelfAddress # noqa: PLC0415
        id = str(self.id)

        org_id = str(self.org_id)

        slug = self.slug

        name = self.name

        description: None | str
        description = self.description

        ownership_kind = self.ownership_kind.value

        operator_kind = self.operator_kind.value

        status = self.status.value

        paused_at: None | str
        if isinstance(self.paused_at, datetime.datetime):
            paused_at = self.paused_at.isoformat()
        else:
            paused_at = self.paused_at

        paused_reason: None | str
        paused_reason = self.paused_reason

        addresses = []
        for addresses_item_data in self.addresses:
            addresses_item = addresses_item_data.to_dict()
            addresses.append(addresses_item)




        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "org_id": org_id,
            "slug": slug,
            "name": name,
            "description": description,
            "ownership_kind": ownership_kind,
            "operator_kind": operator_kind,
            "status": status,
            "paused_at": paused_at,
            "paused_reason": paused_reason,
            "addresses": addresses,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_self_address import AgentSelfAddress # noqa: PLC0415
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        org_id = UUID(d.pop("org_id"))




        slug = d.pop("slug")

        name = d.pop("name")

        def _parse_description(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        description = _parse_description(d.pop("description"))


        ownership_kind = AgentIdentityOwnershipKind(d.pop("ownership_kind"))




        operator_kind = AgentIdentityOperatorKind(d.pop("operator_kind"))




        status = AgentIdentityStatus(d.pop("status"))




        def _parse_paused_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                paused_at_type_0 = datetime.datetime.fromisoformat(data)



                return paused_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        paused_at = _parse_paused_at(d.pop("paused_at"))


        def _parse_paused_reason(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        paused_reason = _parse_paused_reason(d.pop("paused_reason"))


        addresses = []
        _addresses = d.pop("addresses")
        for addresses_item_data in (_addresses):
            addresses_item = AgentSelfAddress.from_dict(addresses_item_data)



            addresses.append(addresses_item)


        agent_self_summary = cls(
            id=id,
            org_id=org_id,
            slug=slug,
            name=name,
            description=description,
            ownership_kind=ownership_kind,
            operator_kind=operator_kind,
            status=status,
            paused_at=paused_at,
            paused_reason=paused_reason,
            addresses=addresses,
        )

        return agent_self_summary

