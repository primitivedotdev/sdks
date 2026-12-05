from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.thread_activity import ThreadActivity





T = TypeVar("T", bound="CreateThreadActivityResult")



@_attrs_define
class CreateThreadActivityResult:
    """ 
        Attributes:
            activity (ThreadActivity):
            updated (bool):
     """

    activity: ThreadActivity
    updated: bool





    def to_dict(self) -> dict[str, Any]:
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        activity = self.activity.to_dict()

        updated = self.updated


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "activity": activity,
            "updated": updated,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        d = dict(src_dict)
        activity = ThreadActivity.from_dict(d.pop("activity"))




        updated = d.pop("updated")

        create_thread_activity_result = cls(
            activity=activity,
            updated=updated,
        )

        return create_thread_activity_result

