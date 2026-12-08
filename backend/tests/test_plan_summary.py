"""The plan-summary bot's note (EXISTING-BOTS §8, PRD B-6..B-8): the shape it posts, update rows, a broken section,
an older-commit note, the JSON marker, and the labels the drawer and queue show."""

from __future__ import annotations

import json

from mergeduty.domain import plan_summary as P

CFG = P.PlanSummaryConfig(usernames=("plan-bot",), environments={"DEV": "dev", "STAGING": "staging", "PROD": "prod"},
                          prod_like=("prod",), json_marker=r"<!-- plan-bot:json (.+?) -->")


def block(env: str, counts: tuple[int, ...], churn: int = 0, rows: tuple[tuple[str, int, str], ...] = (),
          addrs: dict[str, list[str]] | None = None) -> str:
    names = ("add", "update", "replace", "destroy", "import", "forget")
    out = [f"#### {env} — [plan job](https://gitlab.example.com/infra/x/-/jobs/{len(env)}1)",
           " · ".join(f"{n} {c}" for n, c in zip(names, counts, strict=True))]
    if churn:
        out.append(f"> ⚠️ {churn} destroy/replace outside expected churn — review these first.")
    if rows:
        out += ["", "| Action | Count | Resource (module.type) |", "|---|---|---|"]
        out += [f"| {a} | {n} | `{r}` |" for a, n, r in rows]
    for action, items in (addrs or {}).items():
        out += ["", f"<details><summary>{action}: {len(items)} addresses</summary>", ""]
        out += [f"- `{a}`" for a in items]
        out += ["", "</details>"]
    return "\n".join(out)


HEADER = "### Terraform plan summary\nPipeline [#4521](https://gitlab.example.com/p/4521) · commit `a1b2c3d` · " \
         "replaced on every pipeline\n"

SHAPE = "\n\n".join([
    HEADER,
    block("DEV", (0, 0, 0, 1, 0, 0), churn=1, rows=(("destroy", 1, "module.example.aws_thing"),),
          addrs={"destroy": ["module.example.aws_thing.this"]}),
    block("STAGING", (0, 0, 0, 1, 0, 0), churn=1, rows=(("destroy", 1, "module.example.aws_thing"),),
          addrs={"destroy": ["module.example.aws_thing.this"]}),
    block("PROD", (0, 2, 0, 1, 0, 0), churn=1,
          rows=(("update", 2, "module.example.aws_iam_policy"), ("destroy", 1, "module.example.aws_thing")),
          addrs={"destroy": ["module.example.aws_thing.this"],
                 "update": ["module.example.aws_iam_policy.a", "module.example.aws_iam_policy.b"]}),
])


def test_parses_the_shape_the_bot_posts() -> None:  # B-6
    s = P.parse(SHAPE, CFG)
    assert s is not None and s.source == "table"
    assert s.commit == "a1b2c3d" and s.pipeline == "4521"
    assert [e.env for e in s.envs] == ["dev", "staging", "prod"]
    prod = s.envs[2]
    assert prod.readable and prod.label == "PROD"
    assert prod.counts == {"add": 0, "update": 2, "replace": 0, "destroy": 1, "import": 0, "forget": 0}
    assert prod.outside_churn == 1 and prod.churn_warning.startswith("1 destroy/replace outside expected churn")
    assert prod.rows == (P.Row("update", 2, "module.example.aws_iam_policy"),
                         P.Row("destroy", 1, "module.example.aws_thing"))
    assert prod.addresses["destroy"] == ("module.example.aws_thing.this",)
    assert prod.job_url.endswith("/jobs/41")


def test_a_section_that_doesnt_parse_is_unreadable_not_zeros() -> None:  # B-6
    broken = SHAPE.replace("add 0 · update 2 · replace 0 · destroy 1 · import 0 · forget 0",
                           "Plan output was too long to summarise.")
    s = P.parse(broken, CFG)
    assert s is not None
    prod = next(e for e in s.envs if e.env == "prod")
    assert not prod.readable and prod.counts == {} and prod.rows == ()
    assert P.row_label(prod) == "couldn't read the plan for PROD"
    assert [e.env for e in s.unreadable] == ["prod"]
    assert all(e.readable for e in s.envs if e.env != "prod")


