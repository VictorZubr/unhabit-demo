from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import Text, delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Mapped, Session, mapped_column

from unhabit.access.http import AccessHttp
from unhabit.access.models import User
from unhabit.access.service import Actor
from unhabit.infrastructure.models import Base


class RejectSend(Base):
    __tablename__ = "demo_send_failures"

    browser: Mapped[str] = mapped_column(Text, primary_key=True)


def ordinary(user: User | None) -> bool:
    return user is not None and not user.is_test


def consume_failure(db: Session, actor: Actor, recipient: User | None) -> bool:
    if ordinary(actor.user) or ordinary(recipient):
        return False
    return (
        db.scalar(
            delete(RejectSend)
            .where(RejectSend.browser == actor.browser)
            .returning(RejectSend.browser)
        )
        is not None
    )


def demo_router(http: AccessHttp) -> APIRouter:
    router = APIRouter(prefix="/api/demo")

    @router.post("/reject-send", status_code=204)
    def reject_send(actor: Actor = Depends(http.actor)) -> Response:
        if not actor.test_context or ordinary(actor.user):
            raise HTTPException(403)
        with http.access.database.begin() as db:
            db.execute(
                insert(RejectSend)
                .values(browser=actor.browser)
                .on_conflict_do_nothing()
            )
        return Response(status_code=204)

    return router
