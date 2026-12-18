from datetime import date, timedelta
from typing import Annotated, Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import CheckConstraint, ForeignKey, Text, delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Mapped, Session, mapped_column

from unhabit.access.http import SESSION_COOKIE, AccessHttp
from unhabit.access.models import User
from unhabit.access.queries import delete_session
from unhabit.access.service import Actor
from unhabit.habits.schemas import HabitInput
from unhabit.habits.service import HabitOperation, RejectHabitOperation, create
from unhabit.infrastructure.clock import Clock
from unhabit.infrastructure.models import Base


class RejectHabit(Base):
    __tablename__ = "demo_habit_failures"
    __table_args__ = (
        CheckConstraint(
            "operation IN ('create', 'list', 'episode')", name="demo_habit_operation"
        ),
    )

    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    operation: Mapped[HabitOperation] = mapped_column(Text)


class SampleInput(BaseModel):
    scenario: Literal["one", "three"]
    timezone: Annotated[str, Field(max_length=100)] = "UTC"


class NewDemoUser(BaseModel):
    email: str


class HabitFailureResult(BaseModel):
    operation: HabitOperation | None


SAMPLE = (
    (
        "Без ленты в постели",
        "Лёг в кровать и открыл соцсеть",
        "Отложу телефон и прочту одну страницу книги",
        8,
    ),
    (
        "Без сладкого вечером",
        "После ужина съел сладкое",
        "Заварю мятный чай и выйду на балкон",
        12,
    ),
    (
        "Без утренних новостей",
        "Открыл новости до завтрака",
        "Оставлю телефон на зарядке и приготовлю завтрак",
        0,
    ),
)


def habit_rejection(previous: RejectHabitOperation | None) -> RejectHabitOperation:
    def reject(db: Session, owner: UUID, operation: HabitOperation) -> bool:
        if previous is not None and previous(db, owner, operation):
            return True
        return (
            db.scalar(
                delete(RejectHabit)
                .where(RejectHabit.user_id == owner, RejectHabit.operation == operation)
                .returning(RejectHabit.user_id)
            )
            is not None
        )

    return reject


def demo_email() -> str:
    return f"user{uuid4().hex}@example.com"


def seed(
    db: Session, owner: UUID, day: date, scenario: Literal["one", "three"]
) -> None:
    for name, definition, plan, days in SAMPLE if scenario == "three" else SAMPLE[:1]:
        body = HabitInput(
            operationId=uuid4(), name=name, definition=definition, plan=plan
        )
        create(db, owner, body, day - timedelta(days=days))


def sample_day(clock: Clock, timezone: str) -> date:
    try:
        return clock().astimezone(ZoneInfo(timezone)).date()
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise HTTPException(422, "Unknown timezone") from error


def register_failure_routes(router: APIRouter, http: AccessHttp) -> None:
    database = http.access.database
    actor_required = Depends(http.actor)

    def arm(actor: Actor, operation: HabitOperation) -> None:
        if not actor.test_context or actor.user is None:
            raise HTTPException(403)
        with database.begin() as db:
            db.execute(
                insert(RejectHabit)
                .values(user_id=actor.user.id, operation=operation)
                .on_conflict_do_update(
                    index_elements=["user_id"], set_={"operation": operation}
                )
            )

    @router.post("/reject-create", status_code=204)
    def reject_create(actor: Annotated[Actor, actor_required]) -> None:
        arm(actor, "create")

    @router.post("/reject-list", status_code=204)
    def reject_list(actor: Annotated[Actor, actor_required]) -> None:
        arm(actor, "list")

    @router.post("/reject-episode", status_code=204)
    def reject_episode(actor: Annotated[Actor, actor_required]) -> None:
        arm(actor, "episode")

    @router.get("/habit-failure")
    def habit_failure(request: Request, response: Response) -> HabitFailureResult:
        user = http.session_user(request)
        if user is not None and not user.is_test:
            raise HTTPException(403)
        response.headers["Cache-Control"] = "no-store"
        with database() as db:
            entry = db.get(RejectHabit, user.id) if user is not None else None
            return HabitFailureResult(operation=entry.operation if entry else None)


def habit_demo_router(http: AccessHttp, clock: Clock) -> APIRouter:
    router = APIRouter(prefix="/api/demo")
    database = http.access.database
    register_failure_routes(router, http)

    def require_test(actor: Annotated[Actor, Depends(http.actor)]) -> None:
        if not actor.test_context:
            raise HTTPException(403)

    @router.post("/scenario", status_code=204, dependencies=[Depends(require_test)])
    def sample(body: SampleInput, request: Request, response: Response) -> None:
        day = sample_day(clock, body.timezone)
        with database.begin() as db:
            user = User(email=demo_email(), is_test=True)
            db.add(user)
            db.flush()
            seed(db, user.id, day, body.scenario)
            delete_session(db, request.cookies.get(SESSION_COOKIE))
            token = http.access.issue_session(db, user.id)
        http.cookie(response, SESSION_COOKIE, token)

    @router.post("/new-user", dependencies=[Depends(require_test)])
    def new_user(request: Request, response: Response) -> NewDemoUser:
        http.logout(request, response)
        return NewDemoUser(email=demo_email())

    return router
