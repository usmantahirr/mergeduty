"""Message templates (docs/MESSAGE-TEMPLATES.md): every default passes its checks, renders to its snapshot, and
the validator catches what it must."""

import os
from dataclasses import replace
from pathlib import Path

import pytest

from mergeduty.config import settings
from mergeduty.domain.render import engine
from mergeduty.domain.render.fields import FIELD_NAMES
from mergeduty.services import templates as tpl
from mergeduty.services.facts import Ctx
from mergeduty.services.sample import load_sample
from mergeduty.services.seed import seed

SNAP = Path(__file__).parent / "snapshots"


@pytest.fixture(scope="module")
def ctx() -> Ctx:
    sample = load_sample(str(settings.sample_dir))
    return Ctx(seed(sample), sample, {})


@pytest.mark.parametrize("tid", sorted(tpl.defaults()))
def test_default_passes_checks_and_matches_snapshot(ctx: Ctx, tid: str) -> None:
    t = tpl.defaults()[tid]
    checks, slack, email = tpl.check(ctx, t)
    assert all(c.ok for c in checks), [c for c in checks if not c.ok]
    text = "\n".join(slack) + "\n--- email ---\n" + "\n".join(email) + "\n"
    snap = SNAP / f"{tid}.txt"
    if os.environ.get("UPDATE_SNAPSHOTS") or not snap.exists():
        SNAP.mkdir(exist_ok=True)
        snap.write_text(text)
    assert text == snap.read_text()


def test_unknown_field_is_caught(ctx: Ctx) -> None:
    t = replace(tpl.defaults()["new_mr_dm"], body="Hello {{ mr.reff }}")
    checks, _, _ = tpl.check(ctx, t)
    assert not next(c for c in checks if c.key == "fields").ok


def test_empty_field_without_guard_fails_render(ctx: Ctx) -> None:
    fields = tpl.example_fields(ctx, "morning_dm_master", "slack")
    fields["secondary"] = None
    with pytest.raises(Exception):  # noqa: B017 - StrictUndefined
        engine.render("Backup: {{ secondary.first_name }}", fields)
    assert engine.render("Backup: {{ secondary.first_name | default('nobody') }}", fields) == ["Backup: nobody"]


def test_locked_template_keeps_required_fields(ctx: Ctx) -> None:
    t = replace(tpl.defaults()["critical_destroy_alert"], body="Something was destroyed in {{ mr.ref }}.")
    checks, _, _ = tpl.check(ctx, t)
    assert not next(c for c in checks if c.key == "required").ok


def test_line_limit_and_broadcast_and_voice(ctx: Ctx) -> None:
    t = replace(tpl.defaults()["morning_dm_master"], body="\n".join(["line"] * 9))
    assert not next(c for c in tpl.check(ctx, t)[0] if c.key == "lines").ok
    t = replace(tpl.defaults()["daily_channel_post"], body="@here {{ master.mention }} {{ queue.count }}")
    assert not next(c for c in tpl.check(ctx, t)[0] if c.key == "no_broadcast").ok
    t = replace(tpl.defaults()["daily_channel_post"], body="Go team! {{ master.mention }} {{ queue.count }}")
    assert not next(c for c in tpl.check(ctx, t)[0] if c.key == "voice").ok


def test_field_values_are_escaped_for_slack() -> None:
    assert engine.render("{{ mr.title }}", {"mr": {"title": "a <b> & c"}}) == ["a &lt;b&gt; &amp; c"]
    assert engine.render("{{ mr.title }}", {"mr": {"title": "a <b>"}}, mode="email") == ["a <b>"]


def test_mentions_are_names_in_email(ctx: Ctx) -> None:
    f = tpl.example_fields(ctx, "daily_channel_post", "email")
    assert "<@" not in "".join(engine.render(tpl.defaults()["daily_channel_post"].body, f, "email"))


def test_every_field_in_the_catalogue_is_documented() -> None:
    doc = (Path(__file__).resolve().parents[2] / "docs" / "MESSAGE-TEMPLATES.md").read_text()
    prefixes = {n.split(".")[0] for n in FIELD_NAMES}
    for p in prefixes:
        assert f"`{p}." in doc, p



def test_stray_brace_is_named_plainly(ctx: Ctx) -> None:
    """Interaction QA 8 Dec: a lone { gets a message in the user's words, not Jinja's."""
    body = tpl.defaults()["morning_dm_master"].body.replace(
        "No reviews need you right now.", "No reviews need you right now.{")
    checks, _, _ = tpl.check(ctx, replace(tpl.defaults()["morning_dm_master"], body=body))
    syntax = next(c for c in checks if c.key == "syntax")
    assert not syntax.ok and syntax.detail == "A { on its own can't be used. Pick a field or remove it."


def test_field_kinds_group_swappable_fields() -> None:
    """Template editor, 8 Dec: "Swap for" lists same-kind fields first; kinds are computed from the catalogue."""
    from mergeduty.domain.render.fields import FIELDS, field_kind
    kinds = {f.name: field_kind(f) for f in FIELDS}
    assert kinds["master.first_name"] == kinds["secondary.mention"] == "person"
    assert kinds["queue.count"] == "number" and kinds["queue.oldest.wait"] == "duration"
    assert kinds["queue.oldest.ref"] == "mr" and kinds["queue.attention"] == "list"
    assert kinds["rotation.name"] == "text"


def test_dw7_on_duty_and_backup_wording() -> None:
    """DW-7 (14 Dec): messages say "on duty" and "backup"; no "merge master", "secondary" or "primary" left."""
    import re

    for snap in SNAP.glob("*.txt"):
        text = snap.read_text()
        assert not re.search(r"merge master|\bsecondary\b|\bprimary\b", text, re.I), snap.name
