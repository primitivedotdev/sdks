from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast
import datetime

if TYPE_CHECKING:
  from ..models.activity_actor import ActivityActor





T = TypeVar("T", bound="MailActivityActorSummary")



@_attrs_define
class MailActivityActorSummary:
    """ 
        Attributes:
            actor (ActivityActor):
            threads_touched (int):
            verified_events (int):
            work_total (int):
            work_succeeded (int):
            work_failed (int):
            work_needs_review (int):
            work_started (int):
            work_skipped (int):
            recent_actions (list[str]):
            first_active_at (datetime.datetime):
            last_active_at (datetime.datetime):
     """

    actor: ActivityActor
    threads_touched: int
    verified_events: int
    work_total: int
    work_succeeded: int
    work_failed: int
    work_needs_review: int
    work_started: int
    work_skipped: int
    recent_actions: list[str]
    first_active_at: datetime.datetime
    last_active_at: datetime.datetime





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        actor = self.actor.to_dict()

        threads_touched = self.threads_touched

        verified_events = self.verified_events

        work_total = self.work_total

        work_succeeded = self.work_succeeded

        work_failed = self.work_failed

        work_needs_review = self.work_needs_review

        work_started = self.work_started

        work_skipped = self.work_skipped

        recent_actions = self.recent_actions



        first_active_at = self.first_active_at.isoformat()

        last_active_at = self.last_active_at.isoformat()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "actor": actor,
            "threads_touched": threads_touched,
            "verified_events": verified_events,
            "work_total": work_total,
            "work_succeeded": work_succeeded,
            "work_failed": work_failed,
            "work_needs_review": work_needs_review,
            "work_started": work_started,
            "work_skipped": work_skipped,
            "recent_actions": recent_actions,
            "first_active_at": first_active_at,
            "last_active_at": last_active_at,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        d = dict(src_dict)
        actor = ActivityActor.from_dict(d.pop("actor"))




        threads_touched = d.pop("threads_touched")

        verified_events = d.pop("verified_events")

        work_total = d.pop("work_total")

        work_succeeded = d.pop("work_succeeded")

        work_failed = d.pop("work_failed")

        work_needs_review = d.pop("work_needs_review")

        work_started = d.pop("work_started")

        work_skipped = d.pop("work_skipped")

        recent_actions = cast(list[str], d.pop("recent_actions"))


        first_active_at = datetime.datetime.fromisoformat(d.pop("first_active_at"))




        last_active_at = datetime.datetime.fromisoformat(d.pop("last_active_at"))




        mail_activity_actor_summary = cls(
            actor=actor,
            threads_touched=threads_touched,
            verified_events=verified_events,
            work_total=work_total,
            work_succeeded=work_succeeded,
            work_failed=work_failed,
            work_needs_review=work_needs_review,
            work_started=work_started,
            work_skipped=work_skipped,
            recent_actions=recent_actions,
            first_active_at=first_active_at,
            last_active_at=last_active_at,
        )

        return mail_activity_actor_summary

