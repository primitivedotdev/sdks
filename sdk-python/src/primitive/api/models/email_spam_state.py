from enum import StrEnum

class EmailSpamState(StrEnum):
    CLEAN = "clean"
    SPAM = "spam"

    def __str__(self) -> str:
        return str(self.value)
