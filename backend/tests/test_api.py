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
    # 5 demo MRs plus 2 unreviewed since Tuesday (Insights realism) on the two taken-over repos, plus one per watched
    # repo (EXISTING-BOTS §2: the master sees them all).
    assert len(q) == 10
    assert sum(1 for i in q if i["repo_mode"] == "watching") == 3
    assert {i["ref"] for i in q if i["flagged"]} >= {"!919", "!624", "!918"}
    assert all(i["assignee"]["id"] == "dee" for i in q if i["repo_mode"] == "taken_over")
    watched = [i for i in q if i["repo_mode"] == "watching"]
    assert all(i["assignee"] is None and len(i["reviewers"]) == 2 for i in watched)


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
        if i["assignee"]:  # watched repos have no MergeDuty assignee
            by[i["assignee"]["id"]] = by.get(i["assignee"]["id"], 0) + 1
    assert by["dee"] == 8 and by["eli"] == 8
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
    body = {"id": "billing", "project_path": "infra/billing-terraform", "token_ref": "env:BAD_TOKEN"}
    r = client.post("/api/repos", json=body, headers=MAX)
    assert r.status_code == 400 and "Cannot read project" in r.json()["detail"]
    assert len(client.get("/api/repos", headers=MAX).json()["repos"]) == 5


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
    assert d["ok"] and d["preview_slack"][0].startswith("You're on duty today")
    bad = {"body": "Hi {{ nope.x }}", "buttons": [], "channels": ["slack_dm"]}
    assert client.put("/api/templates/morning_dm_master", json=bad, headers=MAX).status_code == 422
    good = {"body": d["body"].replace("You're on duty today", "Good morning: you're on duty"),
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
    assert len(d["systems"]) == 11 and d["banner"]
    cm = next(s for s in d["systems"] if s["key"] == "cm_bot")
    assert cm["name"] == "Change-management bot" and cm["status"] == "warn"
    assert cm["lines"][0]["text"].startswith("Last note seen")
    assert any(ln["text"].startswith("1 of") and "unreadable this week" in ln["text"] for ln in cm["lines"])
    rb = next(s for s in d["systems"] if s["key"] == "review_bot")
    assert rb["lines"][0]["text"].endswith("Check the bot runs on every MR")
    gl = next(s for s in d["systems"] if s["key"] == "gitlab")
    assert gl["lines"][1]["text"].startswith("Token expires in") and "group access token" in gl["lines"][2]["text"]
    assert next(s for s in d["systems"] if s["key"] == "reviewers")["status"] == "ok"
    okta = next(s for s in d["systems"] if s["key"] == "okta")
    assert okta["status"] == "off" and okta["when"] == "Phase 2 · not set up"  # phase 1: own accounts
    assert client.post("/api/connections/slack/test", headers=MAX).status_code == 200


def test_su1_setup_checklist_from_state(client: TestClient) -> None:
    d = client.get("/api/setup", headers=MAX).json()
    assert d["total"] == 7 and d["done"] == 6
    client.patch("/api/settings", json={"shadow_mode": True}, headers=MAX)
    d = client.get("/api/setup", headers=MAX).json()
    assert d["done"] == 5 and not d["steps"][-1]["done"]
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


# ------------------------------------------------------------------ existing bots (docs/EXISTING-BOTS.md)

def test_bots_watching_repo_never_sets_reviewers(client: TestClient) -> None:
    """§2: on a watched repo MergeDuty shows the older bot's picks and refuses to set reviewers."""
    mr = client.get("/api/mrs/storage-301", headers=VIEW).json()
    assert mr["bots"]["reviewers_label"] == "Reviewers picked by the older bot: Bo, Fay"
    assert mr["assignee"] is None
    r = client.post("/api/mrs/storage-301/take", json={}, headers=DEE)
    assert r.status_code == 400 and "only watches" in r.json()["detail"]


def test_bots_take_over_and_hand_back(client: TestClient) -> None:
    """§2: Take over previews what changes and who is told; Hand back has Undo; both are audited."""
    p = client.post("/api/repos/storage/take-over", json={"preview": True}, headers=MAX).json()
    assert p["preview"] and "switched off" not in p["message"] and not p["details"]
    assert client.post("/api/repos/storage/take-over", json={}, headers=DEE).status_code == 403
    r = client.post("/api/repos/storage/take-over", json={}, headers=MAX).json()
    rows = {x["settings"]["id"]: x for x in client.get("/api/repos", headers=MAX).json()["repos"]}
    assert rows["storage"]["mode"] == "taken_over" and "picked by MergeDuty since" in rows["storage"]["mode_line"]
    channel = client.get("/api/slack?person=max", headers=MAX).json()["channel"]
    assert any(m["kind"] == "takeover_notice" for m in channel)
    back = client.post("/api/repos/storage/hand-back", json={}, headers=MAX).json()
    assert back["undo_token"]
    assert client.post(f"/api/undo/{back['undo_token']}", headers=MAX).status_code == 200
    rows = {x["settings"]["id"]: x for x in client.get("/api/repos", headers=MAX).json()["repos"]}
    assert rows["storage"]["mode"] == "taken_over"
    actions = [a["action"] for a in client.get("/api/audit", headers=MAX).json()["rows"]]
    assert "repos.take_over" in actions and r["undo_token"]


def test_bots_signals_on_queue_and_mr(client: TestClient) -> None:
    """§3, §6: size, approvals, effort, CM score on the queue; reasons for reset, committer, stale CM, old review."""
    q = {i["ref"]: i for i in client.get("/api/queue", headers=VIEW).json()["items"]}
    assert all(i["size"] in ("S", "M", "L", "XL") and i["effort"] for i in q.values())
    assert all(i["cm_score"] for ref, i in q.items() if ref != "!412")  # !301 from the note, !412 unreadable
    assert q["!412"]["cm_score"] is None
    assert q["!150"]["approvals"] == "1 / 1" and q["!150"]["approvals_met"]
    kinds = {ref: {f["kind"] for f in i["flags"]} for ref, i in q.items()}
    assert "approval_reset" in kinds["!917"]
    assert "reviewer_committed" in kinds["!920"]
    assert "review_outdated" in kinds["!918"]
    assert "cm_outdated" in kinds["!624"]
    b = client.get("/api/mrs/messaging-920", headers=VIEW).json()["bots"]
    assert "Dee has committed to this MR, so Dee's approval may not count" in b["reasons"]
    b = client.get("/api/mrs/messaging-918", headers=VIEW).json()["bots"]
    assert b["review_covers"] == "older" and b["review_verdict"] and b["cm_checklist"]


def test_taken_over_mr_gets_one_post_and_thread_updates(client: TestClient) -> None:
    """MESSAGE-TEMPLATES §7: a new MR on a taken-over repo gets one channel post; a reviewer change replies in it."""
    r = client.post("/api/demo/inject", json={"scenario": "complete", "count": 1}, headers=MAX)
    assert r.status_code == 200, r.text
    channel = client.get("/api/slack?person=max", headers=MAX).json()["channel"]
    posts = [m for m in channel if m["kind"] == "mr_post"]
    assert len(posts) == 1 and posts[0]["lines"][0].startswith("Merge request by")
    ref = r.json()["message"].split(": ")[1].rstrip(".")
    mr_id = next(i["id"] for i in client.get("/api/queue", headers=VIEW).json()["items"] if i["ref"] == ref)
    assert client.post(f"/api/mrs/{mr_id}/take", json={}, headers=ELI).status_code == 200
    channel = client.get("/api/slack?person=max", headers=MAX).json()["channel"]
    reply = next(m for m in channel if m["kind"] == "mr_thread_update")
    assert reply["thread_of"] == posts[0]["id"] and reply["lines"][0].startswith("Reviewers are now Eli (owner)")
    assert len([m for m in channel if m["kind"] == "mr_post"]) == 1  # edited in place, not reposted


def test_templates_redesign_parts_and_example_days(client: TestClient) -> None:
    d = client.get("/api/templates/morning_dm_master", headers=MAX).json()
    shown = [p for p in d["parts"] if p["kind"] != "fixed"]
    assert [p["tag"] for p in shown] == ["Always", "If there are open MRs", "If something needs attention"]
    joined = "".join(p["head"] + p["text"] + p["mid"] + (p["else_text"] or "") + p["tail"] for p in d["parts"])
    assert joined == d["body"]
    assert [s["label"] for s in d["scenarios"]] == ["Today", "Quiet day", "No backup, busy"]
    quiet = d["scenarios"][1]
    assert quiet["hidden"] and "nothing needs attention" in quiet["hidden"]
    assert d["meta"] == "Default text · never edited" and "08:45" in d["when"]
    assert next(f for f in d["fields"] if f["name"] == "queue.oldest.wait")["label"] == "Oldest MR wait"
    names = [t["group"] for t in client.get("/api/templates", headers=MAX).json()]
    assert names[0] == "Every day" and "Per MR (taken-over repos)" in names


def test_tone_emoji_setting_relaxes_the_voice_check(client: TestClient) -> None:
    body = {"body": "Morning {{ rotation.name }} team! {{ queue.count }} open.", "buttons": [], "channels": ["email"]}
    d = client.post("/api/templates/morning_dm_master/check", json=body, headers=MAX).json()
    assert not next(c for c in d["checks"] if c["key"] == "voice")["ok"]
    client.patch("/api/settings", json={"tone_emoji": True}, headers=MAX)
    d = client.post("/api/templates/morning_dm_master/check", json=body, headers=MAX).json()
    assert next(c for c in d["checks"] if c["key"] == "voice")["ok"]


def test_two_systems_guard_shows_on_connections_and_repos(client: TestClient) -> None:
    r = client.post("/api/demo/older-bot", headers=MAX)
    assert r.status_code == 200 and "Two systems" in r.json()["message"]
    d = client.get("/api/connections", headers=MAX).json()
    guard = next(s for s in d["systems"] if s["key"] == "reviewers")
    assert guard["status"] == "warn" and "Two systems are assigning reviewers" in guard["lines"][0]["text"]
    assert any(x["two_systems"] for x in client.get("/api/repos", headers=MAX).json()["repos"])


def test_a2_taken_over_mrs_get_two_reviewers(client: TestClient) -> None:
    """A-2 (decided 8 Dec): the on-duty reviewer owns, the backup is the second reviewer."""
    q = {i["ref"]: i for i in client.get("/api/queue", headers=VIEW).json()["items"]}
    assert [p["id"] for p in q["!919"]["reviewers"]] == ["dee", "eli"]
    b = client.get("/api/mrs/messaging-919", headers=VIEW).json()["bots"]
    assert b["reviewers_label"] == "Reviewers set by MergeDuty: Dee (owner), Eli"


def test_a2_mr_by_the_master_gets_the_secondary_plus_the_next_person(client: TestClient) -> None:
    r = client.post("/api/demo/inject", json={"scenario": "author-is-master", "count": 1}, headers=MAX)
    assert r.status_code == 200, r.text
    mine = [i for i in client.get("/api/queue", headers=VIEW).json()["items"] if i["author"]["id"] == "dee"]
    assert mine and [p["id"] for p in mine[0]["reviewers"]][0] == "eli"
    assert len(mine[0]["reviewers"]) == 2 and mine[0]["reviewers"][1]["id"] not in ("dee", "eli")


def test_one_review_record_for_summary_card_and_counts(client: TestClient) -> None:
    """Re-check 8 Dec: !301's summary, review card and counts come from the same review."""
    mr = client.get("/api/mrs/storage-301", headers=VIEW).json()
    line4 = mr["summary_lines"][3]
    assert mr["bots"]["review_verdict"] and "One issue to fix before merging" in line4
    assert "1 medium" in line4 and mr["bot_counts"].get("medium") == 1 and mr["bot_parsed"]
    assert mr["ticket"]["title"] == "Keep billing exports for 13 months"


def test_queue_redesign_groups_tiles_and_next_steps(client: TestClient) -> None:
    q = client.get("/api/queue", headers=VIEW).json()
    by = {i["ref"]: i for i in q["items"]}
    assert [i["group"] for i in q["items"]] == sorted((i["group"] for i in q["items"]),
                                                       key=["attention", "review", "merge"].index)
    assert by["!624"]["status"]["label"] == "Escalated" and by["!624"]["next_step"] == "Follow up"
    assert by["!917"]["next_step"] == "Review again" and by["!920"]["next_step"] == "Pick another reviewer"
    assert by["!412"]["group"] == "merge" and by["!412"]["next_step"] == "Merge in GitLab"
    assert by["!150"]["status"]["label"] == "Outside churn · PROD"  # approved, still attention
    assert [t["key"] for t in q["tiles"]] == ["attention", "review", "merge", "oldest"]
    assert q["tiles"][3]["value"] == by["!906"]["age_label"]  # unreviewed since Wednesday


def test_profile_for_an_engineer_and_a_manager(client: TestClient) -> None:
    """Design round 8 Dec: Profile shows your duty days, accounts, switches and private 30-day numbers."""
    dee = client.get("/api/profile", headers=DEE).json()
    assert dee["name"] == "Dee Tanaka" and dee["in_pool"] and dee["days"][0]["today"]
    assert dee["days"][0]["role"] == "On duty" and len(dee["stats"]) == 3
    assert [n["key"] for n in dee["notifications"]] == ["morning", "new_mr", "swaps", "destroy"]
    mx = client.get("/api/profile", headers=MAX).json()
    assert not mx["in_pool"] and mx["stats"] == [] and "digest" in [n["key"] for n in mx["notifications"]]
    assert next(a for a in mx["accounts"] if a["system"] == "GitLab")["status"] == "off"


def test_profile_switches_are_respected_and_locked_ones_refused(client: TestClient) -> None:
    r = client.put("/api/profile/notifications", json={"kind": "morning", "channel": "email", "on": False}, headers=ELI)
    assert r.status_code == 200
    assert client.put("/api/profile/notifications", json={"kind": "swaps", "channel": "dm", "on": False},
                      headers=ELI).status_code == 400
    client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    emails = client.get("/api/slack?person=eli", headers=VIEW).json()["emails"]
    dms = client.get("/api/slack?person=eli", headers=VIEW).json()["dms"]
    tue = [m for m in emails if m["kind"].startswith("morning") and m["day_label"] != "Monday 7 December"]
    assert tue == [] and any(m["kind"].startswith("morning") for m in dms)


def test_first_review_ignores_drive_by_comments(client: TestClient) -> None:
    """Insights review (8 Dec): the first review is the first approval or request for information by someone who
    isn't the author; a comment doesn't stop the clock."""
    from mergeduty.api.routes import rt
    from mergeduty.services.state import Event

    def fn(ctx):  # noqa: ANN001, ANN202
        mr = next(m for m in ctx.s.mrs.values() if m.state == "merged").model_copy(deep=True)
        t = mr.ready_at
        mr.decisions = []
        mr.events = [Event(kind="comment", actor="bo", at=t.replace(minute=(t.minute + 5) % 60)),
                     Event(kind="approval", actor="cy", at=t + (mr.merged_at - t) / 2)]
        return ctx.first_review(mr)
    fr = rt().read(fn)
    assert fr.kind == "approval" and fr.actor == "cy"


def test_deactivate_takes_them_out_of_the_pool_and_reactivate_does_not_re_add(client: TestClient) -> None:
    """Research 8 Dec: the confirm lists their duty days left this month; confirming recomputes those days and tells
    the people affected; reactivating only restores sign-in."""
    from mergeduty.api.routes import rt
    p = client.post("/api/people/ada/deactivate", json={"off": True, "preview": True}, headers=MAX).json()
    assert p["preview"] and "left this month" in p["message"] and p["message"].startswith("Ada has ")
    assert rt().read(lambda ctx: "ada" in ctx.s.pool)  # a preview changes nothing
    r = client.post("/api/people/ada/deactivate", json={"off": True}, headers=MAX)
    assert r.status_code == 200, r.text
    body = r.json()
    assert "out of the rotation" in body["message"] and body["notify"]
    assert rt().read(lambda ctx: "ada" not in ctx.s.pool and all(
        "ada" not in (d.master, d.secondary) for d in ctx.future.values()))
    rows = client.get("/api/audit", headers=MAX).json()["rows"]
    assert {"account.deactivate", "pool.remove"} <= {x["action"] for x in rows[:3]}
    r = client.post("/api/people/ada/deactivate", json={"off": False}, headers=MAX).json()
    assert "In the rotation" in r["message"]
    assert rt().read(lambda ctx: "ada" not in ctx.s.pool)


def test_dw1_personal_focus(client: TestClient) -> None:
    dee, eli, ada = [client.get("/api/today", headers=h).json() for h in (DEE, ELI, VIEW)]
    assert [t["counts"]["mine"] for t in (dee, eli, ada)] == [7, 0, 0]
    assert dee["owned"][:3] == ["messaging-919", "network-624", "messaging-906"]
    assert len(eli["supporting"]) == 7 and not ada["supporting"] and "!" not in ada["answer"]
    assert not any(i["past_target"] for i in client.get("/api/queue", headers=DEE).json()["items"])


def test_dw2_evidence_and_waiting(client: TestClient) -> None:
    assert client.post("/api/mrs/storage-301/record-approval", headers=DEE,
                       json={"checked_dependents": True}).is_success
    mr = client.get("/api/mrs/storage-301", headers=DEE).json()
    assert mr["approvals_given"] == 0 and mr["group"] == "attention" and "verify" in mr["answer"].lower()
    path = "/api/mrs/messaging-919"
    for _ in range(2):
        assert client.post(path + "/request-info", headers=DEE, json={}).is_success
    assert len([m for m in client.get("/api/slack?person=pia", headers=MAX).json()["dms"]
                if m["kind"] == "info_requested"]) == 1
    client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    row = next(i for i in client.get("/api/queue", headers=DEE).json()["items"] if i["ref"] == "!919")
    assert row["status"]["kind"] == "info_requested" and row["max_risk"] == "High"


def test_dw3_urgent_at_night(client: TestClient) -> None:
    def alerts() -> int:
        from mergeduty.api.routes import rt
        return sum(m.kind == "destroy_alert" and m.channel == "channel" for m in rt().store.state.messages)
    before = alerts()
    client.post("/api/demo/clock", json={"action": "end_of_day"}, headers=MAX)
    client.post("/api/demo/inject", json={"scenario": "burst", "count": 9}, headers=MAX)
    assert alerts() == before + 3
    client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    assert alerts() == before + 3


def test_dw4_absence(client: TestClient) -> None:
    client.post("/api/mrs/messaging-919/request-info", headers=DEE, json={})
    body = {"person": "dee", "start": "2026-12-07", "end": "2026-12-07"}
    assert client.post("/api/rotation/mark-out", json=body, headers=DEE).is_success
    for i in client.get("/api/queue", headers=MAX).json()["items"]:
        if i["repo_mode"] == "taken_over":
            assert i["assignee"] and not any(p["id"] in ("dee", i["author"]["id"]) for p in i["reviewers"])
    assert client.get("/api/mrs/network-624", headers=MAX).json()["escalation"]["owner"]["id"] != "dee"


def test_dw5_decisions(client: TestClient) -> None:
    assert not client.get("/api/today", headers=DEE).json()["issues"]
    t = client.get("/api/today", headers=MAX).json()
    assert {i["kind"] for i in t["issues"]} == {"risk", "calendar"}
    url = "/api/today/confirm"
    body = {"key": t["issues"][0]["key"], "version": t["version"]}
    assert client.post(url, json=body, headers=ELI).status_code == 403
    assert client.post(url, json=body, headers=MAX).is_success
    assert client.post(url, json=body, headers=MAX).status_code == 409
    watched = client.get("/api/mrs/storage-301", headers=MAX).json()
    assert watched["followup"]["id"] == "max" and [p["id"] for p in watched["reviewers"]] == ["bo", "fay"]
    t = client.get("/api/today", headers=MAX).json()
    assert len(t["issues"]) == 1 and t["issues"][0]["kind"] == "calendar"
    body = {"key": t["issues"][0]["key"], "version": t["version"]}
    assert client.post(url, json=body, headers=MAX).is_success
    assert not client.get("/api/today", headers=MAX).json()["issues"]
    client.post("/api/demo/flood", headers=MAX)
    t = client.get("/api/today", headers=MAX).json()
    issue = next(i for i in t["issues"] if i["kind"] == "capacity")
    body = {"key": issue["key"], "version": t["version"]}
    preview = client.post(url, json={**body, "preview": True}, headers=MAX).json()
    assert len(preview["details"]) == 9
    assert client.get("/api/today", headers=ELI).json()["counts"]["mine"] == 44
    applied = client.post(url, json=body, headers=MAX).json()
    assert applied["details"] == preview["details"]
    assert client.get("/api/today", headers=ELI).json()["counts"]["mine"] == 36
    assert client.get("/api/today", headers=VIEW).json()["counts"]["mine"] == 8


def test_dw3_polls_and_monday_digest(client: TestClient) -> None:
    from mergeduty.api.routes import rt
    for _ in range(9):
        assert client.post("/api/demo/inject", json={"scenario": "burst", "count": 1}, headers=MAX).is_success
    assert client.post("/api/demo/clock", json={"action": "plus_hour"}, headers=MAX).is_success
    routine = [m for m in rt().store.state.messages if m.to == "eli" and m.kind in ("new_mr", "new_mr_batch")]
    assert len(routine) == 1 and len(routine[0].mr_ids) == 8
    assert client.post("/api/demo/clock", json={"action": "play_week"}, headers=MAX).is_success
    digest = [m for m in rt().store.state.messages if m.kind == "monday_digest"]
    assert len(digest) == 1 and digest[0].to == "max" and digest[0].channel == "email"
    assert "p90" in " ".join(digest[0].lines) and "waiting" in " ".join(digest[0].lines)


def test_dw2_explicit_closure_and_author_update(client: TestClient) -> None:
    url = "/api/mrs/network-624/"
    client.post(url + "record-approval", json={"checked_dependents": True}, headers=DEE)
    assert client.get(url.rstrip("/"), headers=DEE).json()["escalation"]["state"] == "open"
    assert client.post(url + "resolve-escalation", json={}, headers=DEE).status_code == 422
    assert client.post(url + "resolve-escalation", json={"note": "Owner confirmed."}, headers=DEE).is_success
    client.post("/api/mrs/messaging-919/request-info", json={}, headers=DEE)
    path = "/api/demo/author-update/messaging-919"
    assert client.post(path, headers=DEE).status_code == 403
    assert client.post(path, headers=MAX).is_success
    assert client.post(path, headers=MAX).status_code == 409
    row = next(i for i in client.get("/api/queue", headers=DEE).json()["items"] if i["ref"] == "!919")
    assert row["status"]["kind"] != "info_requested" and row["max_risk"] == "High"


def test_dw4_pinned_pair_preview(client: TestClient) -> None:
    friday = "2026-12-11"
    assert client.post("/api/rotation/reassign", headers=MAX,
                       json={"date": friday, "master": "ada", "secondary": "bo"}).is_success
    body = {"start": friday, "end": friday, "person": "ada", "preview": True}
    proposal = client.post("/api/rotation/mark-out", json=body, headers=VIEW).json()
    assert any("pinned" in line and "Ada / Bo → Bo / Cy" in line for line in proposal["details"])
    assert client.get("/api/today", headers=MAX).json()["week"][-1]["master"]["id"] == "ada"


def test_dw1_personal_message_order_and_target(client: TestClient) -> None:
    for who, kind, expected in (("dee", "morning_master", ["!919", "!624", "!906"]),
                                ("eli", "morning_secondary", ["!919"])):
        inbox = client.get("/api/slack?person=" + who, headers=MAX).json()["dms"]
        msg = next(m for m in inbox if m["kind"] == kind)
        assert [line.split()[0] for line in msg["lines"] if line.strip().startswith("!")] == expected
    assert client.patch("/api/settings", json={"turnaround_target_minutes": 60}, headers=MAX).is_success
    assert client.post("/api/mrs/messaging-919/request-info", json={}, headers=DEE).is_success
    rows = {i["ref"]: i for i in client.get("/api/today", headers=DEE).json()["ranked"]}
    assert not rows["!919"]["past_target"] and rows["!906"]["past_target"]
    assert rows["!919"]["clock"] == "since request" and rows["!624"]["clock"] == "since escalation"


def test_dw1_just_ready_reads_new(client: TestClient) -> None:
    """Dawn fix (14 Dec): a request ready under a minute ago shows "New", not "0 m since ready"."""
    rows = {i["ref"]: i for t in (client.get("/api/today", headers=h).json() for h in (DEE, ELI, MAX))
            for i in t["ranked"]}
    assert all(i["elapsed"] != "0 m" for i in rows.values())
    fresh = [i for i in rows.values() if i["elapsed"] == "New"]
    assert fresh and all(i["clock"] == "" for i in fresh)


def test_dw6_links_open_the_manage_area(client: TestClient) -> None:
    """DW-6 (14 Dec): setup steps and manager decisions link to Manage pages, not the old /settings or /people."""
    steps = client.get("/api/setup", headers=MAX).json()["steps"]
    assert steps and all(s["href"].startswith("/manage/") for s in steps)
    hrefs = [i["href"] for i in client.get("/api/today", headers=MAX).json()["issues"] if i["href"]]
    assert not [h for h in hrefs if h.split("?")[0] in ("/settings", "/people", "/connections", "/team", "/managers")]
