from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import pytest
from conftest import Stand, unique_ip
from test_access import login


@pytest.mark.parametrize("mode,enabled", [("prod", True), ("dev", False)])
def test_demo_route_absent_when_disabled(
    stand: Stand, mode: str, enabled: bool
) -> None:
    browser = stand.browser(mode=mode, enabled=enabled)
    assert (
        "/api/demo/reject-send"
        not in browser.client.get("/openapi.json").json()["paths"]
    )
    assert browser.reject_send() == 404


def test_demo_01_15_browser_context_and_one_failure(stand: Stand, email: str) -> None:
    first, second = stand.browser(mode="dev"), stand.browser(mode="dev")
    assert first.reject_send() == 204
    assert first.post("request", email="user@")["status"] == "invalid_email"
    other_email = f"parallel-{uuid4()}@example.com"
    login(stand, second, other_email)
    assert first.post("request", email=email)["status"] == "delivery_failed"
    assert [recipient for recipient, _ in stand.letters] == [other_email]
    login(stand, first, email)
    assert first.reject_send() == 204
    assert second.reject_send() == 204


def test_demo_04_ordinary_user_neither_consumes_nor_arms_demo_failure(
    stand: Stand, email: str
) -> None:
    login(stand, stand.browser(), email)
    stand.offset = 60_000
    dev = stand.browser(mode="dev")
    assert dev.reject_send() == 204
    login(stand, dev, email)
    assert dev.reject_send() == 403

    test_email = f"demo-{uuid4()}@example.com"
    assert dev.post("request", email=test_email)["status"] == "sent"


def test_demo_04_concurrent_sends_isolate_failure_by_browser(
    stand: Stand, email: str
) -> None:
    ip = unique_ip()
    armed, other = stand.browser(mode="dev", ip=ip), stand.browser(mode="dev", ip=ip)
    assert armed.reject_send() == 204
    other_email = f"concurrent-{email}"
    delivering = Event()
    release = Event()

    def hold_delivery() -> None:
        delivering.set()
        assert release.wait(5)

    stand.delivery = hold_delivery
    with ThreadPoolExecutor(2) as pool:
        unrelated = pool.submit(other.post, "request", email=other_email)
        try:
            assert delivering.wait(5)
            rejected = pool.submit(armed.post, "request", email=email)
            assert rejected.result(3)["status"] == "delivery_failed"
        finally:
            release.set()
        assert unrelated.result(5)["status"] == "sent"

    assert [recipient for recipient, _ in stand.letters] == [other_email]
    stand.delivery = None
    assert armed.post("request", email=email)["status"] == "sent"
    assert [recipient for recipient, _ in stand.letters] == [other_email, email]
