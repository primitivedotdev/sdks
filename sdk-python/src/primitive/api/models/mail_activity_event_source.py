from enum import StrEnum

class MailActivityEventSource(StrEnum):
    PRIMITIVE = "primitive"

    def __str__(self) -> str:
        return str(self.value)
