from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset







T = TypeVar("T", bound="AgentQueuedWorkSummary")



@_attrs_define
class AgentQueuedWorkSummary:
    """ 
        Attributes:
            scheduled_sends (int):
            repeating_sends (int):
            wake_schedules (int):
            drafts (int):
     """

    scheduled_sends: int
    repeating_sends: int
    wake_schedules: int
    drafts: int





    def to_dict(self) -> dict[str, Any]:
        scheduled_sends = self.scheduled_sends

        repeating_sends = self.repeating_sends

        wake_schedules = self.wake_schedules

        drafts = self.drafts


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "scheduled_sends": scheduled_sends,
            "repeating_sends": repeating_sends,
            "wake_schedules": wake_schedules,
            "drafts": drafts,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        scheduled_sends = d.pop("scheduled_sends")

        repeating_sends = d.pop("repeating_sends")

        wake_schedules = d.pop("wake_schedules")

        drafts = d.pop("drafts")

        agent_queued_work_summary = cls(
            scheduled_sends=scheduled_sends,
            repeating_sends=repeating_sends,
            wake_schedules=wake_schedules,
            drafts=drafts,
        )

        return agent_queued_work_summary

