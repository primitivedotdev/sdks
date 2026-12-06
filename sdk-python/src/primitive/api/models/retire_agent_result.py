from __future__ import annotations

from collections.abc import Mapping
from typing import Any, TypeVar, BinaryIO, TextIO, TYPE_CHECKING, Generator

from attrs import define as _attrs_define
from attrs import field as _attrs_field

from ..types import UNSET, Unset

from typing import cast

if TYPE_CHECKING:
  from ..models.agent_identity_detail import AgentIdentityDetail
  from ..models.agent_queued_work_summary import AgentQueuedWorkSummary





T = TypeVar("T", bound="RetireAgentResult")



@_attrs_define
class RetireAgentResult:
    """ 
        Attributes:
            agent (AgentIdentityDetail):
            canceled (AgentQueuedWorkSummary):
            released_addresses (list[str]):
     """

    agent: AgentIdentityDetail
    canceled: AgentQueuedWorkSummary
    released_addresses: list[str]





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        from ..models.agent_queued_work_summary import AgentQueuedWorkSummary # noqa: PLC0415
        agent = self.agent.to_dict()

        canceled = self.canceled.to_dict()

        released_addresses = self.released_addresses




        field_dict: dict[str, Any] = {}

        field_dict.update({
            "agent": agent,
            "canceled": canceled,
            "released_addresses": released_addresses,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        from ..models.agent_queued_work_summary import AgentQueuedWorkSummary # noqa: PLC0415
        d = dict(src_dict)
        agent = AgentIdentityDetail.from_dict(d.pop("agent"))




        canceled = AgentQueuedWorkSummary.from_dict(d.pop("canceled"))




        released_addresses = cast(list[str], d.pop("released_addresses"))


        retire_agent_result = cls(
            agent=agent,
            canceled=canceled,
            released_addresses=released_addresses,
        )

        return retire_agent_result