def test_older_commit_is_detected() -> None:  # B-7
    s = P.parse(SHAPE, CFG)
    assert s is not None
    assert P.covers(s.commit, "a1b2c3d4e5f6") is True
    assert P.covers(s.commit, "ffff0000aaaa") is False
    assert P.covers("", "ffff0000aaaa") is None


def test_json_marker_wins_over_the_table() -> None:  # B-6
    data = {"commit": "b2c3d4e", "pipeline": "9", "environments": [
        {"name": "PROD", "job_url": "https://gitlab.example.com/j/1", "outside_churn": 2,
         "counts": {"add": 1, "destroy": 2}, "rows": [{"action": "destroy", "count": 2, "resource": "module.m.aws_x"}],
         "addresses": {"destroy": ["module.m.aws_x.a", "module.m.aws_x.b"]}}]}
    s = P.parse(f"<!-- plan-bot:json {json.dumps(data)} -->\n" + SHAPE, CFG)
    assert s is not None and s.source == "marker" and s.commit == "b2c3d4e"
    assert len(s.envs) == 1 and s.envs[0].outside_churn == 2 and s.envs[0].counts["destroy"] == 2
    # A broken marker falls back to the visible table.
    s = P.parse("<!-- plan-bot:json {not json} -->\n" + SHAPE, CFG)
    assert s is not None and s.source == "table" and len(s.envs) == 3


def test_not_a_plan_note() -> None:
    assert P.parse("Change management run finished.", CFG) is None


def test_worst_environment_is_prod_like_first() -> None:  # B-8
    s = P.parse(SHAPE, CFG)
    assert s is not None
    w = P.worst(s.envs, CFG.prod_like)
    assert w is not None and w.env == "prod"
    assert P.row_label(w) == "PROD: 1 destroy outside expected churn"
    assert P.queue_label(w) == "PROD · 1 destroy"
    assert P.churn_reason(s.envs, CFG.prod_like) == "Destroy outside expected churn in PROD"


def test_clean_plan_labels() -> None:  # B-8
    clean = HEADER + "\n" + block("PROD", (2, 1, 0, 0, 0, 0), rows=(("add", 2, "module.m.aws_sns_topic"),))
    s = P.parse(clean, CFG)
    assert s is not None
    e = s.envs[0]
    assert P.row_label(e) == "PROD: 3 changes, no destroys" and P.queue_label(e) == "PROD · no destroys"
    assert P.churn_reason(s.envs, CFG.prod_like) is None


def test_changes_for_plan_facts_use_addresses_then_rows() -> None:  # B-7
    s = P.parse(SHAPE, CFG)
    assert s is not None
    ch = P.changes(s)
    prod = [c for c in ch if c[3] == "prod"]
    assert ("module.example.aws_thing.this", "aws_thing", "delete", "prod") in prod
    assert sum(1 for c in prod if c[2] == "update") == 2
    no_addrs = HEADER + "\n" + block("PROD", (0, 0, 1, 0, 0, 0), rows=(("replace", 1, "module.m.aws_lb"),))
    s2 = P.parse(no_addrs, CFG)
    assert s2 is not None and P.changes(s2) == [("module.m.aws_lb", "aws_lb", "replace", "prod")]


def test_blocks_in_configured_order() -> None:  # B-8
    s = P.parse(SHAPE, CFG)
    assert s is not None
    assert [e.env for e in P.ordered(list(reversed(s.envs)), ["dev", "staging", "prod"])] == ["dev", "staging", "prod"]


# ------------------------------------------------------------------ through the API (sample data, generate_bots.py)

def _client(tmp_path):  # noqa: ANN001, ANN202
    from fastapi.testclient import TestClient

    from mergeduty.config import Settings
    from mergeduty.main import create_app
    return TestClient(create_app(Settings(state_file=tmp_path / "s.json", web_dir=tmp_path / "none")))


MAX = {"X-MergeDuty-Role": "manager", "X-MergeDuty-User": "max"}


