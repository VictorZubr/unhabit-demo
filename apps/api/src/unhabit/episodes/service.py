from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from unhabit.episodes.models import Episode
from unhabit.episodes.schemas import EpisodeInput, PendingOperation


def record(db: Session, body: EpisodeInput, day: date) -> None:
    db.execute(
        insert(Episode)
        .values(
            habit_id=body.habitId,
            local_date=day,
            pressed_at=body.pressedAt,
            operation_id=body.operationId,
        )
        .on_conflict_do_nothing(index_elements=["habit_id", "local_date"])
    )


def marked_habits(
    db: Session,
    habit_ids: list[UUID],
    day: date,
    pending: list[PendingOperation],
) -> set[UUID]:
    excluded = {(pair.habitId, pair.operationId) for pair in pending}
    rows = db.execute(
        select(Episode.habit_id, Episode.operation_id).where(
            Episode.habit_id.in_(habit_ids), Episode.local_date == day
        )
    )
    return {habit for habit, operation in rows if (habit, operation) not in excluded}
