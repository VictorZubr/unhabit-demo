from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from unhabit.access.http import AccessHttp
from unhabit.access.router import access_router
from unhabit.access.service import Access, RejectDelivery
from unhabit.infrastructure.clock import Clock, system_clock
from unhabit.infrastructure.database import connect
from unhabit.infrastructure.mail import Mail, smtp_mail
from unhabit.infrastructure.settings import Settings


def create_app(
    settings: Settings | None = None,
    *,
    clock: Clock | None = None,
    mail: Mail | None = None,
) -> FastAPI:
    settings = settings or Settings()
    database = connect(settings.database_url)
    engine = database.kw["bind"]
    reject_delivery: RejectDelivery | None = None
    if settings.has_demo:
        from unhabit.demo.send_failure import consume_failure

        reject_delivery = consume_failure

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            engine.dispose()

    access = Access(
        database,
        clock or system_clock,
        mail or smtp_mail(settings),
        settings.app_secret.get_secret_value().encode(),
        reject_delivery,
    )
    http = AccessHttp(access, settings.app_origin, settings.has_demo)
    app = FastAPI(title="Unhabit", version="0.1.0", lifespan=lifespan)
    app.include_router(access_router(http))
    if settings.has_demo:
        from unhabit.demo.send_failure import demo_router

        app.include_router(demo_router(http))
    return app
