from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.mail_activity_event import MailActivityEvent
  from ..models.thread_activity import ThreadActivity





T = TypeVar("T", bound="OrgMailActivityResult")



@_attrs_define
class OrgMailActivityResult:
    """ 
        Attributes:
            items (list[MailActivityEvent | ThreadActivity]):
            next_cursor (None | str):
     """

    items: list[MailActivityEvent | ThreadActivity]
    next_cursor: None | str





    def to_dict(self) -> dict[str, Any]:
        from ..models.mail_activity_event import MailActivityEvent # noqa: PLC0415
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        items = []
        for items_item_data in self.items:
            items_item: dict[str, Any]
            if isinstance(items_item_data, MailActivityEvent):
                items_item = items_item_data.to_dict()
            else:
                items_item = items_item_data.to_dict()

            items.append(items_item)



        next_cursor: None | str
        next_cursor = self.next_cursor


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "items": items,
            "next_cursor": next_cursor,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.mail_activity_event import MailActivityEvent # noqa: PLC0415
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        d = dict(src_dict)
        items = []
        _items = d.pop("items")
        for items_item_data in (_items):
            def _parse_items_item(data: object) -> MailActivityEvent | ThreadActivity:
                try:
                    if not isinstance(data, dict):
                        raise TypeError()
                    componentsschemas_thread_timeline_item_type_0 = MailActivityEvent.from_dict(data)



                    return componentsschemas_thread_timeline_item_type_0
                except (TypeError, ValueError, AttributeError, KeyError):
                    pass
                if not isinstance(data, dict):
                    raise TypeError()
                componentsschemas_thread_timeline_item_type_1 = ThreadActivity.from_dict(data)



                return componentsschemas_thread_timeline_item_type_1

            items_item = _parse_items_item(items_item_data)

            items.append(items_item)


        def _parse_next_cursor(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        next_cursor = _parse_next_cursor(d.pop("next_cursor"))


        org_mail_activity_result = cls(
            items=items,
            next_cursor=next_cursor,
        )

        return org_mail_activity_result

