from datetime import date
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, ForeignKey, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from unhabit.infrastructure.models import Base


class Habit(Base):
    __tablename__ = "habits"
    __table_args__ = (
        UniqueConstraint("user_id", "operation_id", name="habit_creation_operation"),
        UniqueConstraint("user_id", "position", name="habit_position"),
        CheckConstraint("position > 0", name="habit_position_range"),
        CheckConstraint("length(name) BETWEEN 1 AND 50", name="habit_name_length"),
        CheckConstraint(
            "length(definition) BETWEEN 1 AND 200", name="habit_definition_length"
        ),
        CheckConstraint("length(plan) BETWEEN 1 AND 300", name="habit_plan_length"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    operation_id: Mapped[UUID]
    position: Mapped[int]
    name: Mapped[str] = mapped_column(Text)
    definition: Mapped[str] = mapped_column(Text)
    plan: Mapped[str] = mapped_column(Text)
    start_date: Mapped[date]
