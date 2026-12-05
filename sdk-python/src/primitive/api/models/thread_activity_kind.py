from enum import StrEnum

class ThreadActivityKind(StrEnum):
    ACTION = "action"
    HANDOFF = "handoff"
    NOTE = "note"

    def __str__(self) -> str:
        return str(self.value)
