"""S-2..S-6, C-1..C-5, B-1..B-3, RK-1, RK-3, P-3, P-4, L-3..L-5, N-2 against fixtures and sample data."""

import json
from pathlib import Path

import pytest

from mergeduty.domain import checklist, hints, owners, paths, plan_facts, render

SAMPLE = Path(__file__).resolve().parents[2] / "sample-data" / "out"


@pytest.fixture(scope="module")
def sample_mrs() -> list[dict]:
    return json.loads((SAMPLE / "merge_requests.json").read_text()) + json.loads(
        (SAMPLE / "inject_scenarios.json").read_text())


def test_checklist_matches_expected_missing_for_every_sample_mr(sample_mrs: list[dict]) -> None:
    for m in sample_mrs:
        assert sorted(checklist.check(m["description"]).missing) == sorted(m["expected_missing"]), m["iid"]


def test_c1_only_configured_fields_are_checked() -> None:
    r = checklist.check("## Summary\nx", required=["summary", "ticket", "rollback_plan"])
    assert [i.field for i in r.items] == ["summary", "ticket", "rollback_plan"]
    assert r.missing == ["ticket", "rollback_plan"]


def test_c5_rollback_in_ticket_counts() -> None:
    r = checklist.check("## Summary\nx", required=["rollback_plan"], ticket_body="Rollback: revert and re-apply.")
    assert r.missing == [] and r.items[0].where == "ticket"


def test_c3_adding_the_heading_ticks_the_item() -> None:
    assert checklist.check("## Summary\nx", required=["rollback_plan"]).missing == ["rollback_plan"]
    assert checklist.check("## Rollback plan\nRevert.", required=["rollback_plan"]).missing == []


def test_s4_two_deletes_one_replace() -> None:
    plan = {"resource_changes": [
        {"address": "a.x", "type": "aws_sqs_queue", "change": {"actions": ["delete"]}},
        {"address": "a.y", "type": "aws_sqs_queue", "change": {"actions": ["delete"]}},
        {"address": "a.z", "type": "aws_iam_role", "change": {"actions": ["delete", "create"]}},
        {"address": "a.w", "type": "aws_sns_topic", "change": {"actions": ["create"]}},
    ]}
    f = plan_facts.plan_facts(plan, declared=["a.x"])
    assert f.counts["delete"] == 2 and f.counts["replace"] == 1
    assert [c.address for c in f.undeclared] == ["a.y", "a.z"]


def test_s4_no_plan_says_plan_not_found() -> None:
    f = plan_facts.plan_facts(None, [])
    s = render.SummaryInput("T", [], [], f.found, f.source, {}, [], [], [], False, False, {}, 0, 0, None, None, None)
    assert render.summary_lines(s)[2] == "Plan: plan not found"


def test_s5_undeclared_destroy_shows_top_line() -> None:
    gone = ["m.aws_sqs_queue.legacy"]
    s = render.SummaryInput("Add queue", ["billing"], ["prod"], True, "plan artifact", {"delete": 1}, gone,
                            [], gone, True, True, {}, 0, 0, None, None, None)
    assert render.top_line(s).startswith("**Undeclared destroy: request information.**")  # type: ignore[union-attr]
    assert len(render.summary_lines(s)) == 5


def test_s3_line1_is_the_title_without_llm() -> None:
    s = render.SummaryInput("Add retry worker", [], [], False, "plan not found", {}, [], [], [], False, False, {}, 0, 0,
                            None, None, None)
    assert render.summary_lines(s)[0] == "Add retry worker."


def test_s6_areas_and_envs_from_paths() -> None:
    ar = [paths.AreaRule("lobs/billing/**", "billing")]
    er = [paths.EnvRule("lobs/*/prod/**", "prod"), paths.EnvRule("envs/prod/**", "prod")]
    assert paths.areas_for(["lobs/billing/prod/main.tf"], ar) == ["billing"]
    assert paths.envs_for(["envs/prod/billing/main.tf"], er) == ["prod"]


def test_rk3_route53_zone_delete_in_prod_is_critical() -> None:
    c = plan_facts.Change("module.x.aws_route53_zone.internal", "aws_route53_zone", "delete", True)
    assert plan_facts.rate(c, ["prod"], plan_facts.RiskRules()).level == "Critical"


def test_rk3_undeclared_moves_one_level_up() -> None:
    rules = plan_facts.RiskRules()
    c = plan_facts.Change("m.aws_lambda_function.x", "aws_lambda_function", "delete", True)
    assert plan_facts.rate(c, ["dev"], rules).level == "Low"
    assert plan_facts.rate(plan_facts.Change(c.address, c.type, c.action, False), ["dev"], rules).level == "Medium"


