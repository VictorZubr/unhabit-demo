from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, ForeignKey, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from unhabit.access.http import AccessHttp
from unhabit.access.models import User
from unhabit.access.service import Actor
from unhabit.infrastructure.clock import Clock
from unhabit.infrastructure.models import Base


class DemoClock(Base):
    __tablename__ = "demo_clocks"

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    anchor_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    base_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    paused: Mapped[bool]

    def at(self, base: datetime) -> datetime:
        return self.anchor_at if self.paused else self.anchor_at + (base - self.base_at)


def demo_time(db: Session, owner: UUID, base: datetime) -> datetime:
    state = db.get(DemoClock, owner)
    return state.at(base) if state else base


class ClockResult(BaseModel):
    now: datetime
    paused: bool


class ClockCommand(BaseModel):
    action: Literal["pause", "resume", "step"]
    seconds: Annotated[int, Field(gt=0, le=86400)] | None = None


def require_test_user(user: User | None) -> UUID:
    if user is None or not user.is_test:
        raise HTTPException(403)
    return user.id


def update_clock(state: DemoClock, command: ClockCommand, base: datetime) -> None:
    state.anchor_at = state.at(base)
    state.base_at = base
    if command.action == "step":
        if command.seconds is None or not state.paused:
            raise HTTPException(422, "Pause the clock before stepping")
        state.anchor_at += timedelta(seconds=command.seconds)
    else:
        state.paused = command.action == "pause"


def clock_demo_router(http: AccessHttp, clock: Clock) -> APIRouter:
    router = APIRouter(prefix="/api/demo")
    database = http.access.database

    @router.get("/clock")
    def read_clock(request: Request, response: Response) -> ClockResult:
        owner = require_test_user(http.session_user(request))
        response.headers["Cache-Control"] = "no-store"
        base = clock()
        with database() as db:
            state = db.get(DemoClock, owner)
            return (
                ClockResult(now=state.at(base), paused=state.paused)
                if state
                else ClockResult(now=base, paused=False)
            )

    @router.post("/clock")
    def change_clock(
        command: ClockCommand, actor: Annotated[Actor, Depends(http.actor)]
    ) -> ClockResult:
        owner = require_test_user(actor.user)
        base = clock()
        with database.begin() as db:
            if (
                db.scalar(select(User.id).where(User.id == owner).with_for_update())
                is None
            ):
                raise HTTPException(401)
            state = db.get(DemoClock, owner)
            if state is None:
                state = DemoClock(
                    user_id=owner, anchor_at=base, base_at=base, paused=False
                )
                db.add(state)
            update_clock(state, command, base)
            return ClockResult(now=state.at(base), paused=state.paused)

    return router
