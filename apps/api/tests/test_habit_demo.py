import pytest
from conftest import Stand
from test_habits import TODAY, create, habit, sign_in


def test_demo_failure_is_owner_specific_and_waits_for_valid_operation(
    stand: Stand, email: str
) -> None:
    first = stand.browser(mode="dev")
    other = stand.browser(mode="dev")
    ordinary = stand.browser()
    sign_in(stand, first, email)
    sign_in(stand, other, f"other-{email}")
    sign_in(stand, ordinary, f"ordinary-{email}")
    assert (
        first.client.post("/api/demo/reject-create", headers=first.headers).status_code
        == 204
    )
    assert first.client.get("/api/demo/habit-failure").json()["operation"] == "create"
    assert create(first, habit(" ")).status_code == 422
    assert first.client.get(TODAY).status_code == 200
    assert create(other, habit()).status_code == 200
    assert create(ordinary, habit()).status_code == 200
    assert first.client.get("/api/demo/habit-failure").json()["operation"] == "create"
    data = habit()
    assert create(first, data).status_code == 503
    assert first.client.get(TODAY).json()["habits"] == []
    assert create(first, data).status_code == 200
    assert first.client.get("/api/demo/habit-failure").json()["operation"] is None
    assert (
        first.client.post("/api/demo/reject-list", headers=first.headers).status_code
        == 204
    )
    assert other.client.get(TODAY).status_code == 200
    assert first.client.get(TODAY).status_code == 503
    assert len(first.client.get(TODAY).json()["habits"]) == 1
    assert first.client.get("/api/demo/habit-failure").json()["operation"] is None


def test_demo_samples_switch_accounts_and_leave_previous_data_untouched(
    stand: Stand, email: str
) -> None:
    first, other = stand.browser(mode="dev"), stand.browser(mode="dev")
    assert (
        first.client.post(
            "/api/demo/scenario",
            headers=first.headers,
            json={"scenario": "three", "timezone": "Pacific/Auckland"},
        ).status_code
        == 204
    )
    old_email = first.client.get("/api/session").json()["email"]
    samples = first.client.get(TODAY).json()["habits"]
    assert [sample["startDate"] for sample in samples] == [
        "2026-12-09",
        "2026-12-05",
        "2026-12-17",
    ]
    assert (
        other.client.post(
            "/api/demo/scenario", headers=other.headers, json={"scenario": "one"}
        ).status_code
        == 204
    )
    one = other.client.get(TODAY).json()["habits"]
    assert len(one) == 1
    assert one[0]["id"] != samples[0]["id"]
    assert first.client.get(TODAY).json()["habits"] == samples
    new_user = first.client.post("/api/demo/new-user", headers=first.headers)
    assert new_user.status_code == 200
    assert not first.authenticated()
    new_email = new_user.json()["email"]
    assert new_email != old_email
    sign_in(stand, first, new_email)
    assert first.client.get(TODAY).json()["habits"] == []
    assert (
        first.client.post("/api/session/logout", headers=first.headers).status_code
        == 204
    )
    sign_in(stand, first, old_email)
    assert first.client.get(TODAY).json()["habits"] == samples


def test_dev_commands_cannot_change_existing_ordinary_account(
    stand: Stand, email: str
) -> None:
    ordinary, dev = stand.browser(), stand.browser(mode="dev")
    sign_in(stand, ordinary, email)
    sign_in(stand, dev, email)
    plans = create(dev, habit()).json()["habits"]
    for command in ["reject-create", "reject-list", "new-user", "scenario"]:
        assert (
            dev.client.post(
                f"/api/demo/{command}", headers=dev.headers, json={"scenario": "three"}
            ).status_code
            == 403
        )
    assert dev.client.get("/api/demo/habit-failure").status_code == 403
    assert dev.client.get(TODAY).json()["habits"] == plans
    assert ordinary.client.get(TODAY).json()["habits"] == plans


@pytest.mark.parametrize(
    "mode,enabled", [("prod", True), ("prod", False), ("dev", False)]
)
def test_habit_panel_routes_absent_in_working_modes(
    stand: Stand, email: str, mode: str, enabled: bool
) -> None:
    browser = stand.browser(mode=mode, enabled=enabled)
    sign_in(stand, browser, email)
    for command in [
        "reject-send",
        "reject-create",
        "reject-list",
        "new-user",
        "scenario",
    ]:
        assert (
            browser.client.post(
                f"/api/demo/{command}",
                headers=browser.headers,
                json={"scenario": "one"},
            ).status_code
            == 404
        )
    assert browser.client.get("/api/demo/habit-failure").status_code == 404
    assert create(browser, habit()).status_code == 200
