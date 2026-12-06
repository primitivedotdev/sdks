from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.thread_activity_kind import ThreadActivityKind
from ..models.thread_activity_source import ThreadActivitySource
from ..models.thread_activity_status import ThreadActivityStatus
from ..models.thread_activity_visibility import ThreadActivityVisibility
from typing import cast
from uuid import UUID
import datetime

if TYPE_CHECKING:
  from ..models.activity_actor import ActivityActor
  from ..models.activity_external_ref import ActivityExternalRef
  from ..models.activity_status_history_entry import ActivityStatusHistoryEntry
  from ..models.thread_activity_data import ThreadActivityData
  from ..models.thread_activity_updated_by import ThreadActivityUpdatedBy





T = TypeVar("T", bound="ThreadActivity")



@_attrs_define
class ThreadActivity:
    """ 
        Attributes:
            id (UUID):
            source (ThreadActivitySource):
            thread_id (UUID):
            email_id (None | UUID):
            sent_email_id (None | UUID):
            actor (ActivityActor):
            kind (ThreadActivityKind): Category of an agent-reported thread activity.
            action (str):
            status (ThreadActivityStatus): Outcome status of an agent-reported thread activity.
            summary (str):
            detail (None | str):
            external_ref (ActivityExternalRef | None):
            data (ThreadActivityData):
            run_id (None | str):
            trace_url (None | str):
            idempotency_key (None | str):
            visibility (ThreadActivityVisibility): Visibility of a thread activity (`thread` is shared with scoped readers;
                `actor_only` is private to the creating actor unless an auditor passes `include_private=true`).
            revision (int):
            status_history (list[ActivityStatusHistoryEntry]):
            started_at (datetime.datetime):
            completed_at (datetime.datetime | None):
            updated_by (None | ThreadActivityUpdatedBy):
            created_at (datetime.datetime):
            updated_at (datetime.datetime):
            occurred_at (datetime.datetime):
            claim_expires_at (datetime.datetime | None | Unset): Optional expiry timestamp for an active started claim
                lease.
            internals_redacted (bool | Unset): True when operational internals (detail, data, trace_url, run_id,
                status_history, actor owner fields) were stripped for this viewer.
     """

    id: UUID
    source: ThreadActivitySource
    thread_id: UUID
    email_id: None | UUID
    sent_email_id: None | UUID
    actor: ActivityActor
    kind: ThreadActivityKind
    action: str
    status: ThreadActivityStatus
    summary: str
    detail: None | str
    external_ref: ActivityExternalRef | None
    data: ThreadActivityData
    run_id: None | str
    trace_url: None | str
    idempotency_key: None | str
    visibility: ThreadActivityVisibility
    revision: int
    status_history: list[ActivityStatusHistoryEntry]
    started_at: datetime.datetime
    completed_at: datetime.datetime | None
    updated_by: None | ThreadActivityUpdatedBy
    created_at: datetime.datetime
    updated_at: datetime.datetime
    occurred_at: datetime.datetime
    claim_expires_at: datetime.datetime | None | Unset = UNSET
    internals_redacted: bool | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.activity_status_history_entry import ActivityStatusHistoryEntry # noqa: PLC0415
        from ..models.thread_activity_data import ThreadActivityData # noqa: PLC0415
        from ..models.thread_activity_updated_by import ThreadActivityUpdatedBy # noqa: PLC0415
        id = str(self.id)

        source = self.source.value

        thread_id = str(self.thread_id)

        email_id: None | str
        if isinstance(self.email_id, UUID):
            email_id = str(self.email_id)
        else:
            email_id = self.email_id

        sent_email_id: None | str
        if isinstance(self.sent_email_id, UUID):
            sent_email_id = str(self.sent_email_id)
        else:
            sent_email_id = self.sent_email_id

        actor = self.actor.to_dict()

        kind = self.kind.value

        action = self.action

        status = self.status.value

        summary = self.summary

        detail: None | str
        detail = self.detail

        external_ref: dict[str, Any] | None
        if isinstance(self.external_ref, ActivityExternalRef):
            external_ref = self.external_ref.to_dict()
        else:
            external_ref = self.external_ref

        data = self.data.to_dict()

        run_id: None | str
        run_id = self.run_id

        trace_url: None | str
        trace_url = self.trace_url

        idempotency_key: None | str
        idempotency_key = self.idempotency_key

        visibility = self.visibility.value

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

        updated_by: dict[str, Any] | None
        if isinstance(self.updated_by, ThreadActivityUpdatedBy):
            updated_by = self.updated_by.to_dict()
        else:
            updated_by = self.updated_by

        created_at = self.created_at.isoformat()

        updated_at = self.updated_at.isoformat()

        occurred_at = self.occurred_at.isoformat()

        claim_expires_at: None | str | Unset
        if isinstance(self.claim_expires_at, Unset):
            claim_expires_at = UNSET
        elif isinstance(self.claim_expires_at, datetime.datetime):
            claim_expires_at = self.claim_expires_at.isoformat()
        else:
            claim_expires_at = self.claim_expires_at

        internals_redacted = self.internals_redacted


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "source": source,
            "thread_id": thread_id,
            "email_id": email_id,
            "sent_email_id": sent_email_id,
            "actor": actor,
            "kind": kind,
            "action": action,
            "status": status,
            "summary": summary,
            "detail": detail,
            "external_ref": external_ref,
            "data": data,
            "run_id": run_id,
            "trace_url": trace_url,
            "idempotency_key": idempotency_key,
            "visibility": visibility,
            "revision": revision,
            "status_history": status_history,
            "started_at": started_at,
            "completed_at": completed_at,
            "updated_by": updated_by,
            "created_at": created_at,
            "updated_at": updated_at,
            "occurred_at": occurred_at,
        })
        if claim_expires_at is not UNSET:
            field_dict["claim_expires_at"] = claim_expires_at
        if internals_redacted is not UNSET:
            field_dict["internals_redacted"] = internals_redacted

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        from ..models.activity_external_ref import ActivityExternalRef # noqa: PLC0415
        from ..models.activity_status_history_entry import ActivityStatusHistoryEntry # noqa: PLC0415
        from ..models.thread_activity_data import ThreadActivityData # noqa: PLC0415
        from ..models.thread_activity_updated_by import ThreadActivityUpdatedBy # noqa: PLC0415
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        source = ThreadActivitySource(d.pop("source"))




        thread_id = UUID(d.pop("thread_id"))




        def _parse_email_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                email_id_type_0 = UUID(data)



                return email_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        email_id = _parse_email_id(d.pop("email_id"))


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


        actor = ActivityActor.from_dict(d.pop("actor"))




        kind = ThreadActivityKind(d.pop("kind"))




        action = d.pop("action")

        status = ThreadActivityStatus(d.pop("status"))




        summary = d.pop("summary")

        def _parse_detail(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        detail = _parse_detail(d.pop("detail"))


        def _parse_external_ref(data: object) -> ActivityExternalRef | None:
            if data is None:
                return data
            try:
                if not isinstance(data, dict):
                    raise TypeError()
                external_ref_type_1 = ActivityExternalRef.from_dict(data)



                return external_ref_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(ActivityExternalRef | None, data)

        external_ref = _parse_external_ref(d.pop("external_ref"))


        data = ThreadActivityData.from_dict(d.pop("data"))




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


        def _parse_idempotency_key(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        idempotency_key = _parse_idempotency_key(d.pop("idempotency_key"))


        visibility = ThreadActivityVisibility(d.pop("visibility"))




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


        def _parse_updated_by(data: object) -> None | ThreadActivityUpdatedBy:
            if data is None:
                return data
            try:
                if not isinstance(data, dict):
                    raise TypeError()
                updated_by_type_1 = ThreadActivityUpdatedBy.from_dict(data)



                return updated_by_type_1
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | ThreadActivityUpdatedBy, data)

        updated_by = _parse_updated_by(d.pop("updated_by"))


        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))




        updated_at = datetime.datetime.fromisoformat(d.pop("updated_at"))




        occurred_at = datetime.datetime.fromisoformat(d.pop("occurred_at"))




        def _parse_claim_expires_at(data: object) -> datetime.datetime | None | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                claim_expires_at_type_0 = datetime.datetime.fromisoformat(data)



                return claim_expires_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None | Unset, data)

        claim_expires_at = _parse_claim_expires_at(d.pop("claim_expires_at", UNSET))


        internals_redacted = d.pop("internals_redacted", UNSET)

        thread_activity = cls(
            id=id,
            source=source,
            thread_id=thread_id,
            email_id=email_id,
            sent_email_id=sent_email_id,
            actor=actor,
            kind=kind,
            action=action,
            status=status,
            summary=summary,
            detail=detail,
            external_ref=external_ref,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            idempotency_key=idempotency_key,
            visibility=visibility,
            revision=revision,
            status_history=status_history,
            started_at=started_at,
            completed_at=completed_at,
            updated_by=updated_by,
            created_at=created_at,
            updated_at=updated_at,
            occurred_at=occurred_at,
            claim_expires_at=claim_expires_at,
            internals_redacted=internals_redacted,
        )

        return thread_activity

