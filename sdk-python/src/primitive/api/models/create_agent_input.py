from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.agent_identity_operator_kind import AgentIdentityOperatorKind
from ..models.agent_identity_ownership_kind import AgentIdentityOwnershipKind
from typing import cast
from uuid import UUID






T = TypeVar("T", bound="CreateAgentInput")



@_attrs_define
class CreateAgentInput:
    """ 
        Attributes:
            name (str):
            slug (str | Unset):
            description (None | str | Unset):
            ownership_kind (AgentIdentityOwnershipKind | Unset):
            owner_user_id (UUID | Unset): Accountable human member user UUID.
            owner_group_id (None | Unset | UUID): Optional owning org group UUID.
            operator_kind (AgentIdentityOperatorKind | Unset):
            vendor_name (None | str | Unset):
            vendor_contact_email (None | str | Unset):
            envelope_grant_id (None | Unset | UUID):
     """

    name: str
    slug: str | Unset = UNSET
    description: None | str | Unset = UNSET
    ownership_kind: AgentIdentityOwnershipKind | Unset = UNSET
    owner_user_id: UUID | Unset = UNSET
    owner_group_id: None | Unset | UUID = UNSET
    operator_kind: AgentIdentityOperatorKind | Unset = UNSET
    vendor_name: None | str | Unset = UNSET
    vendor_contact_email: None | str | Unset = UNSET
    envelope_grant_id: None | Unset | UUID = UNSET





    def to_dict(self) -> dict[str, Any]:
        name = self.name

        slug = self.slug

        description: None | str | Unset
        if isinstance(self.description, Unset):
            description = UNSET
        else:
            description = self.description

        ownership_kind: str | Unset = UNSET
        if not isinstance(self.ownership_kind, Unset):
            ownership_kind = self.ownership_kind.value


        owner_user_id: str | Unset = UNSET
        if not isinstance(self.owner_user_id, Unset):
            owner_user_id = str(self.owner_user_id)

        owner_group_id: None | str | Unset
        if isinstance(self.owner_group_id, Unset):
            owner_group_id = UNSET
        elif isinstance(self.owner_group_id, UUID):
            owner_group_id = str(self.owner_group_id)
        else:
            owner_group_id = self.owner_group_id

        operator_kind: str | Unset = UNSET
        if not isinstance(self.operator_kind, Unset):
            operator_kind = self.operator_kind.value


        vendor_name: None | str | Unset
        if isinstance(self.vendor_name, Unset):
            vendor_name = UNSET
        else:
            vendor_name = self.vendor_name

        vendor_contact_email: None | str | Unset
        if isinstance(self.vendor_contact_email, Unset):
            vendor_contact_email = UNSET
        else:
            vendor_contact_email = self.vendor_contact_email

        envelope_grant_id: None | str | Unset
        if isinstance(self.envelope_grant_id, Unset):
            envelope_grant_id = UNSET
        elif isinstance(self.envelope_grant_id, UUID):
            envelope_grant_id = str(self.envelope_grant_id)
        else:
            envelope_grant_id = self.envelope_grant_id


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "name": name,
        })
        if slug is not UNSET:
            field_dict["slug"] = slug
        if description is not UNSET:
            field_dict["description"] = description
        if ownership_kind is not UNSET:
            field_dict["ownership_kind"] = ownership_kind
        if owner_user_id is not UNSET:
            field_dict["owner_user_id"] = owner_user_id
        if owner_group_id is not UNSET:
            field_dict["owner_group_id"] = owner_group_id
        if operator_kind is not UNSET:
            field_dict["operator_kind"] = operator_kind
        if vendor_name is not UNSET:
            field_dict["vendor_name"] = vendor_name
        if vendor_contact_email is not UNSET:
            field_dict["vendor_contact_email"] = vendor_contact_email
        if envelope_grant_id is not UNSET:
            field_dict["envelope_grant_id"] = envelope_grant_id

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        name = d.pop("name")

        slug = d.pop("slug", UNSET)

        def _parse_description(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        description = _parse_description(d.pop("description", UNSET))


        _ownership_kind = d.pop("ownership_kind", UNSET)
        ownership_kind: AgentIdentityOwnershipKind | Unset
        if isinstance(_ownership_kind,  Unset):
            ownership_kind = UNSET
        else:
            ownership_kind = AgentIdentityOwnershipKind(_ownership_kind)




        _owner_user_id = d.pop("owner_user_id", UNSET)
        owner_user_id: UUID | Unset
        if isinstance(_owner_user_id,  Unset):
            owner_user_id = UNSET
        else:
            owner_user_id = UUID(_owner_user_id)




        def _parse_owner_group_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                owner_group_id_type_0 = UUID(data)



                return owner_group_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        owner_group_id = _parse_owner_group_id(d.pop("owner_group_id", UNSET))


        _operator_kind = d.pop("operator_kind", UNSET)
        operator_kind: AgentIdentityOperatorKind | Unset
        if isinstance(_operator_kind,  Unset):
            operator_kind = UNSET
        else:
            operator_kind = AgentIdentityOperatorKind(_operator_kind)




        def _parse_vendor_name(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        vendor_name = _parse_vendor_name(d.pop("vendor_name", UNSET))


        def _parse_vendor_contact_email(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        vendor_contact_email = _parse_vendor_contact_email(d.pop("vendor_contact_email", UNSET))


        def _parse_envelope_grant_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                envelope_grant_id_type_0 = UUID(data)



                return envelope_grant_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        envelope_grant_id = _parse_envelope_grant_id(d.pop("envelope_grant_id", UNSET))


        create_agent_input = cls(
            name=name,
            slug=slug,
            description=description,
            ownership_kind=ownership_kind,
            owner_user_id=owner_user_id,
            owner_group_id=owner_group_id,
            operator_kind=operator_kind,
            vendor_name=vendor_name,
            vendor_contact_email=vendor_contact_email,
            envelope_grant_id=envelope_grant_id,
        )

        return create_agent_input

