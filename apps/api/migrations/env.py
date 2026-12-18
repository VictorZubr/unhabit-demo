from os import environ

from alembic import context
from sqlalchemy import create_engine, pool

from unhabit.access.models import User as User
from unhabit.demo.clock import DemoClock as DemoClock
from unhabit.demo.habits import RejectHabit as RejectHabit
from unhabit.demo.send_failure import RejectSend as RejectSend
from unhabit.episodes.models import Episode as Episode
from unhabit.habits.models import Habit as Habit
from unhabit.infrastructure.models import Base

target_metadata = Base.metadata


def database_url() -> str:
    provided = context.config.attributes.get("database_url")
    return str(provided) if provided else environ["DATABASE_URL"]


def run_migrations() -> None:
    if context.is_offline_mode():
        context.configure(
            url=database_url(),
            target_metadata=target_metadata,
            literal_binds=True,
            dialect_opts={"paramstyle": "named"},
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    engine = create_engine(database_url(), poolclass=pool.NullPool)
    try:
        with engine.connect() as connection:
            context.configure(connection=connection, target_metadata=target_metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


run_migrations()
