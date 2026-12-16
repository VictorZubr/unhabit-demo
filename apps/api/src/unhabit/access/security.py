from hashlib import sha256
from hmac import digest
from secrets import randbelow, token_urlsafe


def random_code() -> str:
    return f"{randbelow(1_000_000):06d}"


def random_token() -> str:
    return token_urlsafe(32)


def keyed_hash(secret: bytes, purpose: str, value: str) -> str:
    return digest(secret, f"{purpose}\0{value}".encode(), "sha256").hex()


def token_hash(token: str) -> str:
    return sha256(token.encode()).hexdigest()