def test_source_order_and_the_drawer_plan_block(tmp_path) -> None:  # noqa: ANN001 - B-7, B-8
    with _client(tmp_path) as c:
        art = c.get("/api/mrs/messaging-919", headers=MAX).json()  # artifact present: it wins
        assert art["plan_source"] == "plan artifact" and art["plan_source_label"].startswith("From the mergeduty-plan")
        m = c.get("/api/mrs/edge-150", headers=MAX).json()  # no artifact: the note for the head commit
        assert m["plan_source"] == "plan-summary bot" and m["plan_source_label"].startswith("From the plan-summary bot")
        ps = m["plan_summary"]
        assert ps["row_label"] == "PROD: 1 destroy outside expected churn" and ps["tone"] == "bad"
        assert [e["label"] for e in ps["envs"]] == ["DEV", "STAGING", "PROD"]  # configured order
        prod = ps["envs"][2]
        assert [x["action"] for x in prod["counts"]] == ["add", "update", "replace", "destroy", "import", "forget"]
        assert prod["rows"][0]["action"] == "destroy"  # destroys on top
        assert prod["addresses"]["destroy"] == ["module.waf.aws_wafv2_ip_set.legacy_allow"]
        assert ps["note_url"].startswith("https://gitlab.example.com/") and "#note_" in ps["note_url"]
        assert any(x["address"] == "module.waf.aws_wafv2_ip_set.legacy_allow" for x in m["changes"])
        broken = c.get("/api/mrs/messaging-906", headers=MAX).json()["plan_summary"]
        assert broken["row_label"] == "couldn't read the plan for PROD"
        assert next(e for e in broken["envs"] if e["label"] == "PROD")["counts"] == []  # never zeros


def test_older_push_falls_back_and_flags(tmp_path) -> None:  # noqa: ANN001 - B-7
    with _client(tmp_path) as c:
        m = c.get("/api/mrs/storage-301", headers=MAX).json()
        assert m["plan_source"] == "estimated"  # an older note is never the source
        assert m["plan_summary"]["covers_head"] is False
        assert "Plan is from an older push" in m["bots"]["reasons"]


def test_queue_plan_column_and_churn_reason(tmp_path) -> None:  # noqa: ANN001 - B-8
    with _client(tmp_path) as c:
        q = {i["ref"]: i for i in c.get("/api/queue", headers=MAX).json()["items"]}
        assert q["!150"]["plan_label"] == "PROD · 1 destroy"
        assert q["!150"]["status"] == {"kind": "churn_destroy", "label": "Outside churn · PROD", "tone": "red"}
        m = c.get("/api/mrs/edge-150", headers=MAX).json()
        assert "Destroy outside expected churn in PROD" in m["bots"]["reasons"]
        assert q["!906"]["plan_label"] == "PROD · couldn't read"
        assert q["!301"]["plan_label"] == "PROD · older push"
        rows = {r["ref"]: r for r in c.get("/api/mrs", headers=MAX, params={"state": "open"}).json()["items"]}
        assert rows["!150"]["plan_label"] == "PROD · 1 destroy" and "churn_destroy" in rows["!150"]["flags"]


def test_destroy_watch_uses_the_note_on_the_head_commit(tmp_path) -> None:  # noqa: ANN001 - B-8
    with _client(tmp_path) as c:
        m = c.get("/api/mrs/edge-150", headers=MAX).json()
        risky = [x for x in m["changes"] if x["action"] == "delete"]
        assert risky and risky[0]["risk"] == "Medium"  # rated for PROD, the section it came from


def test_connections_row(tmp_path) -> None:  # noqa: ANN001 - B-9
    with _client(tmp_path) as c:
        row = next(s for s in c.get("/api/connections", headers=MAX).json()["systems"] if s["key"] == "plan_bot")
        assert row["name"] == "Plan-summary bot" and row["action"] == "View parser"
        assert row["status"] == "warn" and any("1 of" in ln["text"] and "unreadable" in ln["text"]
                                               for ln in row["lines"])


def test_reparse_reads_the_stored_note() -> None:  # B-6
    from datetime import UTC, datetime

    from mergeduty.domain.bots import BotsConfig
    from mergeduty.services.bots import apply_parsers
    from mergeduty.services.state import BotData, RawNote
    bot = BotData(raw={"plan_summary": RawNote(id=1, author="plan-bot", body=SHAPE,
                                               updated_at=datetime(2026, 12, 7, tzinfo=UTC))})
    assert apply_parsers(bot, BotsConfig(), pcfg=CFG)
    assert bot.plan_summary is not None and bot.raw["plan_summary"].parser_version == P.PARSER_VERSION
    assert bot.plan_summary.to_domain().envs[2].outside_churn == 1
