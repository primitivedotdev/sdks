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
  from ..models.agent_address import AgentAddress
  from ..models.agent_bound_credential_summary import AgentBoundCredentialSummary
  from ..models.agent_credential_counts import AgentCredentialCounts





T = TypeVar("T", bound="AgentIdentityDetail")



@_attrs_define
class AgentIdentityDetail:
    """ 
        Attributes:
            id (UUID):
            org_id (UUID):
            slug (str):
            name (str):
            description (None | str):
            ownership_kind (AgentIdentityOwnershipKind):
            owner_user_id (UUID):
            owner_label (None | str):
            owner_group_id (None | UUID):
            owner_group_name (None | str):
            operator_kind (AgentIdentityOperatorKind):
            vendor_name (None | str):
            vendor_contact_email (None | str):
            status (AgentIdentityStatus):
            paused_at (datetime.datetime | None):
            paused_by_user_id (None | UUID):
            paused_reason (None | str):
            retired_at (datetime.datetime | None):
            retired_by_user_id (None | UUID):
            envelope_grant_id (None | UUID):
            addresses (list[AgentAddress]):
            credential_counts (AgentCredentialCounts):
            created_by_user_id (None | UUID):
            created_at (datetime.datetime):
            updated_at (datetime.datetime):
            credentials (list[AgentBoundCredentialSummary]):
            retired_addresses (list[AgentAddress]):
     """

    id: UUID
    org_id: UUID
    slug: str
    name: str
    description: None | str
    ownership_kind: AgentIdentityOwnershipKind
    owner_user_id: UUID
    owner_label: None | str
    owner_group_id: None | UUID
    owner_group_name: None | str
    operator_kind: AgentIdentityOperatorKind
    vendor_name: None | str
    vendor_contact_email: None | str
    status: AgentIdentityStatus
    paused_at: datetime.datetime | None
    paused_by_user_id: None | UUID
    paused_reason: None | str
    retired_at: datetime.datetime | None
    retired_by_user_id: None | UUID
    envelope_grant_id: None | UUID
    addresses: list[AgentAddress]
    credential_counts: AgentCredentialCounts
    created_by_user_id: None | UUID
    created_at: datetime.datetime
    updated_at: datetime.datetime
    credentials: list[AgentBoundCredentialSummary]
    retired_addresses: list[AgentAddress]





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_address import AgentAddress # noqa: PLC0415
        from ..models.agent_bound_credential_summary import AgentBoundCredentialSummary # noqa: PLC0415
        from ..models.agent_credential_counts import AgentCredentialCounts # noqa: PLC0415
        id = str(self.id)

        org_id = str(self.org_id)

        slug = self.slug

        name = self.name

        description: None | str
        description = self.description

        ownership_kind = self.ownership_kind.value

        owner_user_id = str(self.owner_user_id)

        owner_label: None | str
        owner_label = self.owner_label

        owner_group_id: None | str
        if isinstance(self.owner_group_id, UUID):
            owner_group_id = str(self.owner_group_id)
        else:
            owner_group_id = self.owner_group_id

        owner_group_name: None | str
        owner_group_name = self.owner_group_name

        operator_kind = self.operator_kind.value

        vendor_name: None | str
        vendor_name = self.vendor_name

        vendor_contact_email: None | str
        vendor_contact_email = self.vendor_contact_email

        status = self.status.value

        paused_at: None | str
        if isinstance(self.paused_at, datetime.datetime):
            paused_at = self.paused_at.isoformat()
        else:
            paused_at = self.paused_at

        paused_by_user_id: None | str
        if isinstance(self.paused_by_user_id, UUID):
            paused_by_user_id = str(self.paused_by_user_id)
        else:
            paused_by_user_id = self.paused_by_user_id

        paused_reason: None | str
        paused_reason = self.paused_reason

        retired_at: None | str
        if isinstance(self.retired_at, datetime.datetime):
            retired_at = self.retired_at.isoformat()
        else:
            retired_at = self.retired_at

        retired_by_user_id: None | str
        if isinstance(self.retired_by_user_id, UUID):
            retired_by_user_id = str(self.retired_by_user_id)
        else:
            retired_by_user_id = self.retired_by_user_id

        envelope_grant_id: None | str
        if isinstance(self.envelope_grant_id, UUID):
            envelope_grant_id = str(self.envelope_grant_id)
        else:
            envelope_grant_id = self.envelope_grant_id

        addresses = []
        for addresses_item_data in self.addresses:
            addresses_item = addresses_item_data.to_dict()
            addresses.append(addresses_item)



        credential_counts = self.credential_counts.to_dict()

        created_by_user_id: None | str
        if isinstance(self.created_by_user_id, UUID):
            created_by_user_id = str(self.created_by_user_id)
        else:
            created_by_user_id = self.created_by_user_id

        created_at = self.created_at.isoformat()

        updated_at = self.updated_at.isoformat()

        credentials = []
        for credentials_item_data in self.credentials:
            credentials_item = credentials_item_data.to_dict()
            credentials.append(credentials_item)



        retired_addresses = []
        for retired_addresses_item_data in self.retired_addresses:
            retired_addresses_item = retired_addresses_item_data.to_dict()
            retired_addresses.append(retired_addresses_item)




        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "org_id": org_id,
            "slug": slug,
            "name": name,
            "description": description,
            "ownership_kind": ownership_kind,
            "owner_user_id": owner_user_id,
            "owner_label": owner_label,
            "owner_group_id": owner_group_id,
            "owner_group_name": owner_group_name,
            "operator_kind": operator_kind,
            "vendor_name": vendor_name,
            "vendor_contact_email": vendor_contact_email,
            "status": status,
            "paused_at": paused_at,
            "paused_by_user_id": paused_by_user_id,
            "paused_reason": paused_reason,
            "retired_at": retired_at,
            "retired_by_user_id": retired_by_user_id,
            "envelope_grant_id": envelope_grant_id,
            "addresses": addresses,
            "credential_counts": credential_counts,
            "created_by_user_id": created_by_user_id,
            "created_at": created_at,
            "updated_at": updated_at,
            "credentials": credentials,
            "retired_addresses": retired_addresses,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_address import AgentAddress # noqa: PLC0415
        from ..models.agent_bound_credential_summary import AgentBoundCredentialSummary # noqa: PLC0415
        from ..models.agent_credential_counts import AgentCredentialCounts # noqa: PLC0415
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




        owner_user_id = UUID(d.pop("owner_user_id"))




        def _parse_owner_label(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        owner_label = _parse_owner_label(d.pop("owner_label"))


        def _parse_owner_group_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                owner_group_id_type_0 = UUID(data)



                return owner_group_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        owner_group_id = _parse_owner_group_id(d.pop("owner_group_id"))


        def _parse_owner_group_name(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        owner_group_name = _parse_owner_group_name(d.pop("owner_group_name"))


        operator_kind = AgentIdentityOperatorKind(d.pop("operator_kind"))




        def _parse_vendor_name(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        vendor_name = _parse_vendor_name(d.pop("vendor_name"))


        def _parse_vendor_contact_email(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        vendor_contact_email = _parse_vendor_contact_email(d.pop("vendor_contact_email"))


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


        def _parse_paused_by_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                paused_by_user_id_type_0 = UUID(data)



                return paused_by_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        paused_by_user_id = _parse_paused_by_user_id(d.pop("paused_by_user_id"))


        def _parse_paused_reason(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        paused_reason = _parse_paused_reason(d.pop("paused_reason"))


        def _parse_retired_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                retired_at_type_0 = datetime.datetime.fromisoformat(data)



                return retired_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        retired_at = _parse_retired_at(d.pop("retired_at"))


        def _parse_retired_by_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                retired_by_user_id_type_0 = UUID(data)



                return retired_by_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        retired_by_user_id = _parse_retired_by_user_id(d.pop("retired_by_user_id"))


        def _parse_envelope_grant_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                envelope_grant_id_type_0 = UUID(data)



                return envelope_grant_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        envelope_grant_id = _parse_envelope_grant_id(d.pop("envelope_grant_id"))


        addresses = []
        _addresses = d.pop("addresses")
        for addresses_item_data in (_addresses):
            addresses_item = AgentAddress.from_dict(addresses_item_data)



            addresses.append(addresses_item)


        credential_counts = AgentCredentialCounts.from_dict(d.pop("credential_counts"))




        def _parse_created_by_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                created_by_user_id_type_0 = UUID(data)



                return created_by_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        created_by_user_id = _parse_created_by_user_id(d.pop("created_by_user_id"))


        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))




        updated_at = datetime.datetime.fromisoformat(d.pop("updated_at"))




        credentials = []
        _credentials = d.pop("credentials")
        for credentials_item_data in (_credentials):
            credentials_item = AgentBoundCredentialSummary.from_dict(credentials_item_data)



            credentials.append(credentials_item)


        retired_addresses = []
        _retired_addresses = d.pop("retired_addresses")
        for retired_addresses_item_data in (_retired_addresses):
            retired_addresses_item = AgentAddress.from_dict(retired_addresses_item_data)



            retired_addresses.append(retired_addresses_item)


        agent_identity_detail = cls(
            id=id,
            org_id=org_id,
            slug=slug,
            name=name,
            description=description,
            ownership_kind=ownership_kind,
            owner_user_id=owner_user_id,
            owner_label=owner_label,
            owner_group_id=owner_group_id,
            owner_group_name=owner_group_name,
            operator_kind=operator_kind,
            vendor_name=vendor_name,
            vendor_contact_email=vendor_contact_email,
            status=status,
            paused_at=paused_at,
            paused_by_user_id=paused_by_user_id,
            paused_reason=paused_reason,
            retired_at=retired_at,
            retired_by_user_id=retired_by_user_id,
            envelope_grant_id=envelope_grant_id,
            addresses=addresses,
            credential_counts=credential_counts,
            created_by_user_id=created_by_user_id,
            created_at=created_at,
            updated_at=updated_at,
            credentials=credentials,
            retired_addresses=retired_addresses,
        )

        return agent_identity_detail

