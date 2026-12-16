from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str
    app_origin: str
    app_secret: SecretStr = Field(min_length=32)
    app_mode: Literal["dev", "prod"] = "prod"
    demo_enabled: bool = True
    smtp_host: str = "127.0.0.1"
    smtp_port: int = 1025
    smtp_from: str = "Unhabit <access@unhabit.local>"

    @field_validator("app_origin")
    @classmethod
    def validate_origin(cls, origin: str) -> str:
        parsed = urlsplit(origin)
        if (
            parsed.scheme not in {"http", "https"}
            or origin != f"{parsed.scheme}://{parsed.netloc}"
        ):
            raise ValueError("APP_ORIGIN must be an HTTP(S) origin without a path")
        if not parsed.hostname or parsed.username is not None:
            raise ValueError("APP_ORIGIN must contain a host")
        return origin

    @property
    def has_demo(self) -> bool:
        return self.app_mode == "dev" and self.demo_enabled
