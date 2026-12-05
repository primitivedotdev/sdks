from enum import StrEnum

class ActivityActorOwnership(StrEnum):
    APP = "app"
    FUNCTION = "function"
    HUMAN = "human"
    ORG_KEY = "org_key"
    PERSONAL_AGENT = "personal_agent"
    SYSTEM = "system"

    def __str__(self) -> str:
        return str(self.value)
