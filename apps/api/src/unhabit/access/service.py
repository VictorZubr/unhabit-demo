from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from hmac import compare_digest
from smtplib import SMTPException
from uuid import UUID, uuid4

from email_validator import EmailNotValidError, validate_email
from sqlalchemy.orm import Session, sessionmaker

from unhabit.access.models import AuthCode, User, UserSession
from unhabit.access.queries import rate_limit, session_user, user_for_email
from unhabit.access.rules import (
    ATTEMPTS,
    DELIVERY_LEASE,
    LIFETIME,
    RESEND,
    Status,
    code_status,
    retry_ms,
    valid_code,
)
from unhabit.access.schemas import AccessResult
from unhabit.access.security import keyed_hash, random_code, random_token, token_hash
from unhabit.infrastructure.clock import Clock
from unhabit.infrastructure.database import lock_key
from unhabit.infrastructure.mail import Mail


@dataclass(frozen=True)
class Actor:
    browser: str
    ip: str
    user: User | None
    test_context: bool


@dataclass(frozen=True)
class Issuance:
    generation: UUID
    code: str
    rejected: bool


type RejectDelivery = Callable[[Session, Actor, User | None], bool]


def outcome(status: Status, attempts: int = 0, retry: int = 0) -> AccessResult:
    return AccessResult(status=status, attempts=attempts, retryMs=retry)


def normalize(email: str) -> str | None:
    try:
        # SMTP receives an ASCII address, including IDNA conversion of international domains.
        validated = validate_email(
            email.strip(), check_deliverability=False, allow_smtputf8=False
        ).ascii_email
        return validated.lower() if validated else None
    except EmailNotValidError:
        return None


def current_status(code: AuthCode, now: datetime) -> Status:
    if code.sent_at is None:
        return Status.USED
    return code_status(now, code.expires_at, code.attempts, code.used)


def cooldown(code: AuthCode, now: datetime) -> int:
    return retry_ms(code.sent_at + RESEND, now) if code.sent_at is not None else 0


def reuse_or_wait(
    code: AuthCode | None, now: datetime, replace: bool
) -> AccessResult | None:
    if code is None:
        return None
    pending_until = code.expires_at - LIFETIME + DELIVERY_LEASE
    if code.sent_at is None and not code.used and now < pending_until:
        return outcome(Status.WAIT, retry=retry_ms(pending_until, now))
    status = current_status(code, now)
    retry = cooldown(code, now)
    if status == Status.ACTIVE and not replace:
        return outcome(Status.ACTIVE, code.attempts, retry)
    if retry:
        return outcome(Status.WAIT if replace else status, code.attempts, retry)
    return None


def perform_delivery(mail: Mail, email: str, issued: Issuance) -> bool:
    if issued.rejected:
        return False
    try:
        mail(email, issued.code)
    except OSError, SMTPException:
        return False
    return True


class Access:
    def __init__(
        self,
        database: sessionmaker[Session],
        clock: Clock,
        mail: Mail,
        secret: bytes,
        reject_delivery: RejectDelivery | None,
    ) -> None:
        self.database = database
        self.clock = clock
        self.mail = mail
        self.secret = secret
        self.reject_delivery = reject_delivery

    def find_user(self, token: str | None) -> User | None:
        if token is None:
            return None
        with self.database() as db:
            return session_user(db, token)

    def send(self, raw_email: str, actor: Actor, *, replace: bool) -> AccessResult:
        email = normalize(raw_email)
        if email is None:
            return outcome(Status.INVALID_EMAIL)
        if retry := self.throttle("send", actor.ip):
            return outcome(Status.LIMITED, retry=retry)
        issued = self.accept_send(email, actor, replace)
        if isinstance(issued, AccessResult):
            return issued
        delivered = perform_delivery(self.mail, email, issued)
        return self.finish_send(email, issued.generation, delivered)

    def throttle(self, operation: str, ip: str) -> int:
        with self.database.begin() as db:
            return rate_limit(db, operation, ip, self.clock())

    def accept_send(
        self, email: str, actor: Actor, replace: bool
    ) -> AccessResult | Issuance:
        with self.database.begin() as db:
            lock_key(db, f"access:{email}")
            now = self.clock()
            previous = db.get(AuthCode, email)
            if result := reuse_or_wait(previous, now, replace):
                return result
            code = random_code()
            code_hash = self.code_hash(email, code)
            while previous is not None and compare_digest(
                code_hash, previous.code_hash
            ):
                code = random_code()
                code_hash = self.code_hash(email, code)
            rejected = self.rejected(db, email, actor)
            generation = uuid4()
            db.merge(
                AuthCode(
                    email=email,
                    generation=generation,
                    code_hash=code_hash,
                    sent_at=None,
                    expires_at=now + LIFETIME,
                    attempts=ATTEMPTS,
                    used=False,
                )
            )
            return Issuance(generation, code, rejected)

    def rejected(self, db: Session, email: str, actor: Actor) -> bool:
        if self.reject_delivery is None or not actor.test_context:
            return False
        return self.reject_delivery(db, actor, user_for_email(db, email))

    def finish_send(
        self, email: str, generation: UUID, delivered: bool
    ) -> AccessResult:
        with self.database.begin() as db:
            lock_key(db, f"access:{email}")
            code = db.get(AuthCode, email)
            if code is None or code.generation != generation:
                return outcome(Status.DELIVERY_FAILED)
            now = self.clock()
            if not delivered:
                code.used = True
                return outcome(Status.DELIVERY_FAILED)
            code.sent_at = now
            return outcome(Status.SENT, ATTEMPTS, cooldown(code, now))

    def verify(
        self, raw_email: str, code: str, actor: Actor
    ) -> tuple[AccessResult, str | None]:
        email = normalize(raw_email)
        if email is None:
            return outcome(Status.INVALID_EMAIL), None
        if not valid_code(code):
            return outcome(Status.INVALID_CODE), None
        if retry := self.throttle("verify", actor.ip):
            return outcome(Status.LIMITED, retry=retry), None
        with self.database.begin() as db:
            lock_key(db, f"access:{email}")
            return self.check_code(db, email, code, actor.test_context)

    def check_code(
        self, db: Session, email: str, code: str, test_context: bool
    ) -> tuple[AccessResult, str | None]:
        now = self.clock()
        issued = db.get(AuthCode, email)
        if issued is None:
            return outcome(Status.EXPIRED), None
        status = current_status(issued, now)
        retry = cooldown(issued, now)
        if status != Status.ACTIVE:
            return outcome(status, issued.attempts, retry), None
        if not compare_digest(self.code_hash(email, code), issued.code_hash):
            issued.attempts -= 1
            status = Status.WRONG if issued.attempts else Status.EXHAUSTED
            return outcome(status, issued.attempts, retry), None
        issued.used = True
        token = self.create_session(db, email, test_context)
        return outcome(Status.VERIFIED, issued.attempts), token

    def create_session(self, db: Session, email: str, test_context: bool) -> str:
        user = user_for_email(db, email)
        if user is None:
            user = User(email=email, is_test=test_context)
            db.add(user)
            db.flush()
        return self.issue_session(db, user.id)

    def issue_session(self, db: Session, owner: UUID) -> str:
        token = random_token()
        db.add(UserSession(user_id=owner, token_hash=token_hash(token)))
        return token

    def code_hash(self, email: str, code: str) -> str:
        return keyed_hash(self.secret, "access-code", f"{email}\0{code}")
