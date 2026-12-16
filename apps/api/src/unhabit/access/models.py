from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Text
from sqlalchemy.orm import Mapped, mapped_column

from unhabit.infrastructure.models import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(Text, unique=True)
    is_test: Mapped[bool]


class AuthCode(Base):
    __tablename__ = "auth_codes"
    __table_args__ = (
        CheckConstraint("attempts BETWEEN 0 AND 5", name="auth_code_attempts"),
    )

    email: Mapped[str] = mapped_column(Text, primary_key=True)
    generation: Mapped[UUID]
    code_hash: Mapped[str] = mapped_column(Text)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int]
    used: Mapped[bool]


class UserSession(Base):
    __tablename__ = "sessions"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(Text, unique=True)


class RequestLimit(Base):
    __tablename__ = "request_limits"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    count: Mapped[int]
    until: Mapped[datetime] = mapped_column(DateTime(timezone=True))
