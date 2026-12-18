from datetime import date, datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from unhabit.infrastructure.models import Base


class Episode(Base):
    __tablename__ = "episodes"

    habit_id: Mapped[UUID] = mapped_column(
        ForeignKey("habits.id", ondelete="CASCADE"), primary_key=True
    )
    local_date: Mapped[date] = mapped_column(primary_key=True)
    pressed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    operation_id: Mapped[UUID]
