from enum import StrEnum

class MailActivityAction(StrEnum):
    EMAIL_ATTACHMENT_READ = "email.attachment_read"
    EMAIL_CONTENT_DISCARDED = "email.content_discarded"
    EMAIL_CONVERSATION_READ = "email.conversation_read"
    EMAIL_DELETED = "email.deleted"
    EMAIL_RAW_READ = "email.raw_read"
    EMAIL_READ = "email.read"
    EMAIL_READABLE_READ = "email.readable_read"
    EMAIL_REPLIED = "email.replied"
    EMAIL_SENT = "email.sent"
    EMAIL_SIGNALED = "email.signaled"

    def __str__(self) -> str:
        return str(self.value)
