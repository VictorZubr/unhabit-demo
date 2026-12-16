from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from conftest import Browser, Stand, unique_ip


def wrong_code(code: str) -> str:
    return f"{(int(code) + 1) % 1_000_000:06d}"


def login(stand: Stand, browser: Browser, email: str) -> None:
    assert browser.post("request", email=email)["status"] == "sent"
    assert (
        browser.post("verify", email=email, code=stand.code(email))["status"]
        == "verified"
    )
    assert browser.authenticated()


def test_auth_01_03_invalid_input_does_not_send_or_spend_attempts(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    assert browser.post("request", email="user@")["status"] == "invalid_email"
    assert not stand.letters
    assert browser.post("request", email=f" {email.upper()} ")["status"] == "sent"
    for code in ("", "12345", "abcdef", "１２３４５６"):
        assert (
            browser.post("verify", email=email, code=code)["status"] == "invalid_code"
        )
    assert browser.post("verify", email=email, code=wrong_code(stand.code(email))) == {
        "status": "wrong",
        "attempts": 4,
        "retryMs": 60000,
    }


@pytest.mark.parametrize(
    ("age", "status", "authenticated"),
    [(599_999, "verified", True), (600_000, "expired", False)],
)
def test_auth_05_06_millisecond_expiry(
    stand: Stand, email: str, age: int, status: str, authenticated: bool
) -> None:
    browser = stand.browser()
    assert browser.post("request", email=email)["status"] == "sent"
    stand.offset = age
    assert browser.post("verify", email=email, code=stand.code(email)) == {
        "status": status,
        "attempts": 5,
        "retryMs": 0,
    }
    assert browser.authenticated() is authenticated


def test_auth_04_14_exhausted_code_preserves_cooldown(stand: Stand, email: str) -> None:
    browser = stand.browser()
    assert browser.post("request", email=email)["status"] == "sent"
    code = stand.code(email)
    stand.offset = 30_000
    for remaining in range(4, -1, -1):
        assert (
            browser.post("verify", email=email, code=wrong_code(code))["attempts"]
            == remaining
        )
    assert browser.post("verify", email=email, code=code)["status"] == "exhausted"
    assert browser.post("request", email=email) == {
        "status": "exhausted",
        "attempts": 0,
        "retryMs": 30000,
    }
    stand.offset = 60_000
    assert browser.post("replace", email=email)["attempts"] == 5
    assert (
        browser.post("verify", email=email, code=stand.code(email))["status"]
        == "verified"
    )


def test_auth_07_concurrent_verification_and_independent_sessions(
    stand: Stand, email: str
) -> None:
    browsers = [stand.browser(), stand.browser()]
    assert browsers[0].post("request", email=email)["status"] == "sent"
    code = stand.code(email)
    assert browsers[1].post("request", email=email)["status"] == "active"

    def verify(browser: Browser) -> str | int:
        return browser.post("verify", email=email, code=code)["status"]

    with ThreadPoolExecutor(2) as pool:
        assert sorted(str(result) for result in pool.map(verify, browsers)) == [
            "used",
            "verified",
        ]
    assert sum(browser.authenticated() for browser in browsers) == 1
    anonymous = next(browser for browser in browsers if not browser.authenticated())
    stand.offset = 60_000
    login(stand, anonymous, email)
    assert all(browser.authenticated() for browser in browsers)


def test_auth_08_09_10_reuse_and_explicit_replacement(stand: Stand, email: str) -> None:
    first, second = stand.browser(), stand.browser()
    assert first.post("request", email=email)["status"] == "sent"
    code = stand.code(email)
    for remaining in (4, 3):
        assert (
            first.post("verify", email=email, code=wrong_code(code))["attempts"]
            == remaining
        )
    stand.offset = 20_000
    assert second.post("request", email=email) == {
        "status": "active",
        "attempts": 3,
        "retryMs": 40000,
    }
    stand.offset = 59_000
    assert second.post("replace", email=email)["retryMs"] == 1000
    stand.offset = 90_000
    assert second.post("request", email=email) == {
        "status": "active",
        "attempts": 3,
        "retryMs": 0,
    }
    assert len(stand.letters) == 1
    assert second.post("replace", email=email)["status"] == "sent"
    assert len(stand.letters) == 2
    assert first.post("verify", email=email, code=code)["status"] == "wrong"
    assert (
        second.post("verify", email=email, code=stand.code(email))["status"]
        == "verified"
    )


def test_auth_12_first_delivery_failure_allows_immediate_retry(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    stand.delivery = stand.fail_delivery
    assert browser.post("request", email=email) == {
        "status": "delivery_failed",
        "attempts": 0,
        "retryMs": 0,
    }
    assert not stand.letters
    login(stand, browser, email)
    assert len(stand.letters) == 1


def test_auth_13_replacement_revokes_before_smtp_finishes(
    stand: Stand, email: str
) -> None:
    replacing, verifying = stand.browser(), stand.browser()
    assert replacing.post("request", email=email)["status"] == "sent"
    old = stand.code(email)
    stand.offset = 60_000
    sending = Event()
    release = Event()

    def hold_and_fail() -> None:
        sending.set()
        assert release.wait(5)
        stand.fail_delivery()

    stand.delivery = hold_and_fail
    with ThreadPoolExecutor(2) as pool:
        ongoing = pool.submit(replacing.post, "replace", email=email)
        try:
            assert sending.wait(5)
            assert (
                pool.submit(verifying.post, "verify", email=email, code=old).result(2)[
                    "status"
                ]
                == "used"
            )
        finally:
            release.set()
        assert ongoing.result(5)["status"] == "delivery_failed"
    assert not verifying.authenticated()
    assert len(stand.letters) == 1
    assert replacing.post("replace", email=email)["status"] == "sent"
    assert (
        replacing.post("verify", email=email, code=stand.code(email))["status"]
        == "verified"
    )


def test_concurrent_requests_send_one_letter(stand: Stand, email: str) -> None:
    first, second = stand.browser(), stand.browser()

    def request(browser: Browser) -> str | int:
        return browser.post("request", email=email)["status"]

    with ThreadPoolExecutor(2) as pool:
        result = list(pool.map(request, [first, second]))
    assert result.count("sent") == 1
    assert result.count("wait") + result.count("active") == 1
    assert len(stand.letters) == 1


def test_origin_and_csrf_must_match(stand: Stand, email: str) -> None:
    browser = stand.browser()
    other = stand.browser()
    response = browser.client.post(
        "/api/access/request", json={"email": email}, headers=other.headers
    )
    assert response.status_code == 403
    response = browser.client.post(
        "/api/access/request",
        json={"email": email},
        headers={**browser.headers, "Origin": "https://unrelated.example"},
    )
    assert response.status_code == 403
    assert not stand.letters
    login(stand, browser, email)


def test_slow_mail_starts_cooldown_without_extending_code_lifetime(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()

    def delayed_delivery() -> None:
        stand.offset = 15_000

    stand.delivery = delayed_delivery
    assert browser.post("request", email=email)["retryMs"] == 60000
    stand.offset = 60_000
    assert browser.post("replace", email=email)["retryMs"] == 15000
    stand.offset = 600_000
    assert (
        browser.post("verify", email=email, code=stand.code(email))["status"]
        == "expired"
    )


def test_https_session_cookie_is_persistent_and_http_only(
    stand: Stand, email: str
) -> None:
    browser = stand.browser(secure=True)
    assert browser.post("request", email=email)["status"] == "sent"
    response = browser.client.post(
        "/api/access/verify",
        json={"email": email, "code": stand.code(email)},
        headers=browser.headers,
    )
    assert response.json()["status"] == "verified"
    cookie = response.headers["Set-Cookie"].lower()
    for part in (
        "unhabit_session=",
        "httponly",
        "samesite=lax",
        "secure",
        "max-age=34560000",
    ):
        assert part in cookie
    assert browser.authenticated()


def test_auth_10_replacement_at_exact_cooldown_boundary(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    assert browser.post("request", email=email)["status"] == "sent"
    (first_letter,) = stand.letters

    stand.offset = 59_000
    assert browser.post("replace", email=email) == {
        "status": "wait",
        "attempts": 5,
        "retryMs": 1000,
    }
    assert stand.letters == [first_letter]

    stand.offset = 60_000
    assert browser.post("replace", email=email) == {
        "status": "sent",
        "attempts": 5,
        "retryMs": 60000,
    }
    old, new = stand.letters
    assert old == first_letter
    assert new[0] == email
    assert new[1] != old[1]
    assert browser.post("verify", email=email, code=old[1])["status"] == "wrong"
    assert browser.post("verify", email=email, code=new[1])["status"] == "verified"


def test_send_rate_limit_is_shared_by_contexts_on_one_ip(
    stand: Stand, email: str
) -> None:
    ip = unique_ip()
    first, same_ip, other_ip = (
        stand.browser(ip=ip),
        stand.browser(ip=ip),
        stand.browser(),
    )
    assert first.post("request", email=email)["status"] == "sent"
    for _ in range(59):
        assert first.post("request", email=email)["status"] == "active"

    second_email = f"rate-{email}"
    assert same_ip.post("request", email=second_email) == {
        "status": "limited",
        "attempts": 0,
        "retryMs": 60000,
    }
    assert len(stand.letters) == 1
    assert other_ip.post("request", email=second_email)["status"] == "sent"

    stand.offset = 59_000
    assert same_ip.post("replace", email=email) == {
        "status": "limited",
        "attempts": 0,
        "retryMs": 1000,
    }
    stand.offset = 60_000
    assert same_ip.post("replace", email=email)["status"] == "sent"
    assert [recipient for recipient, _ in stand.letters] == [email, second_email, email]


def test_verify_rate_limit_applies_across_addresses_on_one_ip(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    for _ in range(200):
        assert browser.post("verify", email=email, code="000000")["status"] == "expired"
    second_email = f"verify-{email}"
    assert browser.post("verify", email=second_email, code="000000") == {
        "status": "limited",
        "attempts": 0,
        "retryMs": 60000,
    }
    stand.offset = 60_000
    assert (
        browser.post("verify", email=second_email, code="000000")["status"] == "expired"
    )