def test_b1_b2_bot_notes_parsed_and_humans_ignored() -> None:
    notes = json.loads((SAMPLE / "review_bot_notes.json").read_text())
    for key, ns in list(notes.items())[:40]:
        r = checklist.parse_bot_notes(ns + [{"author": "ada", "kind": "note", "body": "### High (9)"}],
                                      ["claude-review-bot"])
        assert r.found and r.parsed
        assert sum(r.counts.values()) == len(r.findings), key


def test_b2_unparseable_bot_comment_counts_unknown() -> None:
    ns = [{"author": "bot", "kind": "note", "body": "looks fine"}] + [
        {"author": "bot", "kind": "discussion", "body": "nit", "path": "a.tf", "resolved": False}] * 4
    r = checklist.parse_bot_notes(ns, ["bot"])
    assert not r.parsed and r.counts == {"unknown": 4}
    s = render.SummaryInput("T", [], [], False, "", {}, [], [], [], True, False, dict(r.counts), 4, 0, None, None, None)
    assert render.summary_lines(s)[3] == "Review bot: 4 comments (severity unknown)"


def test_b3_resolved_discussions_counted() -> None:
    ns = [{"author": "bot", "kind": "note", "body": "### High (0)\n### Medium (0)\n### Low (3)"}] + [
        {"author": "bot", "kind": "discussion", "body": "**Low:** x", "severity_hint": "low", "resolved": i == 0}
        for i in range(3)]
    r = checklist.parse_bot_notes(ns, ["bot"])
    assert (r.open_count, r.resolved_count) == (2, 1)


def test_p3_portal_rule_makes_owner() -> None:
    portal = [owners.OwnerRule("modules/billing/**", ("bo",), "portal")]
    m = owners.owners_for("modules/billing/x.tf", owners.effective_rules([], portal))
    assert m.owners == ("bo",)


def test_p4_codeowners_source_and_portal_override() -> None:
    co = owners.parse_codeowners("* @cy @ada\n/modules/queues/ @bo\n")
    assert co[1].pattern == "modules/queues/**" and co[1].source == "codeowners"
    over = [owners.OwnerRule("modules/queues/**", ("cy",), "portal", override=True)]
    m = owners.owners_for("modules/queues/main.tf", owners.effective_rules(co, over))
    assert m.owners == ("cy",) and m.rule and m.rule.source == "portal"


def test_l3_l4_similar_mr_scores_above_threshold_and_below_has_no_hint() -> None:
    a = hints.features(["aws_iam_role", "aws_iam_policy"], ["partners"], ["modules/access_profiles/main.tf"],
                       ["create"], "Add access profile for partners agents")
    b = hints.features(["aws_iam_role", "aws_iam_policy"], ["partners"], ["modules/access_profiles/main.tf"],
                       ["create"], "Add access profile for partners supervisors")
    c = hints.features(["aws_sqs_queue"], ["billing"], ["modules/queues/main.tf"], ["update"], "Raise timeout")
    past = [hints.PastMR("m-1", "!916", a, "request_info", "approve", "Owner confirmed.", "2026-11-18")]
    h = hints.best_hint(b, past)
    assert h and h.ref == "!916" and h.text.startswith("Similar to !916")
    assert hints.best_hint(c, past) is None


def test_l7_two_not_useful_votes_suppress() -> None:
    a = hints.features(["t"], ["x"], ["m/a"], ["create"], "same title")
    past = [hints.PastMR("m-1", "!1", a, "escalate", None, "n", "2026-11-18")]
    assert hints.best_hint(a, past, suppressed=frozenset({"m-1"})) is None




def test_duration_labels() -> None:
    assert render.duration(42) == "42 m"
    assert render.duration(130) == "2 h 10 m"
    assert render.duration(960) == "1 d 7 h"


def test_plan_trust_checks() -> None:
    ok = plan_facts.PlanArtifact(True, "abc", "success", "1.2", "2026-12-07T09:00", "abc", "2026-12-07T08:00")
    assert plan_facts.plan_trust(ok)[0]
    from dataclasses import replace
    assert plan_facts.plan_trust(replace(ok, job_found=False)) == (False, "no mergeduty-plan job")
    assert plan_facts.plan_trust(replace(ok, pipeline_sha="old")) == (False, "plan is from an older commit")
    assert plan_facts.plan_trust(replace(ok, pipeline_status="failed"))[1] == "plan pipeline failed"
    assert not plan_facts.plan_trust(replace(ok, format_version="9.9"))[0]
    assert not plan_facts.plan_trust(replace(ok, created_at="2026-12-07T07:00"))[0]


