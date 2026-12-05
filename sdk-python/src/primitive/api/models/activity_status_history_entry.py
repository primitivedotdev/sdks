from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.thread_activity_status import ThreadActivityStatus
from typing import cast
from uuid import UUID
import datetime






T = TypeVar("T", bound="ActivityStatusHistoryEntry")



@_attrs_define
class ActivityStatusHistoryEntry:
    """ 
        Attributes:
            status (ThreadActivityStatus): Outcome status of an agent-reported thread activity.
            summary (str):
            changed_at (datetime.datetime):
            actor_kind (str):
            actor_id (None | UUID):
            actor_label (None | str):
     """

    status: ThreadActivityStatus
    summary: str
    changed_at: datetime.datetime
    actor_kind: str
    actor_id: None | UUID
    actor_label: None | str





    def to_dict(self) -> dict[str, Any]:
        status = self.status.value

        summary = self.summary

        changed_at = self.changed_at.isoformat()

        actor_kind = self.actor_kind

        actor_id: None | str
        if isinstance(self.actor_id, UUID):
            actor_id = str(self.actor_id)
        else:
            actor_id = self.actor_id

        actor_label: None | str
        actor_label = self.actor_label


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "status": status,
            "summary": summary,
            "changed_at": changed_at,
            "actor_kind": actor_kind,
            "actor_id": actor_id,
            "actor_label": actor_label,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        status = ThreadActivityStatus(d.pop("status"))




        summary = d.pop("summary")

        changed_at = datetime.datetime.fromisoformat(d.pop("changed_at"))




        actor_kind = d.pop("actor_kind")

        def _parse_actor_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                actor_id_type_0 = UUID(data)



                return actor_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        actor_id = _parse_actor_id(d.pop("actor_id"))


        def _parse_actor_label(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        actor_label = _parse_actor_label(d.pop("actor_label"))


        activity_status_history_entry = cls(
            status=status,
            summary=summary,
            changed_at=changed_at,
            actor_kind=actor_kind,
            actor_id=actor_id,
            actor_label=actor_label,
        )

        return activity_status_history_entry

