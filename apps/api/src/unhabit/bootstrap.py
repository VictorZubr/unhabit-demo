from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from unhabit.access.http import AccessHttp
from unhabit.access.router import access_router
from unhabit.access.service import Access, RejectDelivery
from unhabit.application.today import today_router
from unhabit.habits.service import RejectHabitOperation
from unhabit.infrastructure.clock import Clock, DomainTime, system_clock, unchanged_time
from unhabit.infrastructure.database import connect
from unhabit.infrastructure.mail import Mail, smtp_mail
from unhabit.infrastructure.settings import Settings


def create_app(
    settings: Settings | None = None,
    *,
    clock: Clock | None = None,
    mail: Mail | None = None,
    reject_habit_operation: RejectHabitOperation | None = None,
) -> FastAPI:
    settings = settings or Settings()
    clock = clock or system_clock
    database = connect(settings.database_url)
    engine = database.kw["bind"]
    reject_delivery: RejectDelivery | None = None
    domain_time: DomainTime = unchanged_time
    if settings.has_demo:
        from unhabit.demo.clock import demo_time
        from unhabit.demo.habits import habit_rejection
        from unhabit.demo.send_failure import consume_failure

        domain_time = demo_time
        reject_delivery = consume_failure
        reject_habit_operation = habit_rejection(reject_habit_operation)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            engine.dispose()

    access = Access(
        database,
        clock,
        mail or smtp_mail(settings),
        settings.app_secret.get_secret_value().encode(),
        reject_delivery,
    )
    http = AccessHttp(access, settings.app_origin, settings.has_demo)
    app = FastAPI(title="Unhabit", version="0.1.0", lifespan=lifespan)
    app.include_router(access_router(http))
    app.include_router(today_router(http, clock, domain_time, reject_habit_operation))
    if settings.has_demo:
        from unhabit.demo.clock import clock_demo_router
        from unhabit.demo.habits import habit_demo_router
        from unhabit.demo.send_failure import demo_router

        app.include_router(demo_router(http))
        app.include_router(habit_demo_router(http, clock))
        app.include_router(clock_demo_router(http, clock))
    return app
