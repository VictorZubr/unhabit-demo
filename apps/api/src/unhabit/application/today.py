from datetime import date, datetime
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from unhabit.access.http import AccessHttp
from unhabit.access.models import User
from unhabit.access.service import Actor
from unhabit.episodes import service as episodes
from unhabit.episodes.rules import episode_day
from unhabit.episodes.schemas import EpisodeInput, PendingOperation
from unhabit.habits import service as habits
from unhabit.habits.schemas import HabitInput, HabitPlan
from unhabit.infrastructure.clock import Clock, DomainTime


class TodayHabit(HabitPlan):
    markedToday: bool


class TodayResult(BaseModel):
    habits: list[TodayHabit]
    today: date


class CreateHabitResult(TodayResult):
    status: habits.CreationStatus


class TodayQuery(BaseModel):
    timezone: Annotated[str, Field(max_length=100)] = "UTC"
    pendingOperations: Annotated[list[PendingOperation], Field(max_length=3)] = Field(
        default_factory=list
    )

    @field_validator("pendingOperations")
    @classmethod
    def unique_habits(cls, pairs: list[PendingOperation]) -> list[PendingOperation]:
        if len({pair.habitId for pair in pairs}) != len(pairs):
            raise ValueError("Only one operation per habit")
        return pairs


def client_zone(timezone: Annotated[str, Query(max_length=100)] = "UTC") -> ZoneInfo:
    try:
        return ZoneInfo(timezone)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise HTTPException(422, "Unknown timezone") from error


def require_owner(user: User | None) -> UUID:
    if user is None:
        raise HTTPException(401)
    return user.id


def lock_owner(db: Session, owner: UUID) -> None:
    if db.scalar(select(User.id).where(User.id == owner).with_for_update()) is None:
        raise HTTPException(401)


def today_result(
    db: Session, owner: UUID, day: date, pending: list[PendingOperation]
) -> TodayResult:
    plans = habits.plans(db, owner)
    marked = episodes.marked_habits(db, [plan.id for plan in plans], day, pending)
    return TodayResult(
        habits=[
            TodayHabit(**plan.model_dump(), markedToday=plan.id in marked)
            for plan in plans
        ],
        today=day,
    )


def today_router(
    http: AccessHttp,
    clock: Clock,
    domain_time: DomainTime,
    reject: habits.RejectHabitOperation | None,
) -> APIRouter:
    router = APIRouter(prefix="/api")
    database = http.access.database
    actor_required = Depends(http.actor)

    def read(
        owner: UUID, response: Response, zone: ZoneInfo, pending: list[PendingOperation]
    ) -> TodayResult:
        received = clock()
        response.headers["Cache-Control"] = "no-store"
        with database.begin() as db:
            if reject is None or not reject(db, owner, "list"):
                day = domain_time(db, owner, received).astimezone(zone).date()
                return today_result(db, owner, day, pending)
        raise HTTPException(503)

    @router.get("/today")
    def today(
        request: Request,
        response: Response,
        zone: Annotated[ZoneInfo, Depends(client_zone)],
    ) -> TodayResult:
        return read(require_owner(http.session_user(request)), response, zone, [])

    @router.post("/today")
    def today_with_pending(
        body: TodayQuery,
        response: Response,
        actor: Annotated[Actor, actor_required],
    ) -> TodayResult:
        return read(
            require_owner(actor.user),
            response,
            client_zone(body.timezone),
            body.pendingOperations,
        )

    @router.post("/habits")
    def create_habit(
        body: HabitInput,
        actor: Annotated[Actor, actor_required],
        zone: Annotated[ZoneInfo, Depends(client_zone)],
    ) -> CreateHabitResult:
        received = clock()
        owner = require_owner(actor.user)
        with database.begin() as db:
            lock_owner(db, owner)
            if reject is None or not reject(db, owner, "create"):
                day = domain_time(db, owner, received).astimezone(zone).date()
                status = habits.create(db, owner, body, day)
                result = today_result(db, owner, day, [])
                return CreateHabitResult(habits=result.habits, today=day, status=status)
        raise HTTPException(503)

    register_episode_route(router, http, clock, domain_time, reject)
    return router


def register_episode_route(
    router: APIRouter,
    http: AccessHttp,
    clock: Clock,
    domain_time: DomainTime,
    reject: habits.RejectHabitOperation | None,
) -> None:
    database = http.access.database
    actor_required = Depends(http.actor)

    @router.post("/episodes", status_code=204)
    def create_episode(
        body: EpisodeInput,
        received: Annotated[datetime, Depends(clock)],
        actor: Annotated[Actor, actor_required],
    ) -> None:
        owner = require_owner(actor.user)
        with database.begin() as db:
            lock_owner(db, owner)
            plan = next(
                (p for p in habits.plans(db, owner) if p.id == body.habitId), None
            )
            if plan is None:
                raise HTTPException(404)
            try:
                day = episode_day(
                    body.pressedAt,
                    body.timezone,
                    domain_time(db, owner, received),
                    plan.startDate,
                )
            except ValueError as error:
                raise HTTPException(422, str(error)) from error
            if reject is None or not reject(db, owner, "episode"):
                episodes.record(db, body, day)
                return
        raise HTTPException(503)
