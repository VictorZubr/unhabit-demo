from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import cast
from uuid import uuid4

import pytest
from conftest import Browser, Stand
from httpx import Response
from sqlalchemy import create_engine, text
from test_habits import create, habit, sign_in


def payload(
    habit_id: str, pressed: datetime, timezone: str = "Pacific/Auckland"
) -> dict[str, str]:
    return dict(
        habitId=habit_id,
        operationId=str(uuid4()),
        pressedAt=pressed.isoformat(),
        timezone=timezone,
    )


def write(browser: Browser, body: dict[str, str]) -> Response:
    return cast(
        Response,
        browser.client.post("/api/episodes", headers=browser.headers, json=body),
    )


def marked(browser: Browser, timezone: str = "Pacific/Auckland") -> list[bool]:
    result = browser.client.get("/api/today", params={"timezone": timezone})
    return [plan["markedToday"] for plan in result.json()["habits"]]


def read_pending(browser: Browser, pairs: list[dict[str, str]]) -> Response:
    result = browser.client.post(
        "/api/today",
        json={"timezone": "Pacific/Auckland", "pendingOperations": pairs},
        headers=browser.headers,
    )
    return cast(Response, result)


@pytest.mark.parametrize(
    "delta,expected", [(-30001, 422), (-30000, 204), (2000, 204), (2001, 422)]
)
def test_inclusive_received_window(
    stand: Stand, email: str, delta: int, expected: int
) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    plan = create(browser, habit()).json()["habits"][0]
    press = stand.clock() + timedelta(milliseconds=delta)
    assert write(browser, payload(plan["id"], press)).status_code == expected
    assert marked(browser) == [expected == 204]


def test_received_after_midnight_uses_only_original_timezone(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    plan = create(browser, habit()).json()["habits"][0]
    stand.start = datetime.fromisoformat("2026-12-17T20:59:57+00:00")
    press = stand.clock()
    stand.offset = 10001
    body = payload(plan["id"], press, "Europe/Moscow")
    assert write(browser, body).status_code == 204
    assert marked(browser, "Europe/Moscow") == [False]
    assert marked(browser, "Atlantic/Azores") == [True]
    assert marked(browser, "Asia/Tbilisi") == [False]


def test_rejects_unknown_zone_unzoned_press_and_date_before_start(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    plan = create(browser, habit()).json()["habits"][0]
    body = payload(plan["id"], stand.clock())
    assert write(browser, body | {"timezone": "Invalid/Zone"}).status_code == 422
    assert (
        write(browser, body | {"pressedAt": "2026-12-16T12:00:00"}).status_code == 422
    )
    assert write(browser, body | {"timezone": "UTC"}).status_code == 422
    assert marked(browser) == [False]


def test_repeat_and_pending_exclusion_use_both_ids_and_owner(
    stand: Stand, email: str
) -> None:
    first, other, same = stand.browser(), stand.browser(), stand.browser()
    sign_in(stand, first, email)
    sign_in(stand, other, f"other-{email}")
    sign_in(stand, same, email)
    habit_id = create(first, habit()).json()["habits"][0]["id"]
    neighbor = create(first, habit()).json()["habits"][1]["id"]
    foreign = create(other, habit()).json()["habits"][0]["id"]
    body = payload(habit_id, stand.clock())
    pair = {key: body[key] for key in ("habitId", "operationId")}
    assert write(other, body).status_code == 404
    assert write(first, body).status_code == 204
    assert write(first, payload(habit_id, stand.clock())).status_code == 204
    assert marked(first) == [True, False]
    assert marked(same) == [True, False]
    assert marked(other) == [False]
    assert read_pending(first, [pair]).json()["habits"][0]["markedToday"] is False
    for wrong in [
        pair | {"habitId": neighbor},
        pair | {"habitId": foreign},
        pair | {"operationId": str(uuid4())},
    ]:
        assert read_pending(first, [wrong]).json()["habits"][0]["markedToday"] is True
    assert read_pending(other, [pair]).json()["habits"][0]["markedToday"] is False
    assert read_pending(first, [pair, pair]).status_code == 422
    excess = [dict(habitId=str(uuid4()), operationId=str(uuid4())) for _ in range(4)]
    assert read_pending(first, excess).status_code == 422
    assert read_pending(first, [pair]).headers["Cache-Control"] == "no-store"
    engine = create_engine(stand.database_url)
    try:
        with engine.connect() as db:
            rows = db.execute(
                text(
                    "SELECT operation_id, pressed_at FROM episodes WHERE habit_id=:id"
                ),
                {"id": habit_id},
            ).all()
        assert len(rows) == 1
        assert str(rows[0][0]) == body["operationId"]
        assert rows[0][1] == stand.clock()
    finally:
        engine.dispose()


def test_concurrent_repeats_store_one_episode_and_first_operation(
    stand: Stand, email: str
) -> None:
    first, second = stand.browser(), stand.browser()
    sign_in(stand, first, email)
    sign_in(stand, second, email)
    habit_id = create(first, habit()).json()["habits"][0]["id"]
    one = payload(habit_id, stand.clock())
    two = payload(habit_id, stand.clock())
    with ThreadPoolExecutor(max_workers=2) as pool:
        a = pool.submit(write, first, one)
        b = pool.submit(write, second, two)
        assert [a.result(timeout=10).status_code, b.result(timeout=10).status_code] == [
            204,
            204,
        ]
    engine = create_engine(stand.database_url)
    try:
        with engine.connect() as db:
            rows = (
                db.execute(
                    text("SELECT operation_id FROM episodes WHERE habit_id=:id"),
                    {"id": habit_id},
                )
                .scalars()
                .all()
            )
        assert len(rows) == 1
        assert str(rows[0]) in [one["operationId"], two["operationId"]]
    finally:
        engine.dispose()