def test_cx1_connection_wording_and_banner() -> None:
    from datetime import date

    from mergeduty.domain import connections as dc

    cal = dc.calendar(7, 9, ["Hal", "Ivy"], "synced 08:30")
    assert cal.status == "warn" and "Can't read Hal's and Ivy's calendars" in cal.problems[0]
    assert "shared" not in " ".join(ln.text for ln in cal.lines)
    gl = dc.gitlab(2, 2, 5, 5, date(2026, 12, 18), date(2026, 12, 7), "now")
    assert gl.status == "warn" and "11 days" in gl.problems[0] and "group access token" in gl.problems[1]
    assert dc.gitlab(2, 2, 5, 5, date(2027, 9, 1), date(2026, 12, 7), "now").status == "ok"
    assert [b.split(":")[0] for b in dc.banner([cal, gl, dc.okta("", "x")])] == ["Google Calendar", "GitLab"]


def test_estimated_destroys_carry_the_reason() -> None:
    """1d70688: without a mergeduty-plan job, destroys are estimated and say why."""
    pf = plan_facts.estimated_facts([("module.a.aws_s3_bucket.x", "aws_s3_bucket", "delete")], [],
                                    "no mergeduty-plan job in this repo yet")
    assert not pf.found and pf.source == "estimated" and pf.reason == "no mergeduty-plan job in this repo yet"
    assert [c.address for c in pf.undeclared] == ["module.a.aws_s3_bucket.x"]


def test_personal_token_is_pilot_only() -> None:
    """267af06: a person's read-only token is allowed for a pilot, flagged until replaced."""
    from datetime import date

    from mergeduty.domain import connections as dc

    gl = dc.gitlab(1, 1, 1, 1, date(2027, 9, 1), date(2026, 12, 7), "now", credential="personal_token",
                   scope="read_api", taken_over=0)
    assert gl.status == "warn" and "pilot only" in gl.problems[0]
    assert "personal read-only token (read_api)" in gl.lines[1].text


def test_arrival_share_after_the_notify_time() -> None:
    """Insights heatmap and Settings (8 Dec): "the 08:45 message goes out before N% of MRs arrive"."""
    from mergeduty.domain import metrics
    slots = [0] * 96
    slots[34] = 1  # 08:30-08:45, before the message
    slots[35] = 2  # 08:45-09:00, at the message
    slots[64] = 7  # 16:00
    assert metrics.share_after(slots, "08:45") == 90
    assert metrics.share_after(slots, "08:40") == 90  # a slot counts only if it starts at or after the time
    assert metrics.share_after(slots, "08:30") == 100
    assert metrics.share_after([0] * 96, "08:45") is None


def test_drawer_answer_and_primary_action_follow_the_queue_priority() -> None:
    """MR drawer, 8 Dec: one answer line and one primary button, from the same top flag as the queue row."""
    from mergeduty.domain import queue
    assert queue.drawer_answer("escalated", "attention", "1 d 7 h", "red") == (
        "Escalated 1 d 7 h ago · follow up with the owner", "red")
    assert queue.primary_action("escalated", "attention") == ("gitlab", "Follow up in GitLab")
    assert queue.primary_action("undeclared_destroy", "attention") == ("request", "Request information")
    assert queue.drawer_answer(None, "merge", "2 h") == ("Approved · the author merges in GitLab", "green")
    assert queue.drawer_answer(None, "review", "3 h")[0] == "Waiting 3 h for a first review"
    assert queue.primary_action(None, "review") == ("gitlab", "Review in GitLab")


def test_busy_day_answer_and_shared_priority_order() -> None:
    """Queue round, 8 Dec: busy-day answer line (A-5) and one priority order for Today and /mrs."""
    from mergeduty.domain import queue
    assert queue.busy_answer(15, True, "Eli") is None
    assert queue.busy_answer(41, True, "Eli") == "41 open · overflow is on, new MRs go to Eli"
    assert queue.busy_answer(41, False, None) == "41 open · overflow is off, new MRs go to the on-duty reviewer"
    assert sorted([("merge", 900), ("attention", 10), ("review", 50), ("attention", 300)],
                  key=lambda g: queue.sort_key(*g)) == [("attention", 300), ("attention", 10), ("review", 50),
                                                         ("merge", 900)]


def test_one_flag_per_missing_field() -> None:
    """Research 8 Dec: no "+2" inside a pill; one flag per missing field, so the row's "+N" is the only count."""
    from mergeduty.domain import queue
    fl = queue.flags_for(escalated=False, undeclared=0, max_risk=None,
                         missing_labels=["Linked ticket", "Rollback plan"], hint_ref=None, wait_minutes=0,
                         long_wait_minutes=540)
    assert [f.label for f in fl] == ["Missing: linked ticket", "Missing: rollback plan"]
