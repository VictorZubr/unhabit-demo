from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field


class EpisodeInput(BaseModel):
    habitId: UUID
    operationId: UUID
    pressedAt: AwareDatetime
    timezone: Annotated[str, Field(max_length=100)]
    trigger: Literal["manual", "timeout"] = "manual"
    sentAt: AwareDatetime | None = None


class PendingOperation(BaseModel):
    habitId: UUID
    operationId: UUID
