from collections.abc import Callable
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.orm import Session

type Clock = Callable[[], datetime]
type DomainTime = Callable[[Session, UUID, datetime], datetime]


def unchanged_time(_db: Session, _owner: UUID, base: datetime) -> datetime:
    return base


def system_clock() -> datetime:
    return datetime.now(UTC)
