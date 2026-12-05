from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.thread_activity import ThreadActivity





T = TypeVar("T", bound="UpdateThreadActivityResult")



@_attrs_define
class UpdateThreadActivityResult:
    """ 
        Attributes:
            activity (ThreadActivity):
     """

    activity: ThreadActivity





    def to_dict(self) -> dict[str, Any]:
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        activity = self.activity.to_dict()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "activity": activity,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.thread_activity import ThreadActivity # noqa: PLC0415
        d = dict(src_dict)
        activity = ThreadActivity.from_dict(d.pop("activity"))




        update_thread_activity_result = cls(
            activity=activity,
        )

        return update_thread_activity_result

