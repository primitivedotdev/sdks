from enum import StrEnum

class TimelineSource(StrEnum):
    AGENT = "agent"
    ALL = "all"
    PRIMITIVE = "primitive"

    def __str__(self) -> str:
        return str(self.value)
