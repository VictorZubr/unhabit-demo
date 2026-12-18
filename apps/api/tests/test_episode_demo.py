from datetime import datetime
from typing import cast

import pytest
from conftest import Browser, Stand
from httpx import Response
from test_episodes import marked, payload, write
from test_habits import create, habit, sign_in


def clock(browser: Browser) -> dict[str, str | bool]:
    response = browser.client.get("/api/demo/clock")
    assert response.status_code == 200
    return cast(dict[str, str | bool], response.json())


def command(browser: Browser, action: str, seconds: int | None = None) -> Response:
    response = browser.client.post(
        "/api/demo/clock",
        json=dict(action=action, seconds=seconds),
        headers=browser.headers,
    )
    return cast(Response, response)


def test_paused_clock_and_steps_are_owner_scoped(stand: Stand, email: str) -> None:
    browser, other = stand.browser(mode="dev"), stand.browser(mode="dev")
    sign_in(stand, browser, email)
    sign_in(stand, other, f"other-{email}")
    habit_id = create(browser, habit()).json()["habits"][0]["id"]
    pressed = stand.clock()
    paused = command(browser, "pause").json()
    assert paused["paused"] is True
    assert command(browser, "step", 10).status_code == 200
    stand.offset += 11000
    assert (
        datetime.fromisoformat(str(clock(browser)["now"])).timestamp()
        == pressed.timestamp() + 10
    )
    assert clock(other)["paused"] is False
    assert datetime.fromisoformat(str(clock(other)["now"])) == stand.clock()
    assert command(browser, "step", 1).status_code == 200
    assert write(browser, payload(habit_id, pressed)).status_code == 204
    assert marked(browser) == [True]
    assert command(browser, "resume").json()["paused"] is False
    stand.offset += 2000
    assert (
        datetime.fromisoformat(str(clock(browser)["now"])).timestamp()
        == pressed.timestamp() + 13
    )


def test_episode_refusal_consumed_only_on_valid_write(stand: Stand, email: str) -> None:
    browser = stand.browser(mode="dev")
    sign_in(stand, browser, email)
    habit_id = create(browser, habit()).json()["habits"][0]["id"]
    assert (
        browser.client.post(
            "/api/demo/reject-episode", headers=browser.headers
        ).status_code
        == 204
    )
    assert (
        write(browser, payload(habit_id, stand.clock(), "Invalid/Zone")).status_code
        == 422
    )
    assert (
        browser.client.get("/api/demo/habit-failure").json()["operation"] == "episode"
    )
    assert write(browser, payload(habit_id, stand.clock())).status_code == 503
    assert marked(browser) == [False]
    assert browser.client.get("/api/demo/habit-failure").json()["operation"] is None
    assert write(browser, payload(habit_id, stand.clock())).status_code == 204
    assert marked(browser) == [True]


@pytest.mark.parametrize(
    "mode,enabled", [("prod", True), ("prod", False), ("dev", False)]
)
def test_clock_and_refusal_routes_absent_without_panel(
    stand: Stand, email: str, mode: str, enabled: bool
) -> None:
    browser = stand.browser(mode=mode, enabled=enabled)
    sign_in(stand, browser, email)
    assert browser.client.get("/api/demo/clock").status_code == 404
    assert command(browser, "pause").status_code == 404
    assert (
        browser.client.post(
            "/api/demo/reject-episode", headers=browser.headers
        ).status_code
        == 404
    )


def test_ordinary_and_anonymous_accounts_cannot_manage_clock(
    stand: Stand, email: str
) -> None:
    ordinary, dev = stand.browser(), stand.browser(mode="dev")
    assert dev.client.get("/api/demo/clock").status_code == 403
    assert command(dev, "pause").status_code == 403
    sign_in(stand, ordinary, email)
    sign_in(stand, dev, email)
    assert dev.client.get("/api/demo/clock").status_code == 403
    assert command(dev, "pause").status_code == 403
    assert (
        dev.client.post("/api/demo/reject-episode", headers=dev.headers).status_code
        == 403
    )
