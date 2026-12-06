from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast
from uuid import UUID






T = TypeVar("T", bound="UpdateAgentInput")



@_attrs_define
class UpdateAgentInput:
    """ 
        Attributes:
            name (str | Unset):
            description (None | str | Unset):
            owner_user_id (UUID | Unset):
            owner_group_id (None | Unset | UUID):
            vendor_name (None | str | Unset):
            vendor_contact_email (None | str | Unset):
            envelope_grant_id (None | Unset | UUID):
     """

    name: str | Unset = UNSET
    description: None | str | Unset = UNSET
    owner_user_id: UUID | Unset = UNSET
    owner_group_id: None | Unset | UUID = UNSET
    vendor_name: None | str | Unset = UNSET
    vendor_contact_email: None | str | Unset = UNSET
    envelope_grant_id: None | Unset | UUID = UNSET





    def to_dict(self) -> dict[str, Any]:
        name = self.name

        description: None | str | Unset
        if isinstance(self.description, Unset):
            description = UNSET
        else:
            description = self.description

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
        })
        if name is not UNSET:
            field_dict["name"] = name
        if description is not UNSET:
            field_dict["description"] = description
        if owner_user_id is not UNSET:
            field_dict["owner_user_id"] = owner_user_id
        if owner_group_id is not UNSET:
            field_dict["owner_group_id"] = owner_group_id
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
        name = d.pop("name", UNSET)

        def _parse_description(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        description = _parse_description(d.pop("description", UNSET))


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


        update_agent_input = cls(
            name=name,
            description=description,
            owner_user_id=owner_user_id,
            owner_group_id=owner_group_id,
            vendor_name=vendor_name,
            vendor_contact_email=vendor_contact_email,
            envelope_grant_id=envelope_grant_id,
        )

        return update_agent_input

