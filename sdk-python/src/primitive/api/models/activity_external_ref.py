from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset







T = TypeVar("T", bound="ActivityExternalRef")



@_attrs_define
class ActivityExternalRef:
    """ 
        Attributes:
            system (str): External system identifier (for example `brex`, `salesforce`, or `linear`).
            id (str | Unset): External record identifier.
            url (str | Unset): HTTP(S) link to the external record (validated as an `http://` or `https://` URL).
            label (str | Unset): Human-readable display label for the external record.
     """

    system: str
    id: str | Unset = UNSET
    url: str | Unset = UNSET
    label: str | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        system = self.system

        id = self.id

        url = self.url

        label = self.label


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "system": system,
        })
        if id is not UNSET:
            field_dict["id"] = id
        if url is not UNSET:
            field_dict["url"] = url
        if label is not UNSET:
            field_dict["label"] = label

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        system = d.pop("system")

        id = d.pop("id", UNSET)

        url = d.pop("url", UNSET)

        label = d.pop("label", UNSET)

        activity_external_ref = cls(
            system=system,
            id=id,
            url=url,
            label=label,
        )

        return activity_external_ref

