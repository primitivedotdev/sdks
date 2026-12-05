from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.mail_activity_actor_summary import MailActivityActorSummary





T = TypeVar("T", bound="MailActivityActorsResult")



@_attrs_define
class MailActivityActorsResult:
    """ 
        Attributes:
            actors (list[MailActivityActorSummary]):
     """

    actors: list[MailActivityActorSummary]





    def to_dict(self) -> dict[str, Any]:
        from ..models.mail_activity_actor_summary import MailActivityActorSummary # noqa: PLC0415
        actors = []
        for actors_item_data in self.actors:
            actors_item = actors_item_data.to_dict()
            actors.append(actors_item)




        field_dict: dict[str, Any] = {}

        field_dict.update({
            "actors": actors,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.mail_activity_actor_summary import MailActivityActorSummary # noqa: PLC0415
        d = dict(src_dict)
        actors = []
        _actors = d.pop("actors")
        for actors_item_data in (_actors):
            actors_item = MailActivityActorSummary.from_dict(actors_item_data)



            actors.append(actors_item)


        mail_activity_actors_result = cls(
            actors=actors,
        )

        return mail_activity_actors_result

