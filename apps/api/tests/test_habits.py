from concurrent.futures import ThreadPoolExecutor
from time import monotonic, sleep
from typing import cast
from uuid import uuid4

from conftest import Browser, Stand
from httpx import Response
from sqlalchemy import create_engine, text

from unhabit.access.http import SESSION_COOKIE

TODAY = "/api/today?timezone=Pacific/Auckland"
CREATE = "/api/habits?timezone=Pacific/Auckland"


def sign_in(stand: Stand, browser: Browser, email: str) -> None:
    result = browser.post("request", email=email)
    if result["status"] == "used":
        stand.offset += int(result["retryMs"])
        result = browser.post("request", email=email)
    assert result["status"] == "sent"
    assert (
        browser.post("verify", email=email, code=stand.code(email))["status"]
        == "verified"
    )


def habit(name: str = "Сон") -> dict[str, str]:
    return dict(operationId=str(uuid4()), name=name, definition="Экран", plan="Книга")


def create(browser: Browser, data: dict[str, str]) -> Response:
    return cast(
        Response, browser.client.post(CREATE, json=data, headers=browser.headers)
    )


def test_persistent_plans_have_full_text_and_are_scoped_by_owner(
    stand: Stand, email: str
) -> None:
    first, second = stand.browser(), stand.browser()
    assert first.client.get(TODAY).status_code == 401
    assert create(first, habit()).status_code == 401
    sign_in(stand, first, email)
    assert first.client.get("/api/session").json()["email"] == email
    assert first.client.get(TODAY).json() == {"habits": [], "today": "2026-12-17"}
    data = habit("   " + "с" * 50 + "  ")
    data.update(definition="  " + "э" * 200, plan=" к" + "и" * 299 + "  ")
    created = create(first, data)
    assert created.status_code == 200
    plan = created.json()["habits"][0]
    assert plan == {
        "id": plan["id"],
        "name": "с" * 50,
        "definition": "э" * 200,
        "plan": "к" + "и" * 299,
        "startDate": "2026-12-17",
        "markedToday": False,
    }
    sign_in(stand, second, f"other-{email}")
    assert second.client.get(TODAY).json()["habits"] == []
    assert create(second, data).json()["habits"][0]["id"] != plan["id"]
    assert first.client.get(TODAY).json()["habits"] == [plan]


def test_empty_and_overlong_values_report_all_fields(stand: Stand, email: str) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    for name, definition, plan in [
        (" ", "\t", ""),
        ("х" * 51, "э" * 201, "к" * 301),
    ]:
        response = create(browser, habit(name) | dict(definition=definition, plan=plan))
        assert response.status_code == 422
        assert {error["loc"][-1] for error in response.json()["detail"]} == {
            "name",
            "definition",
            "plan",
        }
    assert browser.client.get(TODAY).json()["habits"] == []
    assert browser.client.get("/api/today?timezone=Invalid/Timezone").status_code == 422


def test_replay_at_limit_updates_same_plan_without_moving_it(
    stand: Stand, email: str
) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    assert create(browser, habit("Первая")).status_code == 200
    assert create(browser, habit("Вторая")).status_code == 200
    data = habit()
    original = create(browser, data).json()["habits"]
    stand.offset = 86_400_000
    replayed = create(browser, data).json()
    assert replayed["status"] == "created"
    assert replayed["habits"] == original
    changed = create(
        browser, data | dict(name="Отдых", definition="Новости", plan="Чай")
    )
    assert changed.status_code == 200
    assert changed.json()["habits"] == [
        *original[:2],
        original[2] | dict(name="Отдых", definition="Новости", plan="Чай"),
    ]
    assert create(browser, habit("Четвёртая")).json() == {
        "status": "limit",
        "habits": changed.json()["habits"],
        "today": "2026-12-18",
    }


