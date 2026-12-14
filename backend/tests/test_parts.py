"""Templates redesign (8 Dec): a body as parts. Conditions are fixed, words are editable, and the body round-trips."""

from pathlib import Path

import yaml
from hypothesis import given
from hypothesis import strategies as st

from mergeduty.domain.render import parts

TEMPLATES = Path(__file__).resolve().parents[1] / "src" / "mergeduty" / "templates"


def bodies() -> dict[str, dict]:
    return {p.stem: yaml.safe_load(p.read_text()) for p in sorted(TEMPLATES.glob("*.yaml"))}


def test_every_template_round_trips() -> None:
    for tid, t in bodies().items():
        ps = parts.split(t["body"], required=t["required_fields"], locked=t["locked"],
                         status_line=t.get("status_line", False))
        assert parts.join(ps) == t["body"], tid


def test_morning_master_parts_match_the_design() -> None:
    t = bodies()["morning_dm_master"]
    ps = [p for p in parts.split(t["body"]) if p.kind != "fixed"]
    assert [p.tag for p in ps] == ["Always", "If there are open MRs", "If something needs attention"]
    assert ps[1].else_text == "No reviews need you right now."
    assert ps[2].repeat
    assert "{% if" not in ps[1].text and "{% else" not in (ps[1].else_text or "")


def test_locked_parts_hold_required_fields() -> None:
    t = bodies()["critical_destroy_alert"]
    ps = [p for p in parts.split(t["body"], required=t["required_fields"], locked=True) if p.kind != "fixed"]
    assert ps[0].locked and ps[0].tag == "Always"
    assert [p.tag for p in ps[1:3]] == ["If the destroy wasn't declared", "If the plan can't be trusted"]


def test_status_line_is_its_own_part() -> None:
    t = bodies()["mr_post"]
    ps = parts.split(t["body"], status_line=True)
    assert ps[-1].tag == "Status line, rewritten on every change"
    assert parts.join(ps) == t["body"]


def test_editing_words_keeps_the_conditions() -> None:
    body = "Hi.\n{% if queue.oldest %}\nOld.\n{% else %}\nNone.\n{% endif %}\n"
    ps = parts.split(body)
    edited = [parts.Part(**{**p.__dict__, "text": "Oldest one waits."}) if p.kind == "if" else p for p in ps]
    assert parts.join(edited) == "Hi.\n{% if queue.oldest %}\nOldest one waits.\n{% else %}\nNone.\n{% endif %}\n"


def test_inline_condition_stays_in_the_words() -> None:
    body = "Hello{% if x %} there{% endif %}.\n"
    ps = parts.split(body)
    assert [p.kind for p in ps] == ["always"] and parts.join(ps) == body


@given(st.lists(st.sampled_from(["Line {{ a.b }}\n", "\n", "{% if a %}\nx\n{% endif %}\n",
                                 "{% if a %}y{% else %}z{% endif %}\n", "{% for i in l %}\n{{ i }}\n{% endfor %}\n",
                                 "t{% if q %}u{% endif %}v\n"]), max_size=8))
def test_round_trip_any_mix(chunks: list[str]) -> None:
    body = "".join(chunks)
    assert parts.join(parts.split(body)) == body
