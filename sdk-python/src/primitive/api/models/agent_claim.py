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

if TYPE_CHECKING:
  from ..models.activity_status_history_entry import ActivityStatusHistoryEntry
  from ..models.agent_claim_actor_ref import AgentClaimActorRef
  from ..models.agent_claim_data import AgentClaimData





T = TypeVar("T", bound="AgentClaim")



@_attrs_define
class AgentClaim:
    """ 
        Attributes:
            id (UUID):
            org_id (UUID):
            agent_id (UUID):
            idempotency_key (str):
            action (str):
            status (ThreadActivityStatus): Outcome status of an agent-reported thread activity.
            summary (str):
            detail (None | str):
            data (AgentClaimData):
            run_id (None | str):
            trace_url (None | str):
            activity_id (None | UUID):
            sent_email_id (None | UUID):
            revision (int):
            status_history (list[ActivityStatusHistoryEntry]):
            started_at (datetime.datetime):
            completed_at (datetime.datetime | None):
            claim_expires_at (datetime.datetime | None):
            retain_until (datetime.datetime | None):
            actor (AgentClaimActorRef):
            updated_by (AgentClaimActorRef | None):
            created_at (datetime.datetime):
            updated_at (datetime.datetime):
     """

    id: UUID
    org_id: UUID
    agent_id: UUID
    idempotency_key: str
    action: str
    status: ThreadActivityStatus
    summary: str
    detail: None | str
    data: AgentClaimData
    run_id: None | str
    trace_url: None | str
    activity_id: None | UUID
    sent_email_id: None | UUID
    revision: int
    status_history: list[ActivityStatusHistoryEntry]
    started_at: datetime.datetime
    completed_at: datetime.datetime | None
    claim_expires_at: datetime.datetime | None
    retain_until: datetime.datetime | None
    actor: AgentClaimActorRef
    updated_by: AgentClaimActorRef | None
    created_at: datetime.datetime
    updated_at: datetime.datetime





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_status_history_entry import ActivityStatusHistoryEntry # noqa: PLC0415
        from ..models.agent_claim_actor_ref import AgentClaimActorRef # noqa: PLC0415
        from ..models.agent_claim_data import AgentClaimData # noqa: PLC0415
        id = str(self.id)

        org_id = str(self.org_id)

        agent_id = str(self.agent_id)

        idempotency_key = self.idempotency_key

        action = self.action

        status = self.status.value

        summary = self.summary

        detail: None | str
        detail = self.detail

        data = self.data.to_dict()

        run_id: None | str
        run_id = self.run_id

        trace_url: None | str
        trace_url = self.trace_url

        activity_id: None | str
        if isinstance(self.activity_id, UUID):
            activity_id = str(self.activity_id)
        else:
            activity_id = self.activity_id

        sent_email_id: None | str
        if isinstance(self.sent_email_id, UUID):
            sent_email_id = str(self.sent_email_id)
        else:
            sent_email_id = self.sent_email_id

        revision = self.revision

        status_history = []
        for status_history_item_data in self.status_history:
            status_history_item = status_history_item_data.to_dict()
            status_history.append(status_history_item)



        started_at = self.started_at.isoformat()

        completed_at: None | str
        if isinstance(self.completed_at, datetime.datetime):
            completed_at = self.completed_at.isoformat()
        else:
            completed_at = self.completed_at

        claim_expires_at: None | str
        if isinstance(self.claim_expires_at, datetime.datetime):
            claim_expires_at = self.claim_expires_at.isoformat()
        else:
            claim_expires_at = self.claim_expires_at

        retain_until: None | str
        if isinstance(self.retain_until, datetime.datetime):
            retain_until = self.retain_until.isoformat()
        else:
            retain_until = self.retain_until

        actor = self.actor.to_dict()

        updated_by: dict[str, Any] | None
        if isinstance(self.updated_by, AgentClaimActorRef):
            updated_by = self.updated_by.to_dict()
        else:
            updated_by = self.updated_by

        created_at = self.created_at.isoformat()

        updated_at = self.updated_at.isoformat()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "org_id": org_id,
            "agent_id": agent_id,
            "idempotency_key": idempotency_key,
            "action": action,
            "status": status,
            "summary": summary,
            "detail": detail,
            "data": data,
            "run_id": run_id,
            "trace_url": trace_url,
            "activity_id": activity_id,
            "sent_email_id": sent_email_id,
            "revision": revision,
            "status_history": status_history,
            "started_at": started_at,
            "completed_at": completed_at,
            "claim_expires_at": claim_expires_at,
            "retain_until": retain_until,
            "actor": actor,
            "updated_by": updated_by,
            "created_at": created_at,
            "updated_at": updated_at,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_status_history_entry import ActivityStatusHistoryEntry # noqa: PLC0415
        from ..models.agent_claim_actor_ref import AgentClaimActorRef # noqa: PLC0415
        from ..models.agent_claim_data import AgentClaimData # noqa: PLC0415
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        org_id = UUID(d.pop("org_id"))




        agent_id = UUID(d.pop("agent_id"))




        idempotency_key = d.pop("idempotency_key")

        action = d.pop("action")

        status = ThreadActivityStatus(d.pop("status"))




        summary = d.pop("summary")

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))


        data = AgentClaimData.from_dict(d.pop("data"))




        def _parse_run_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        run_id = _parse_run_id(d.pop("run_id"))


        def _parse_trace_url(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        trace_url = _parse_trace_url(d.pop("trace_url"))


        def _parse_activity_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                activity_id_type_0 = UUID(data)



                return activity_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        activity_id = _parse_activity_id(d.pop("activity_id"))


        def _parse_sent_email_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                sent_email_id_type_0 = UUID(data)



                return sent_email_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        sent_email_id = _parse_sent_email_id(d.pop("sent_email_id"))


        revision = d.pop("revision")

        status_history = []
        _status_history = d.pop("status_history")
        for status_history_item_data in (_status_history):
            status_history_item = ActivityStatusHistoryEntry.from_dict(status_history_item_data)



            status_history.append(status_history_item)


        started_at = datetime.datetime.fromisoformat(d.pop("started_at"))




        def _parse_completed_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                completed_at_type_0 = datetime.datetime.fromisoformat(data)



                return completed_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        completed_at = _parse_completed_at(d.pop("completed_at"))


        def _parse_claim_expires_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                claim_expires_at_type_0 = datetime.datetime.fromisoformat(data)



                return claim_expires_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        claim_expires_at = _parse_claim_expires_at(d.pop("claim_expires_at"))


        def _parse_retain_until(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                retain_until_type_0 = datetime.datetime.fromisoformat(data)



                return retain_until_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        retain_until = _parse_retain_until(d.pop("retain_until"))


        actor = AgentClaimActorRef.from_dict(d.pop("actor"))




        def _parse_updated_by(data: object) -> AgentClaimActorRef | None:
            if data is None:
                return data
            try:
                if not isinstance(data, dict):
                    raise TypeError()
                updated_by_type_1 = AgentClaimActorRef.from_dict(data)



                return updated_by_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(AgentClaimActorRef | None, data)

        updated_by = _parse_updated_by(d.pop("updated_by"))


        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))




        updated_at = datetime.datetime.fromisoformat(d.pop("updated_at"))




        agent_claim = cls(
            id=id,
            org_id=org_id,
            agent_id=agent_id,
            idempotency_key=idempotency_key,
            action=action,
            status=status,
            summary=summary,
            detail=detail,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            activity_id=activity_id,
            sent_email_id=sent_email_id,
            revision=revision,
            status_history=status_history,
            started_at=started_at,
            completed_at=completed_at,
            claim_expires_at=claim_expires_at,
            retain_until=retain_until,
            actor=actor,
            updated_by=updated_by,
            created_at=created_at,
            updated_at=updated_at,
        )

        return agent_claim

