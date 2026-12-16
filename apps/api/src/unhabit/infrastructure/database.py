from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker


def connect(database_url: str) -> sessionmaker[Session]:
    return sessionmaker(
        create_engine(database_url, pool_pre_ping=True), expire_on_commit=False
    )


def lock_key(db: Session, key: str) -> None:
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": key}
    )
