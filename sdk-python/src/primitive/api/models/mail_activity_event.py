from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.mail_activity_action import MailActivityAction
from ..models.mail_activity_event_source import MailActivityEventSource
from typing import cast
from uuid import UUID
import datetime

if TYPE_CHECKING:
  from ..models.activity_actor import ActivityActor
  from ..models.mail_activity_event_metadata import MailActivityEventMetadata





T = TypeVar("T", bound="MailActivityEvent")



@_attrs_define
class MailActivityEvent:
    """ 
        Attributes:
            id (UUID):
            source (MailActivityEventSource):
            thread_id (None | UUID):
            email_id (None | UUID):
            sent_email_id (None | UUID):
            mailbox_address (None | str):
            action (MailActivityAction): System-verified mail action recorded automatically by Primitive.
            actor (ActivityActor):
            request_id (None | str):
            reason (None | str):
            run_id (None | str):
            metadata (MailActivityEventMetadata):
            occurred_at (datetime.datetime):
            internals_redacted (bool | Unset): True when operational internals (request_id, run_id, metadata, actor owner
                fields) were stripped for this viewer.
     """

    id: UUID
    source: MailActivityEventSource
    thread_id: None | UUID
    email_id: None | UUID
    sent_email_id: None | UUID
    mailbox_address: None | str
    action: MailActivityAction
    actor: ActivityActor
    request_id: None | str
    reason: None | str
    run_id: None | str
    metadata: MailActivityEventMetadata
    occurred_at: datetime.datetime
    internals_redacted: bool | Unset = UNSET





    def to_dict(self) -> dict[str, Any]:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        from ..models.mail_activity_event_metadata import MailActivityEventMetadata # noqa: PLC0415
        id = str(self.id)

        source = self.source.value

        thread_id: None | str
        if isinstance(self.thread_id, UUID):
            thread_id = str(self.thread_id)
        else:
            thread_id = self.thread_id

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

        mailbox_address: None | str
        mailbox_address = self.mailbox_address

        action = self.action.value

        actor = self.actor.to_dict()

        request_id: None | str
        request_id = self.request_id

        reason: None | str
        reason = self.reason

        run_id: None | str
        run_id = self.run_id

        metadata = self.metadata.to_dict()

        occurred_at = self.occurred_at.isoformat()

        internals_redacted = self.internals_redacted


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "source": source,
            "thread_id": thread_id,
            "email_id": email_id,
            "sent_email_id": sent_email_id,
            "mailbox_address": mailbox_address,
            "action": action,
            "actor": actor,
            "request_id": request_id,
            "reason": reason,
            "run_id": run_id,
            "metadata": metadata,
            "occurred_at": occurred_at,
        })
        if internals_redacted is not UNSET:
            field_dict["internals_redacted"] = internals_redacted

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.activity_actor import ActivityActor # noqa: PLC0415
        from ..models.mail_activity_event_metadata import MailActivityEventMetadata # noqa: PLC0415
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        source = MailActivityEventSource(d.pop("source"))




        def _parse_thread_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                thread_id_type_0 = UUID(data)



                return thread_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        thread_id = _parse_thread_id(d.pop("thread_id"))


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


        def _parse_mailbox_address(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        mailbox_address = _parse_mailbox_address(d.pop("mailbox_address"))


        action = MailActivityAction(d.pop("action"))




        actor = ActivityActor.from_dict(d.pop("actor"))




        def _parse_request_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        request_id = _parse_request_id(d.pop("request_id"))


        def _parse_reason(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        reason = _parse_reason(d.pop("reason"))


        def _parse_run_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        run_id = _parse_run_id(d.pop("run_id"))


        metadata = MailActivityEventMetadata.from_dict(d.pop("metadata"))




        occurred_at = datetime.datetime.fromisoformat(d.pop("occurred_at"))




        internals_redacted = d.pop("internals_redacted", UNSET)

        mail_activity_event = cls(
            id=id,
            source=source,
            thread_id=thread_id,
            email_id=email_id,
            sent_email_id=sent_email_id,
            mailbox_address=mailbox_address,
            action=action,
            actor=actor,
            request_id=request_id,
            reason=reason,
            run_id=run_id,
            metadata=metadata,
            occurred_at=occurred_at,
            internals_redacted=internals_redacted,
        )

        return mail_activity_event

