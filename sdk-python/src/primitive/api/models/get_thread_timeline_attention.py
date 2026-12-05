from enum import StrEnum

class GetThreadTimelineAttention(StrEnum):
    FALSE = "false"
    TRUE = "true"

    def __str__(self) -> str:
        return str(self.value)
