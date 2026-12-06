from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast
from uuid import UUID
import datetime






T = TypeVar("T", bound="AgentAddress")



@_attrs_define
class AgentAddress:
    """ 
        Attributes:
            id (UUID):
            agent_id (UUID):
            address (str):
            display_name (str):
            claimed_at (datetime.datetime):
            claimed_by_user_id (None | UUID):
            history_access_from (datetime.datetime):
            released_at (datetime.datetime | None):
            released_by_user_id (None | UUID):
            created_at (datetime.datetime):
            updated_at (datetime.datetime):
     """

    id: UUID
    agent_id: UUID
    address: str
    display_name: str
    claimed_at: datetime.datetime
    claimed_by_user_id: None | UUID
    history_access_from: datetime.datetime
    released_at: datetime.datetime | None
    released_by_user_id: None | UUID
    created_at: datetime.datetime
    updated_at: datetime.datetime





    def to_dict(self) -> dict[str, Any]:
        id = str(self.id)

        agent_id = str(self.agent_id)

        address = self.address

        display_name = self.display_name

        claimed_at = self.claimed_at.isoformat()

        claimed_by_user_id: None | str
        if isinstance(self.claimed_by_user_id, UUID):
            claimed_by_user_id = str(self.claimed_by_user_id)
        else:
            claimed_by_user_id = self.claimed_by_user_id

        history_access_from = self.history_access_from.isoformat()

        released_at: None | str
        if isinstance(self.released_at, datetime.datetime):
            released_at = self.released_at.isoformat()
        else:
            released_at = self.released_at

        released_by_user_id: None | str
        if isinstance(self.released_by_user_id, UUID):
            released_by_user_id = str(self.released_by_user_id)
        else:
            released_by_user_id = self.released_by_user_id

        created_at = self.created_at.isoformat()

        updated_at = self.updated_at.isoformat()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "id": id,
            "agent_id": agent_id,
            "address": address,
            "display_name": display_name,
            "claimed_at": claimed_at,
            "claimed_by_user_id": claimed_by_user_id,
            "history_access_from": history_access_from,
            "released_at": released_at,
            "released_by_user_id": released_by_user_id,
            "created_at": created_at,
            "updated_at": updated_at,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        d = dict(src_dict)
        id = UUID(d.pop("id"))




        agent_id = UUID(d.pop("agent_id"))




        address = d.pop("address")

        display_name = d.pop("display_name")

        claimed_at = datetime.datetime.fromisoformat(d.pop("claimed_at"))




        def _parse_claimed_by_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                claimed_by_user_id_type_0 = UUID(data)



                return claimed_by_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        claimed_by_user_id = _parse_claimed_by_user_id(d.pop("claimed_by_user_id"))


        history_access_from = datetime.datetime.fromisoformat(d.pop("history_access_from"))




        def _parse_released_at(data: object) -> datetime.datetime | None:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                released_at_type_0 = datetime.datetime.fromisoformat(data)



                return released_at_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(datetime.datetime | None, data)

        released_at = _parse_released_at(d.pop("released_at"))


        def _parse_released_by_user_id(data: object) -> None | UUID:
            if data is None:
                return data
            try:
                if not isinstance(data, str):
                    raise TypeError()
                released_by_user_id_type_0 = UUID(data)



                return released_by_user_id_type_0
            except (TypeError, ValueError, AttributeError, KeyError):
                pass
            return cast(None | UUID, data)

        released_by_user_id = _parse_released_by_user_id(d.pop("released_by_user_id"))


        created_at = datetime.datetime.fromisoformat(d.pop("created_at"))




        updated_at = datetime.datetime.fromisoformat(d.pop("updated_at"))




        agent_address = cls(
            id=id,
            agent_id=agent_id,
            address=address,
            display_name=display_name,
            claimed_at=claimed_at,
            claimed_by_user_id=claimed_by_user_id,
            history_access_from=history_access_from,
            released_at=released_at,
            released_by_user_id=released_by_user_id,
            created_at=created_at,
            updated_at=updated_at,
        )

        return agent_address

