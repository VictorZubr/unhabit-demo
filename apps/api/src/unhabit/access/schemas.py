from typing import Annotated

from pydantic import BaseModel, Field

from unhabit.access.rules import Status


class EmailInput(BaseModel):
    email: Annotated[str, Field(max_length=1024)]


class VerifyInput(EmailInput):
    code: Annotated[str, Field(max_length=64)]


class AccessResult(BaseModel):
    status: Status
    attempts: int
    retryMs: int


class SessionResult(BaseModel):
    authenticated: bool
    csrf: str
    email: str | None
