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





T = TypeVar("T", bound="ResumeAgentResult")



@_attrs_define
class ResumeAgentResult:
    """ 
        Attributes:
            agent (AgentIdentityDetail):
            resumed (AgentQueuedWorkSummary):
     """

    agent: AgentIdentityDetail
    resumed: AgentQueuedWorkSummary





    def to_dict(self) -> dict[str, Any]:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        from ..models.agent_queued_work_summary import AgentQueuedWorkSummary # noqa: PLC0415
        agent = self.agent.to_dict()

        resumed = self.resumed.to_dict()


        field_dict: dict[str, Any] = {}

        field_dict.update({
            "agent": agent,
            "resumed": resumed,
        })

        return field_dict



    @classmethod
    def from_dict(cls: type[T], src_dict: Mapping[str, Any]) -> T:
        from ..models.agent_identity_detail import AgentIdentityDetail # noqa: PLC0415
        from ..models.agent_queued_work_summary import AgentQueuedWorkSummary # noqa: PLC0415
        d = dict(src_dict)
        agent = AgentIdentityDetail.from_dict(d.pop("agent"))




        resumed = AgentQueuedWorkSummary.from_dict(d.pop("resumed"))




        resume_agent_result = cls(
            agent=agent,
            resumed=resumed,
        )

        return resume_agent_result

