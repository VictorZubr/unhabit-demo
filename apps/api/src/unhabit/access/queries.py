from datetime import datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from unhabit.access.models import RequestLimit, User, UserSession
from unhabit.access.rules import retry_ms
from unhabit.access.security import token_hash
from unhabit.infrastructure.database import lock_key

RATE_WINDOW = timedelta(minutes=1)
RATE_LIMITS = {"send": 60, "verify": 200}


def user_for_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email))


def session_user(db: Session, token: str) -> User | None:
    return db.scalar(
        select(User)
        .join(UserSession)
        .where(UserSession.token_hash == token_hash(token))
    )


def delete_session(db: Session, token: str | None) -> None:
    if token is not None:
        db.execute(
            delete(UserSession).where(UserSession.token_hash == token_hash(token))
        )


def rate_limit(db: Session, operation: str, ip: str, now: datetime) -> int:
    key = f"{operation}:{ip}"
    lock_key(db, f"rate:{key}")
    entry = db.get(RequestLimit, key)
    if entry is None:
        db.add(RequestLimit(key=key, count=1, until=now + RATE_WINDOW))
    elif not entry.until - RATE_WINDOW <= now < entry.until:
        entry.count = 1
        entry.until = now + RATE_WINDOW
    elif entry.count >= RATE_LIMITS[operation]:
        return retry_ms(entry.until, now)
    else:
        entry.count += 1
    return 0
