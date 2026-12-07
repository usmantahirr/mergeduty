"""API acceptance: roles (AC-4, AC-5, D-4), the demo story (DEMO.md) and audit (D-6)."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mergeduty.config import Settings
from mergeduty.main import create_app


def H(role: str, user: str | None = None) -> dict[str, str]:
    h = {"X-MergeDuty-Role": role}
    if user:
        h["X-MergeDuty-User"] = user
    return h


MAX, DEE, ELI, ADMIN = H("manager", "max"), H("engineer", "dee"), H("engineer", "eli"), H("admin", "max")
VIEW = H("engineer", "ada")  # any engineer reads everything


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    app = create_app(Settings(state_file=tmp_path / "state.json", web_dir=tmp_path / "none"))
    with TestClient(app) as c:
        yield c


def test_d1_no_role_is_401(client: TestClient) -> None:
    assert client.get("/api/today").status_code == 401


def test_demo_step1_today(client: TestClient) -> None:
    t = client.get("/api/today", headers=VIEW).json()
    assert t["today"]["master"]["id"] == "dee" and t["today"]["secondary"]["id"] == "eli"
    assert [p["id"] for p in t["out_today"]] == ["gus"]
    q = client.get("/api/queue", headers=VIEW).json()["items"]
    assert len(q) == 5
    assert {i["ref"] for i in q if i["flagged"]} >= {"!919", "!624", "!918"}
    assert all(i["assignee"]["id"] == "dee" for i in q)


def test_demo_step2_morning_dm_channel_and_email(client: TestClient) -> None:
    s = client.get("/api/slack?person=dee", headers=VIEW).json()
    morning = [m for m in s["dms"] if m["kind"] == "morning_master"]
    assert morning and "Needs attention first:" in morning[0]["lines"]
    assert any(m["kind"] == "morning" for m in s["channel"])
    assert s["emails"]


def test_demo_step4_request_info_comments_and_coaches(client: TestClient) -> None:
    r = client.post("/api/mrs/messaging-919/request-info", json={"note": ""}, headers=DEE)
    assert r.status_code == 200, r.text
    mr = client.get("/api/mrs/messaging-919", headers=DEE).json()
    assert mr["comments"] and "@pia" in mr["comments"][0]["body"]
    assert any(m["kind"] == "info_requested" for m in client.get("/api/slack?person=pia", headers=VIEW).json()["dms"])


def test_demo_step5_burst_overflow_goes_to_secondary(client: TestClient) -> None:
    r = client.post("/api/demo/inject", json={"scenario": "burst", "count": 9}, headers=MAX)
    assert r.status_code == 200, r.text
    q = client.get("/api/queue", headers=VIEW).json()["items"]
    by = {}
    for i in q:
        by[i["assignee"]["id"]] = by.get(i["assignee"]["id"], 0) + 1
    assert by["dee"] == 8 and by["eli"] == 6
    eli_dms = client.get("/api/slack?person=eli", headers=VIEW).json()["dms"]
    assert any(m["kind"] == "new_mr_batch" for m in eli_dms)  # one batched DM (N-5)


def test_demo_step6_handover(client: TestClient) -> None:
    r = client.post("/api/rotation/handover", json={}, headers=DEE)
    assert r.status_code == 200, r.text
    t = client.get("/api/today", headers=VIEW).json()["today"]
    assert t["master"]["id"] == "eli" and t["secondary"]["id"] == "fay"
    rows = client.get("/api/audit", headers=MAX).json()["rows"]
    assert rows[0]["action"] == "rotation.handover"


def test_rot5_engineer_cannot_hand_over_someone_elses_day(client: TestClient) -> None:
    assert client.post("/api/rotation/handover", json={}, headers=ELI).status_code == 403


def test_d6_reassign_writes_audit_and_notifies(client: TestClient) -> None:
    r = client.post("/api/rotation/reassign", json={"date": "2026-12-10", "master": "bo", "secondary": None},
                    headers=MAX).json()
    assert "bo" in [n.lower() for n in r["notify"]] or "Bo" in r["notify"]
    assert r["undo_token"]
    days = client.get("/api/rotation/days?start=2026-12-10&end=2026-12-10", headers=VIEW).json()["days"]
    assert days[0]["master"]["id"] == "bo" and days[0]["pinned"]
    assert client.get("/api/audit", headers=MAX).json()["rows"][0]["action"] == "rotation.reassign"


def test_preview_changes_nothing(client: TestClient) -> None:
    r = client.post("/api/rotation/reassign", json={"date": "2026-12-10", "master": "bo", "secondary": None,
                                                     "preview": True}, headers=MAX).json()
    assert r["preview"] and r["notify"]
    days = client.get("/api/rotation/days?start=2026-12-10&end=2026-12-10", headers=VIEW).json()["days"]
    assert days[0]["master"]["id"] != "bo"


def test_undo_restores(client: TestClient) -> None:
    r = client.post("/api/rotation/handover", json={}, headers=DEE).json()
    assert client.post(f"/api/undo/{r['undo_token']}", headers=DEE).status_code == 200
    assert client.get("/api/today", headers=VIEW).json()["today"]["master"]["id"] == "dee"


def test_d4_engineer_cannot_edit_pool(client: TestClient) -> None:
    order = ["bo", "ada", "cy", "dee", "eli", "fay", "gus", "hal", "ivy"]
    assert client.post("/api/pool/order", json={"order": order}, headers=DEE).status_code == 403
    assert client.post("/api/pool/order", json={"order": order}, headers=MAX).status_code == 200


def test_ac4_three_roles(client: TestClient) -> None:
    # Engineers read the work but not manager pages.
    assert client.get("/api/insights", headers=DEE).status_code == 200
    assert client.get("/api/team-overview", headers=DEE).status_code == 403
    assert client.get("/api/audit", headers=DEE).status_code == 403
    # Admins only manage managers.
    assert client.get("/api/settings", headers=ADMIN).status_code == 403
    assert client.get("/api/managers", headers=ADMIN).status_code == 200
    assert client.post("/api/pool/order", json={"order": []}, headers=ADMIN).status_code == 403
    # Unknown or removed roles are refused.
    assert client.get("/api/today", headers=H("viewer")).status_code == 401
    assert client.get("/api/today", headers=H("team_lead")).status_code == 401


def test_ac5_per_person_numbers_for_managers_only(client: TestClient) -> None:
    assert client.get("/api/insights", headers=DEE).json()["load"] is None
    assert client.get("/api/insights", headers=MAX).json()["load"] is not None


def test_admin_adds_and_removes_managers(client: TestClient) -> None:
    assert client.put("/api/managers/bo", json={"active": True}, headers=DEE).status_code == 403
    assert client.put("/api/managers/bo", json={"active": True}, headers=ADMIN).status_code == 200
    assert "bo" in [p["id"] for p in client.get("/api/managers", headers=ADMIN).json()["managers"]]
    assert client.put("/api/managers/bo", json={"active": False}, headers=ADMIN).status_code == 200
    assert client.put("/api/managers/max", json={"active": False}, headers=ADMIN).status_code == 400  # last one
    assert client.get("/api/audit", headers=MAX).json()["rows"][0]["action"] == "people.manager"


def test_engineer_edits_only_own_profile(client: TestClient) -> None:
    assert client.patch("/api/people/bo", json={"display_name": "B"}, headers=DEE).status_code == 403
    assert client.patch("/api/people/dee", json={"display_name": "Dee T."}, headers=DEE).status_code == 200


def test_rk5_critical_needs_the_tick(client: TestClient) -> None:
    client.patch("/api/settings", json={"risk": {"protected_types": ["aws_sqs_queue"], "stateful_types": []}},
                 headers=MAX)
    assert client.post("/api/mrs/messaging-919/record-approval", json={}, headers=DEE).status_code == 422
    r = client.post("/api/mrs/messaging-919/record-approval", json={"checked_dependents": True}, headers=DEE)
    assert r.status_code == 200


def test_r1_bad_token_saves_nothing(client: TestClient) -> None:
    body = {"id": "storage", "project_path": "infra/storage-terraform", "token_ref": "env:BAD_TOKEN"}
    r = client.post("/api/repos", json=body, headers=MAX)
    assert r.status_code == 400 and "Cannot read project" in r.json()["detail"]
    assert len(client.get("/api/repos", headers=MAX).json()["repos"]) == 2


def test_p1_git_username_required(client: TestClient) -> None:
    assert client.patch("/api/people/bo", json={"git_username": ""}, headers=MAX).status_code == 400


def test_p6_removing_keeps_past_days(client: TestClient) -> None:
    before = client.get("/api/rotation/days?start=2026-11-09&end=2026-12-04", headers=VIEW).json()["days"]
    assert client.post("/api/people/cy/remove-from-pool", json={}, headers=MAX).status_code == 200
    after = client.get("/api/rotation/days?start=2026-11-09&end=2026-12-04", headers=VIEW).json()["days"]
    assert before == after


def test_engineer_marks_only_self_out(client: TestClient) -> None:
    body = {"person": "bo", "start": "2026-12-08", "end": "2026-12-08"}
    assert client.post("/api/rotation/mark-out", json=body, headers=DEE).status_code == 403
    body["person"] = "dee"
    assert client.post("/api/rotation/mark-out", json=body, headers=DEE).status_code == 200


def test_clock_next_morning_runs_daily(client: TestClient) -> None:
    r = client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    assert r.status_code == 200 and "1 morning run" in r.json()["message"]
    t = client.get("/api/today", headers=VIEW).json()
    assert t["today"]["master"]["id"] == "eli"


def test_slack_im_out_button_hands_over(client: TestClient) -> None:
    dms = client.get("/api/slack?person=dee", headers=VIEW).json()["dms"]
    m = next(m for m in dms if m["kind"] == "morning_master")
    r = client.post("/api/slack/actions", json={"message_id": m["id"], "action": "handover", "person": "dee"},
                    headers=VIEW)
    assert r.status_code == 200, r.text
    assert client.get("/api/today", headers=VIEW).json()["today"]["master"]["id"] == "eli"


def test_reset(client: TestClient) -> None:
    client.post("/api/rotation/handover", json={}, headers=DEE)
    assert client.post("/api/demo/reset", headers=MAX).status_code == 200
    assert client.get("/api/today", headers=VIEW).json()["today"]["master"]["id"] == "dee"


def test_a8_no_approve_or_status_calls_in_code() -> None:
    src = Path(__file__).resolve().parents[1] / "src"
    text = "\n".join(p.read_text() for p in src.rglob("*.py"))
    for forbidden in ("approval_rules", "/approve\"", "statuses/", "commit_status"):
        assert forbidden not in text


def test_rot6_swap_two_days(client: TestClient) -> None:
    before = {d["date"]: d["master"]["id"] for d in client.get(
        "/api/rotation/days?start=2026-12-08&end=2026-12-11", headers=VIEW).json()["days"] if d["master"]}
    r = client.post("/api/rotation/swap", json={"a": "2026-12-08", "b": "2026-12-11"}, headers=MAX)
    assert r.status_code == 200, r.text
    after = {d["date"]: d for d in client.get("/api/rotation/days?start=2026-12-08&end=2026-12-11",
                                               headers=VIEW).json()["days"]}
    assert after["2026-12-08"]["master"]["id"] == before["2026-12-11"]
    assert after["2026-12-11"]["master"]["id"] == before["2026-12-08"]
    assert after["2026-12-08"]["pinned"] and after["2026-12-11"]["pinned"]


def test_why_it_matters_uses_only_rule_and_bot_finding_on_same_file(client: TestClient) -> None:
    watch = client.get("/api/team-overview", headers=MAX).json()["watch"]
    assert watch
    for w in watch:
        assert w["why"].split(".")[0].split(";")[0] in w["why"]
        assert "Claude review" not in w["why"] or w["bot_finding_path"]


def test_mi1_team_overview_three_tiles_and_teams_from_groups(client: TestClient) -> None:
    d = client.get("/api/team-overview", headers=MAX).json()
    assert [t["key"] for t in d["tiles"]] == ["undeclared", "protected", "open"]
    assert {t["team"] for t in d["teams"]} == {"Payments", "Partners", "Identity", "Billing", "Support"}
    assert d["load"]["rows"]


def test_mi2_manager_toggles_monday_digest(client: TestClient) -> None:
    assert client.put("/api/settings/digest", json={"active": False}, headers=DEE).status_code == 403
    assert client.put("/api/settings/digest", json={"active": False}, headers=MAX).status_code == 200
    assert client.get("/api/settings", headers=MAX).json()["rotation"]["monday_digest"] is False


def test_author_team_sources_and_manual_override(client: TestClient) -> None:
    a = {r["person"]["id"]: r for r in client.get("/api/people/authors", headers=MAX).json()["authors"]}
    assert a["kai"]["team"] == "Payments" and a["kai"]["source"] == "GitLab group"
    assert a["wes"]["source"] == "manual"
    assert client.put("/api/people/kai/team", json={"team": "Billing"}, headers=DEE).status_code == 403
    assert client.put("/api/people/kai/team", json={"team": "Billing"}, headers=MAX).status_code == 200
    a = {r["person"]["id"]: r for r in client.get("/api/people/authors", headers=MAX).json()["authors"]}
    assert a["kai"]["team"] == "Billing" and a["kai"]["source"] == "manual"


def test_people_problems_say_cant_read_calendar(client: TestClient) -> None:
    rows = {r["person"]["id"]: r for r in client.get("/api/people", headers=MAX).json()["pool"]}
    assert rows["hal"]["problems"] == ["Calendar can't be read"]
    assert rows["ada"]["problems"] == []


def test_add_person_keeps_next_three_days(client: TestClient) -> None:
    before = client.get("/api/rotation/days?start=2026-12-08&end=2026-12-10", headers=VIEW).json()["days"]
    r = client.post("/api/people", json={"email": "jo@example.com", "display_name": "Jo Example", "position": 2},
                    headers=MAX)
    assert r.status_code == 200, r.text
    after = client.get("/api/rotation/days?start=2026-12-08&end=2026-12-10", headers=VIEW).json()["days"]
    assert [d["master"]["id"] for d in before] == [d["master"]["id"] for d in after]


def test_settings_managers_only_and_repo_rules_change_areas(client: TestClient) -> None:
    body = {"area_rules": [{"glob": "lobs/**", "area": "everything"}], "env_rules": []}
    assert client.patch("/api/repos/messaging", json=body, headers=DEE).status_code == 403
    assert client.patch("/api/repos/messaging", json=body, headers=MAX).status_code == 200
    mr = client.get("/api/mrs/messaging-919", headers=MAX).json()
    assert "everything" in mr["summary_lines"][1]
    assert client.get("/api/audit", headers=MAX).json()["rows"][0]["action"] == "repos.edit"


def test_templates_edit_save_reset(client: TestClient) -> None:
    assert client.get("/api/templates", headers=DEE).status_code == 403
    d = client.get("/api/templates/morning_dm_master", headers=MAX).json()
    assert d["ok"] and d["preview_slack"][0].startswith("You're today's merge master")
    bad = {"body": "Hi {{ nope.x }}", "buttons": [], "channels": ["slack_dm"]}
    assert client.put("/api/templates/morning_dm_master", json=bad, headers=MAX).status_code == 422
    good = {"body": d["body"].replace("You're today's merge master", "Good morning: you're merge master"),
            "buttons": d["buttons"], "channels": d["channels"], "note": "warmer"}
    assert client.put("/api/templates/morning_dm_master", json=good, headers=MAX).status_code == 200
    client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    dms = client.get("/api/slack?person=eli", headers=VIEW).json()["dms"]
    assert any(m["lines"][0].startswith("Good morning") for m in dms if m["kind"] == "morning_master")
    assert client.post("/api/templates/morning_dm_master/reset", headers=MAX).status_code == 200
    assert not client.get("/api/templates/morning_dm_master", headers=MAX).json()["edited"]


def test_p7_reorder_keeps_next_three_days_and_lists_changes(client: TestClient) -> None:
    days = lambda: [d["master"]["id"] for d in client.get(  # noqa: E731
        "/api/rotation/days?start=2026-12-08&end=2026-12-10", headers=VIEW).json()["days"]]
    before = days()
    order = ["ivy", "hal", "gus", "fay", "eli", "dee", "cy", "bo", "ada"]
    r = client.post("/api/pool/order", json={"order": order, "preview": True}, headers=MAX).json()
    assert r["details"] and "→" in r["details"][0]
    assert client.post("/api/pool/order", json={"order": order}, headers=MAX).status_code == 200
    assert days() == before


def test_ac3_signed_in_not_in_rotation_then_added(client: TestClient) -> None:
    nia = H("engineer", "nia")
    assert client.get("/api/my-duty", headers=nia).json()["in_pool"] is False
    waiting = client.get("/api/people", headers=MAX).json()["waiting"]
    assert waiting[0]["person"]["id"] == "nia" and waiting[0]["status_label"].startswith("Not in the rotation")
    assert client.post("/api/pool/nia/add", json={"position": 3}, headers=DEE).status_code == 403
    r = client.post("/api/pool/nia/add", json={"position": 3}, headers=MAX)
    assert r.status_code == 200, r.text
    assert client.get("/api/my-duty", headers=nia).json()["in_pool"] is True


def test_manager_who_is_also_admin_can_manage_managers(client: TestClient) -> None:
    assert client.put("/api/managers/bo", json={"active": True}, headers=MAX).status_code == 200
    assert "managers.edit" in client.get("/api/me", headers=MAX).json()["permissions"]


def test_cx1_connections_for_managers(client: TestClient) -> None:
    assert client.get("/api/connections", headers=DEE).status_code == 403
    d = client.get("/api/connections", headers=MAX).json()
    assert len(d["systems"]) == 8 and d["banner"]
    okta = next(s for s in d["systems"] if s["key"] == "okta")
    assert okta["lines"][0]["text"].startswith("Sign-in works. Access is granted by Okta access requests")
    assert client.post("/api/connections/slack/test", headers=MAX).status_code == 200


def test_su1_setup_checklist_from_state(client: TestClient) -> None:
    d = client.get("/api/setup", headers=MAX).json()
    assert d["total"] == 7 and d["done"] == 7
    client.patch("/api/settings", json={"shadow_mode": True}, headers=MAX)
    d = client.get("/api/setup", headers=MAX).json()
    assert d["done"] == 6 and not d["steps"][-1]["done"]
    assert client.get("/api/setup", headers=DEE).status_code == 403


def test_take_offers_undo(client: TestClient) -> None:
    """Interaction QA 8 Dec #6: Take has the same 30-second Undo as Escalate and Reassign (DASHBOARD.md undo)."""
    mr = client.get("/api/queue", headers=VIEW).json()["items"][0]
    before = mr["assignee"]["id"] if mr["assignee"] else None
    r = client.post(f"/api/mrs/{mr['id']}/take", json={}, headers=ELI).json()
    assert r["undo_token"]
    assert client.post(f"/api/undo/{r['undo_token']}", headers=ELI).status_code == 200
    after = client.get("/api/queue", headers=VIEW).json()["items"]
    assert next(i for i in after if i["id"] == mr["id"])["assignee"]["id"] == before
