from enum import StrEnum

class ThreadActivityVisibility(StrEnum):
    ACTOR_ONLY = "actor_only"
    THREAD = "thread"

    def __str__(self) -> str:
        return str(self.value)
