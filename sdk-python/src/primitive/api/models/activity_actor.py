from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from ..models.activity_actor_ownership import ActivityActorOwnership
from typing import cast
from uuid import UUID






T = TypeVar("T", bound="ActivityActor")



@_attrs_define
class ActivityActor:
    """ 
        Attributes:
            kind (str):
            id (None | UUID):
            label (None | str):
            ownership (ActivityActorOwnership): Ownership classification for an actor that read, acted on, or annotated
                mail.
            owner_user_id (None | UUID):
            owner_label (None | str):
            agent_connection_id (None | UUID):
            oauth_client_id (None | str):
            agent_id (None | Unset | UUID): Durable Agent identity UUID when this actor is bound to an agent identity.
     """

    kind: str
    id: None | UUID
    label: None | str
    ownership: ActivityActorOwnership
    owner_user_id: None | UUID
    owner_label: None | str
    agent_connection_id: None | UUID
    oauth_client_id: None | str
    agent_id: None | Unset | UUID = UNSET





    def to_dict(self) -> dict[str, Any]:
        kind = self.kind

        id: None | str
        if isinstance(self.id, UUID):
            id = str(self.id)
        else:
            id = self.id

        label: None | str
        label = self.label

        ownership = self.ownership.value

        owner_user_id: None | str
        if isinstance(self.owner_user_id, UUID):
            owner_user_id = str(self.owner_user_id)
        else:
            owner_user_id = self.owner_user_id

        owner_label: None | str
        owner_label = self.owner_label

        agent_connection_id: None | str
        if isinstance(self.agent_connection_id, UUID):
            agent_connection_id = str(self.agent_connection_id)
        else:
            agent_connection_id = self.agent_connection_id

        oauth_client_id: None | str
        oauth_client_id = self.oauth_client_id

        agent_id: None | str | Unset
        if isinstance(self.agent_id, Unset):
            agent_id = UNSET
        elif isinstance(self.agent_id, UUID):
            agent_id = str(self.agent_id)
        else:
            agent_id = self.agent_id


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "kind": kind,
            "id": id,
            "label": label,
            "ownership": ownership,
            "owner_user_id": owner_user_id,
            "owner_label": owner_label,
            "agent_connection_id": agent_connection_id,
            "oauth_client_id": oauth_client_id,
        })
        if agent_id is not UNSET:
            field_dict["agent_id"] = agent_id

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        kind = d.pop("kind")

        def _parse_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                id_type_0 = UUID(data)



                return id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        id = _parse_id(d.pop("id"))


        def _parse_label(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        label = _parse_label(d.pop("label"))


        ownership = ActivityActorOwnership(d.pop("ownership"))




        def _parse_owner_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                owner_user_id_type_0 = UUID(data)



                return owner_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        owner_user_id = _parse_owner_user_id(d.pop("owner_user_id"))


        def _parse_owner_label(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        owner_label = _parse_owner_label(d.pop("owner_label"))


        def _parse_agent_connection_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                agent_connection_id_type_0 = UUID(data)



                return agent_connection_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        agent_connection_id = _parse_agent_connection_id(d.pop("agent_connection_id"))


        def _parse_oauth_client_id(data: object) -> None | str:
            if data is None:
                return data
            return cast(None | str, data)

        oauth_client_id = _parse_oauth_client_id(d.pop("oauth_client_id"))


        def _parse_agent_id(data: object) -> None | Unset | UUID:
            if data is None:
                return data
            if isinstance(data, Unset):
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                agent_id_type_0 = UUID(data)



                return agent_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | Unset | UUID, data)

        agent_id = _parse_agent_id(d.pop("agent_id", UNSET))


        activity_actor = cls(
            kind=kind,
            id=id,
            label=label,
            ownership=ownership,
            owner_user_id=owner_user_id,
            owner_label=owner_label,
            agent_connection_id=agent_connection_id,
            oauth_client_id=oauth_client_id,
            agent_id=agent_id,
        )

        return activity_actor

