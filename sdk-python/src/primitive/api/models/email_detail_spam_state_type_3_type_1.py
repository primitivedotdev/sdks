from enum import StrEnum

class EmailDetailSpamStateType3Type1(StrEnum):
    CLEAN = "clean"
    SPAM = "spam"

    def __str__(self) -> str:
        return str(self.value)
