from datetime import date
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from unhabit.access.http import AccessHttp
from unhabit.access.models import User
from unhabit.access.service import Actor
from unhabit.habits import service as habits
from unhabit.habits.schemas import HabitInput, HabitPlan
from unhabit.infrastructure.clock import Clock


class TodayResult(BaseModel):
    habits: list[HabitPlan]
    today: date


class CreateHabitResult(TodayResult):
    status: habits.CreationStatus


def client_zone(timezone: Annotated[str, Query(max_length=100)] = "UTC") -> ZoneInfo:
    try:
        return ZoneInfo(timezone)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise HTTPException(422, "Unknown timezone") from error


def local_date(clock: Clock, zone: ZoneInfo) -> date:
    return clock().astimezone(zone).date()


def require_owner(user: User | None) -> UUID:
    if user is None:
        raise HTTPException(401)
    return user.id


def lock_owner(db: Session, owner: UUID) -> None:
    if db.scalar(select(User.id).where(User.id == owner).with_for_update()) is None:
        raise HTTPException(401)


def today_router(
    http: AccessHttp, clock: Clock, reject: habits.RejectHabitOperation | None
) -> APIRouter:
    router = APIRouter(prefix="/api")
    database = http.access.database
    actor_required = Depends(http.actor)

    @router.get("/today")
    def today(
        request: Request,
        response: Response,
        zone: Annotated[ZoneInfo, Depends(client_zone)],
    ) -> TodayResult:
        owner = require_owner(http.session_user(request))
        response.headers["Cache-Control"] = "no-store"
        with database.begin() as db:
            if reject is None or not reject(db, owner, "list"):
                return TodayResult(
                    habits=habits.plans(db, owner), today=local_date(clock, zone)
                )
        raise HTTPException(503)

    @router.post("/habits")
    def create_habit(
        body: HabitInput,
        actor: Annotated[Actor, actor_required],
        zone: Annotated[ZoneInfo, Depends(client_zone)],
    ) -> CreateHabitResult:
        owner = require_owner(actor.user)
        with database.begin() as db:
            lock_owner(db, owner)
            if reject is None or not reject(db, owner, "create"):
                day = local_date(clock, zone)
                status = habits.create(db, owner, body, day)
                return CreateHabitResult(
                    habits=habits.plans(db, owner), today=day, status=status
                )
        raise HTTPException(503)

    return router
