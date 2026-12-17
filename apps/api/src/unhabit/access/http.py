from hmac import compare_digest
from re import fullmatch

from fastapi import HTTPException, Request, Response

from unhabit.access.models import User
from unhabit.access.queries import delete_session
from unhabit.access.schemas import SessionResult
from unhabit.access.security import keyed_hash, random_token
from unhabit.access.service import Access, Actor

BROWSER_COOKIE = "unhabit_browser"
SESSION_COOKIE = "unhabit_session"
# Chromium caps persistent cookies at 400 days. A session read renews the browser cookie.
BROWSER_LIFETIME = 400 * 24 * 60 * 60


class AccessHttp:
    def __init__(self, access: Access, origin: str, dev: bool) -> None:
        self.access = access
        self.origin = origin
        self.secure = origin.startswith("https://")
        self.dev = dev

    def cookie(self, response: Response, key: str, value: str) -> None:
        response.set_cookie(
            key,
            value,
            max_age=BROWSER_LIFETIME,
            httponly=True,
            secure=self.secure,
            samesite="lax",
        )

    def browser(self, request: Request) -> str | None:
        token = request.cookies.get(BROWSER_COOKIE, "")
        if fullmatch(r"[A-Za-z0-9_-]{43}\.[0-9a-f]{64}", token) is None:
            return None
        browser, signature = token.split(".")
        expected = keyed_hash(self.access.secret, "browser", browser)
        return browser if compare_digest(signature, expected) else None

    def csrf(self, browser: str) -> str:
        return keyed_hash(self.access.secret, "csrf", browser)

    def session_user(self, request: Request) -> User | None:
        return self.access.find_user(request.cookies.get(SESSION_COOKIE))

    def clear_session_cookie(self, response: Response) -> None:
        response.delete_cookie(
            SESSION_COOKIE, httponly=True, secure=self.secure, samesite="lax"
        )

    def logout(self, request: Request, response: Response) -> None:
        with self.access.database.begin() as db:
            delete_session(db, request.cookies.get(SESSION_COOKIE))
        self.clear_session_cookie(response)

    def read_session(self, request: Request, response: Response) -> SessionResult:
        response.headers["Cache-Control"] = "no-store"
        browser = self.browser(request)
        if browser is None:
            browser = random_token()
            signature = keyed_hash(self.access.secret, "browser", browser)
            self.cookie(response, BROWSER_COOKIE, f"{browser}.{signature}")
        token = request.cookies.get(SESSION_COOKIE)
        user = self.access.find_user(token)
        if user is not None and token is not None:
            self.cookie(response, SESSION_COOKIE, token)
        return SessionResult(
            authenticated=user is not None,
            csrf=self.csrf(browser),
            email=user.email if user else None,
        )

    def actor(self, request: Request) -> Actor:
        browser = self.browser(request)
        token = request.headers.get("X-CSRF-Token", "")
        if browser is None or request.headers.get("Origin") != self.origin:
            raise HTTPException(403)
        if fullmatch(r"[0-9a-f]{64}", token) is None or not compare_digest(
            token, self.csrf(browser)
        ):
            raise HTTPException(403)
        ip = request.client.host if request.client is not None else "unknown"
        user = self.session_user(request)
        test_context = self.dev and (user is None or user.is_test)
        return Actor(browser, ip, user, test_context)
