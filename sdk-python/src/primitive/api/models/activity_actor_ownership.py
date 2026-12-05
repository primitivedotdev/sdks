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

    @classmethod
    def _missing_(cls, value: object) -> "ActivityActorOwnership | None":
        # A value the API added after this SDK was generated: keep it rather
        # than failing to decode the whole response.
        if not isinstance(value, str):
            return None
        member = str.__new__(cls, value)
        member._name_ = value
        member._value_ = value
        return member
