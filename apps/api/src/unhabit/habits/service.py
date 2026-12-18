from collections.abc import Callable
from datetime import date
from typing import Literal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from unhabit.habits.models import Habit
from unhabit.habits.schemas import HabitInput, HabitPlan

LIMIT = 3
type CreationStatus = Literal["created", "limit"]
type HabitOperation = Literal["create", "list", "episode"]
type RejectHabitOperation = Callable[[Session, UUID, HabitOperation], bool]


def plans(db: Session, owner: UUID) -> list[HabitPlan]:
    habits = db.scalars(
        select(Habit).where(Habit.user_id == owner).order_by(Habit.position)
    )
    return [
        HabitPlan(
            id=habit.id,
            name=habit.name,
            definition=habit.definition,
            plan=habit.plan,
            startDate=habit.start_date,
        )
        for habit in habits
    ]


def create(db: Session, owner: UUID, body: HabitInput, start: date) -> CreationStatus:
    """Apply a creation attempt while the caller holds the owner's row lock."""
    habits = db.scalars(
        select(Habit).where(Habit.user_id == owner).order_by(Habit.position)
    ).all()
    habit = next(
        (habit for habit in habits if habit.operation_id == body.operationId), None
    )
    if habit is None:
        if len(habits) >= LIMIT:
            return "limit"
        position = habits[-1].position + 1 if habits else 1
        habit = Habit(
            user_id=owner,
            operation_id=body.operationId,
            position=position,
            start_date=start,
        )
        db.add(habit)
    habit.name, habit.definition, habit.plan = body.name, body.definition, body.plan
    db.flush()
    return "created"
