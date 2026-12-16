from collections.abc import Callable, Iterator
from contextlib import ExitStack
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from ipaddress import IPv6Address
from os import environ
from smtplib import SMTPException
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr

from unhabit.bootstrap import create_app
from unhabit.infrastructure.settings import Settings

ORIGIN = "http://unhabit.example"


def unique_ip() -> str:
    return str(IPv6Address(uuid4().int))


@pytest.fixture(scope="session")
def database_url() -> str:
    url = environ.get("TEST_DATABASE_URL")
    if url is None:
        pytest.fail(
            "Set TEST_DATABASE_URL to an isolated PostgreSQL database before running tests"
        )
    config = Config("alembic.ini")
    config.attributes["database_url"] = url
    command.upgrade(config, "head")
    return url


@dataclass
class Browser:
    client: TestClient
    csrf: str

    def post(self, path: str, **body: str) -> dict[str, str | int]:
        response = self.client.post(
            f"/api/access/{path}", json=body, headers=self.headers
        )
        assert response.status_code == 200
        result: dict[str, str | int] = response.json()
        return result

    @property
    def headers(self) -> dict[str, str]:
        return {
            "Origin": str(self.client.base_url).rstrip("/"),
            "X-CSRF-Token": self.csrf,
        }

    def reject_send(self) -> int:
        return int(
            self.client.post("/api/demo/reject-send", headers=self.headers).status_code
        )

    def authenticated(self) -> bool:
        return self.client.get("/api/session").json()["authenticated"] is True


@dataclass
class Stand:
    database_url: str
    clients: ExitStack
    start: datetime = datetime(2026, 12, 16, 12, 0, 0, 500000, tzinfo=UTC)
    offset: int = 0
    letters: list[tuple[str, str]] = field(default_factory=list)
    delivery: Callable[[], None] | None = None

    def clock(self) -> datetime:
        return self.start + timedelta(milliseconds=self.offset)

    def send_mail(self, email: str, code: str) -> None:
        if self.delivery:
            self.delivery()
        self.letters.append((email, code))

    def fail_delivery(self) -> None:
        self.delivery = None
        raise SMTPException("mail refused")

    def browser(
        self,
        *,
        mode: str = "prod",
        enabled: bool = True,
        secure: bool = False,
        ip: str | None = None,
    ) -> Browser:
        origin = ORIGIN.replace("http:", "https:") if secure else ORIGIN
        settings = Settings.model_validate(
            {
                "database_url": self.database_url,
                "app_origin": origin,
                "app_mode": mode,
                "demo_enabled": enabled,
                "app_secret": SecretStr("test-secret-" * 3),
            }
        )
        app = create_app(settings, clock=self.clock, mail=self.send_mail)
        client = self.clients.enter_context(
            TestClient(app, base_url=origin, client=(ip or unique_ip(), 50000))
        )
        return Browser(client, client.get("/api/session").json()["csrf"])

    def code(self, email: str) -> str:
        return next(
            code for recipient, code in reversed(self.letters) if recipient == email
        )


@pytest.fixture
def stand(database_url: str) -> Iterator[Stand]:
    with ExitStack() as stack:
        yield Stand(database_url, stack)


@pytest.fixture
def email() -> str:
    return f"api-{uuid4()}@example.com"
