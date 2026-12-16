from datetime import datetime, timedelta
from enum import StrEnum
from math import ceil
from re import fullmatch

ATTEMPTS = 5
LIFETIME = timedelta(minutes=10)
RESEND = timedelta(seconds=60)
DELIVERY_LEASE = timedelta(seconds=60)


class Status(StrEnum):
    SENT = "sent"
    ACTIVE = "active"
    VERIFIED = "verified"
    INVALID_EMAIL = "invalid_email"
    INVALID_CODE = "invalid_code"
    WRONG = "wrong"
    EXPIRED = "expired"
    EXHAUSTED = "exhausted"
    USED = "used"
    WAIT = "wait"
    DELIVERY_FAILED = "delivery_failed"
    LIMITED = "limited"


def retry_ms(until: datetime, now: datetime) -> int:
    return max(0, ceil((until - now) / timedelta(milliseconds=1)))


def valid_code(code: str) -> bool:
    return fullmatch(r"[0-9]{6}", code) is not None


def code_status(
    now: datetime, expires_at: datetime, attempts: int, used: bool
) -> Status:
    if used:
        return Status.USED
    if now >= expires_at:
        return Status.EXPIRED
    if attempts == 0:
        return Status.EXHAUSTED
    return Status.ACTIVE