def test_postgresql_serializes_two_requests_for_third_position(
    stand: Stand, email: str
) -> None:
    first, second = stand.browser(), stand.browser()
    sign_in(stand, first, email)
    sign_in(stand, second, email)
    for name in ("Первая", "Вторая"):
        assert create(first, habit(name)).json()["status"] == "created"
    competitors = ((first, "Третья"), (second, "Конкурент"))
    engine = create_engine(stand.database_url)
    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            with engine.begin() as locker, engine.connect() as observer:
                owner = locker.scalar(
                    text("SELECT id FROM users WHERE email = :email FOR UPDATE"),
                    {"email": email},
                )
                assert owner is not None
                attempts = [
                    pool.submit(create, browser, habit(name))
                    for browser, name in competitors
                ]
                deadline = monotonic() + 10
                while monotonic() < deadline:
                    observer.execute(text("SELECT pg_stat_clear_snapshot()"))
                    waiting = observer.scalar(
                        text("""
                        SELECT count(*) FROM pg_stat_activity
                        WHERE datname = current_database()
                          AND query LIKE 'SELECT users.id%FOR UPDATE%'
                          AND cardinality(pg_blocking_pids(pid)) > 0
                    """)
                    )
                    if waiting == 2:
                        break
                    sleep(0.01)
                else:
                    raise AssertionError(
                        "Both real requests must wait on the owner lock"
                    )
            responses = [attempt.result(timeout=10) for attempt in attempts]
        assert [response.status_code for response in responses] == [200, 200]
        results = [response.json() for response in responses]
        statuses = [result["status"] for result in results]
        assert sorted(statuses) == ["created", "limit"]
        winner = competitors[statuses.index("created")][1]
        assert results[0]["habits"] == results[1]["habits"]
        assert [plan["name"] for plan in results[0]["habits"]] == [
            "Первая",
            "Вторая",
            winner,
        ]
        with engine.connect() as db:
            rows = db.execute(
                text(
                    "SELECT name, position FROM habits WHERE user_id = :owner ORDER BY position"
                ),
                {"owner": owner},
            ).all()
        assert len(rows) == 3
        assert rows == [("Первая", 1), ("Вторая", 2), (winner, 3)]
    finally:
        engine.dispose()


def test_logout_revokes_only_current_session_and_fresh_login_reads_plans(
    stand: Stand, email: str
) -> None:
    first, second, clean = stand.browser(), stand.browser(), stand.browser()
    sign_in(stand, first, email)
    sign_in(stand, second, email)
    plans = create(first, habit()).json()["habits"]
    token = first.client.cookies.get(SESSION_COOKIE)
    assert token is not None
    assert first.client.post("/api/session/logout").status_code == 403
    assert (
        first.client.post("/api/session/logout", headers=first.headers).status_code
        == 204
    )
    assert first.client.cookies.get(SESSION_COOKIE) is None
    first.client.cookies.set(SESSION_COOKIE, token)
    assert first.client.get("/api/session").json()["email"] is None
    assert first.client.get(TODAY).status_code == 401
    stand.offset = 31 * 86_400_000
    assert second.authenticated()
    assert second.client.get(TODAY).json()["habits"] == plans
    sign_in(stand, clean, email)
    assert clean.client.get(TODAY).json()["habits"] == plans


def test_server_session_remains_valid_after_one_year(stand: Stand, email: str) -> None:
    browser = stand.browser()
    sign_in(stand, browser, email)
    plans = create(browser, habit()).json()["habits"]
    session = browser.client.cookies.get(SESSION_COOKIE)
    assert session is not None

    stand.offset = 365 * 86_400_000
    response = browser.client.get("/api/session")
    assert response.status_code == 200
    assert response.json()["authenticated"] is True
    assert response.json()["email"] == email
    assert browser.client.cookies.get(SESSION_COOKIE) == session
    assert browser.client.get(TODAY).json() == {
        "habits": plans,
        "today": "2027-12-17",
    }
