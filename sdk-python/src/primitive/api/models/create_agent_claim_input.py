from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.create_agent_claim_input_reclaim_statuses_item import CreateAgentClaimInputReclaimStatusesItem
from ..models.thread_activity_status import ThreadActivityStatus
from typing import cast
from uuid import UUID

if TYPE_CHECKING:
  from ..models.create_agent_claim_input_data import CreateAgentClaimInputData





T = TypeVar("T", bound="CreateAgentClaimInput")



@_attrs_define
class CreateAgentClaimInput:
    """ 
        Attributes:
            idempotency_key (str): Agent-scoped dedupe key (for example alert:monitor:7:2026-12-06T00 or digest:2026-12-06).
            action (str): Lowercase dot/colon/dash action verb (for example datadog.alert or digest.send).
            summary (str): Human-readable one-line summary of the claimed work.
            status (ThreadActivityStatus | Unset): Outcome status of an agent-reported thread activity.
            detail (None | str | Unset):
            data (CreateAgentClaimInputData | Unset):
            run_id (None | str | Unset):
            trace_url (None | str | Unset):
            activity_id (None | Unset | UUID): Optional thread_activities UUID produced by this claim for audit tracing.
            sent_email_id (None | Unset | UUID): Optional sent_emails UUID produced by this claim for audit tracing.
            if_absent (bool | Unset): Atomically create only if no active or retained claim holds this idempotency_key (409
                error.details.claim on conflict).
            claim_ttl_seconds (int | Unset): Lease duration in seconds for status=started; expired leases can be atomically
                reclaimed by another worker.
            reclaim_statuses (list[CreateAgentClaimInputReclaimStatusesItem] | Unset): With if_absent=true, allow atomically
                reclaiming existing claims in failed or needs_review status.
            retain_seconds (int | Unset): Retention window in seconds (60 to 31536000). Counts from the request that sets
                it: passing retain_seconds on POST sets retain_until from creation (and PATCH preserves that deadline if
                omitted); passing retain_seconds on PATCH resets retain_until from that update/completion. If omitted on both
                POST and PATCH, completing a claim (succeeded, failed, skipped) defaults retain_until to 30 days from
                completion. Finished claims past retain_until expire and keys become cleanly reusable.
     """

    idempotency_key: str
    action: str
    summary: str
    status: ThreadActivityStatus | Unset = UNSET
    detail: None | str | Unset = UNSET
    data: CreateAgentClaimInputData | Unset = UNSET
    run_id: None | str | Unset = UNSET
    trace_url: None | str | Unset = UNSET
    activity_id: None | Unset | UUID = UNSET
    sent_email_id: None | Unset | UUID = UNSET
    if_absent: bool | Unset = UNSET
    claim_ttl_seconds: int | Unset = UNSET
    reclaim_statuses: list[CreateAgentClaimInputReclaimStatusesItem] | Unset = UNSET
    retain_seconds: int | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.create_agent_claim_input_data import CreateAgentClaimInputData # noqa: PLC0415
        idempotency_key = self.idempotency_key

        action = self.action

        summary = self.summary

        status: str | Unset = UNSET
        if not isinstance(self.status, Unset):
            status = self.status.value


        detail: None | str | Unset
        if isinstance(self.detail, Unset):
            detail = UNSET
        else:
            detail = self.detail

        data: dict[str, Any] | Unset = UNSET
        if not isinstance(self.data, Unset):
            data = self.data.to_dict()

        run_id: None | str | Unset
        if isinstance(self.run_id, Unset):
            run_id = UNSET
        else:
            run_id = self.run_id

        trace_url: None | str | Unset
        if isinstance(self.trace_url, Unset):
            trace_url = UNSET
        else:
            trace_url = self.trace_url

        activity_id: None | str | Unset
        if isinstance(self.activity_id, Unset):
            activity_id = UNSET
        elif isinstance(self.activity_id, UUID):
            activity_id = str(self.activity_id)
        else:
            activity_id = self.activity_id

        sent_email_id: None | str | Unset
        if isinstance(self.sent_email_id, Unset):
            sent_email_id = UNSET
        elif isinstance(self.sent_email_id, UUID):
            sent_email_id = str(self.sent_email_id)
        else:
            sent_email_id = self.sent_email_id

        if_absent = self.if_absent

        claim_ttl_seconds = self.claim_ttl_seconds

        reclaim_statuses: list[str] | Unset = UNSET
        if not isinstance(self.reclaim_statuses, Unset):
            reclaim_statuses = []
            for reclaim_statuses_item_data in self.reclaim_statuses:
                reclaim_statuses_item = reclaim_statuses_item_data.value
                reclaim_statuses.append(reclaim_statuses_item)



        retain_seconds = self.retain_seconds


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "idempotency_key": idempotency_key,
            "action": action,
            "summary": summary,
        })
        if status is not UNSET:
            field_dict["status"] = status
        if detail is not UNSET:
            field_dict["detail"] = detail
        if data is not UNSET:
            field_dict["data"] = data
        if run_id is not UNSET:
            field_dict["run_id"] = run_id
        if trace_url is not UNSET:
            field_dict["trace_url"] = trace_url
        if activity_id is not UNSET:
            field_dict["activity_id"] = activity_id
        if sent_email_id is not UNSET:
            field_dict["sent_email_id"] = sent_email_id
        if if_absent is not UNSET:
            field_dict["if_absent"] = if_absent
        if claim_ttl_seconds is not UNSET:
            field_dict["claim_ttl_seconds"] = claim_ttl_seconds
        if reclaim_statuses is not UNSET:
            field_dict["reclaim_statuses"] = reclaim_statuses
        if retain_seconds is not UNSET:
            field_dict["retain_seconds"] = retain_seconds

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.create_agent_claim_input_data import CreateAgentClaimInputData # noqa: PLC0415
        d = dict(src_dict)
        idempotency_key = d.pop("idempotency_key")

        action = d.pop("action")

        summary = d.pop("summary")

        _status = d.pop("status", UNSET)
        status: ThreadActivityStatus | Unset
        if isinstance(_status,  Unset):
            status = UNSET
        else:
            status = ThreadActivityStatus(_status)




        def _parse_detail(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        detail = _parse_detail(d.pop("detail", UNSET))


        _data = d.pop("data", UNSET)
        data: CreateAgentClaimInputData | Unset
        if isinstance(_data,  Unset):
            data = UNSET
        else:
            data = CreateAgentClaimInputData.from_dict(_data)




        def _parse_run_id(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        run_id = _parse_run_id(d.pop("run_id", UNSET))


        def _parse_trace_url(data: object) -> None | str | Unset:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            return cast(None | str | Unset, data)

        trace_url = _parse_trace_url(d.pop("trace_url", UNSET))


        def _parse_activity_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                activity_id_type_0 = UUID(data)



                return activity_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        activity_id = _parse_activity_id(d.pop("activity_id", UNSET))


        def _parse_sent_email_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                sent_email_id_type_0 = UUID(data)



                return sent_email_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        sent_email_id = _parse_sent_email_id(d.pop("sent_email_id", UNSET))


        if_absent = d.pop("if_absent", UNSET)

        claim_ttl_seconds = d.pop("claim_ttl_seconds", UNSET)

        _reclaim_statuses = d.pop("reclaim_statuses", UNSET)
        reclaim_statuses: list[CreateAgentClaimInputReclaimStatusesItem] | Unset = UNSET
        if _reclaim_statuses is not UNSET:
            reclaim_statuses = []
            for reclaim_statuses_item_data in _reclaim_statuses:
                reclaim_statuses_item = CreateAgentClaimInputReclaimStatusesItem(reclaim_statuses_item_data)



                reclaim_statuses.append(reclaim_statuses_item)


        retain_seconds = d.pop("retain_seconds", UNSET)

        create_agent_claim_input = cls(
            idempotency_key=idempotency_key,
            action=action,
            summary=summary,
            status=status,
            detail=detail,
            data=data,
            run_id=run_id,
            trace_url=trace_url,
            activity_id=activity_id,
            sent_email_id=sent_email_id,
            if_absent=if_absent,
            claim_ttl_seconds=claim_ttl_seconds,
            reclaim_statuses=reclaim_statuses,
            retain_seconds=retain_seconds,
        )

        return create_agent_claim_input

