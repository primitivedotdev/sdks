from enum import StrEnum

class GetConversationIncludeActivity(StrEnum):
    FALSE = "false"
    TRUE = "true"

    def __str__(self) -> str:
        return str(self.value)
