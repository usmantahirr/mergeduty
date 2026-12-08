"""Slack delivery modes through the API (PRD N-11..N-16): switching, rendering per mode, the webhook payload,
action links that never act on load, retry with backoff and dead letters, and off mode routing DMs to email."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mergeduty.config import Settings
from mergeduty.integrations import slack_webhook
from mergeduty.main import create_app

MAX = {"X-MergeDuty-Role": "manager", "X-MergeDuty-User": "max"}
DEE = {"X-MergeDuty-Role": "engineer", "X-MergeDuty-User": "dee"}
ELI = {"X-MergeDuty-Role": "engineer", "X-MergeDuty-User": "eli"}
URL_CH = "https://hooks.slack.com/triggers/T000/111/chanAAAA"
URL_DM = "https://hooks.slack.com/triggers/T000/222/dmsBBBB"


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    fake = slack_webhook.fake()
    fake.posts.clear()
    fake.fail = 0
    app = create_app(Settings(state_file=tmp_path / "state.json", web_dir=tmp_path / "none"))
    with TestClient(app) as c:
        yield c


def webhook_mode(client: TestClient) -> None:
    for key, url in (("channel", URL_CH), ("dm", URL_DM)):
        assert client.put(f"/api/settings/slack/webhooks/{key}", json={"url": url}, headers=MAX).status_code == 200
    assert client.put("/api/settings/slack", json={"mode": "webhook"}, headers=MAX).status_code == 200


def test_mode_switch_is_manager_only_and_audited(client: TestClient) -> None:  # N-11
    assert client.get("/api/settings", headers=MAX).json()["rotation"]["slack_mode"] == "app"  # the demo seed
    assert client.put("/api/settings/slack", json={"mode": "off"}, headers=DEE).status_code == 403
    r = client.put("/api/settings/slack", json={"mode": "off"}, headers=MAX).json()
    assert r["message"].startswith("Slack: Off.")
    assert client.get("/api/settings", headers=MAX).json()["rotation"]["slack_mode"] == "off"
    audit = client.get("/api/audit", headers=MAX).json()
    rows = audit["rows"] if isinstance(audit, dict) else audit
    assert any(a["action"] == "slack.mode" for a in rows)


def test_fresh_install_default_is_off() -> None:  # N-11
    from mergeduty.services.state import RotationSettings
    assert RotationSettings.model_fields["slack_mode"].default == "off"


def test_webhook_urls_are_masked_and_validated(client: TestClient) -> None:  # N-12
    assert client.put("/api/settings/slack/webhooks/dm", json={"url": "https://example.com/x"},
                      headers=MAX).status_code == 400
    webhook_mode(client)
    body = client.get("/api/settings", headers=MAX).text
    assert URL_DM not in body and URL_CH not in body
    hooks = {h["key"]: h["masked"] for h in client.get("/api/settings", headers=MAX).json()["slack_webhooks"]}
    assert hooks == {"channel": "hooks.slack.com/…AAAA", "dm": "hooks.slack.com/…BBBB"}
    assert URL_DM not in client.get("/api/audit", headers=MAX).text


def test_webhook_payload_and_links(client: TestClient) -> None:  # N-12, N-13
    webhook_mode(client)
    r = client.post("/api/demo/inject", json={"scenario": "complete", "count": 1}, headers=MAX)
    assert r.status_code == 200, r.text
    posts = slack_webhook.fake().posts
    assert posts, "nothing went to the webhook"
    for url, payload in posts:
        assert url in (URL_CH, URL_DM)
        assert set(payload) == {"text", "user", "link"}
    dm = next(p for u, p in posts if u == URL_DM)
    assert dm["user"].startswith("U") and "/mr?id=" in dm["link"]
    assert "&action=take|Take>" in dm["text"]  # the button is a link that names the action
    # The fake Slack shows buttons as links in webhook mode.
    msgs = client.get("/api/slack?person=max", headers=MAX).json()
    assert msgs["mode"] == "webhook"
    sent = [m for m in msgs["channel"] if m["delivery"] == "webhook"]
    assert sent and all(b["url"] for m in sent for b in m["buttons"])


def test_thread_update_is_a_new_post_in_webhook_mode(client: TestClient) -> None:  # N-12
    webhook_mode(client)
    r = client.post("/api/demo/inject", json={"scenario": "complete", "count": 1}, headers=MAX)
    ref = r.json()["message"].split(": ")[1].rstrip(".")
    mr_id = next(i["id"] for i in client.get("/api/queue", headers=MAX).json()["items"] if i["ref"] == ref)
    assert client.post(f"/api/mrs/{mr_id}/take", json={}, headers=ELI).status_code == 200
    channel = client.get("/api/slack?person=max", headers=MAX).json()["channel"]
    upd = next(m for m in channel if m["kind"] == "mr_thread_update")
    assert upd["thread_of"] is None and upd["lines"][0].startswith(f"Update on {ref}: ")
    post = next(m for m in channel if m["kind"] == "mr_post")
    assert not post["edited"]  # a webhook post can't be edited; the update is its own post


def test_action_link_opens_without_acting(client: TestClient) -> None:  # N-13
    """The link opens /mr?id=…&action=take; loading the MR (what the page does) changes nothing."""
    before = client.get("/api/demo", headers=MAX).json()["version"]
    mr_id = client.get("/api/queue", headers=MAX).json()["items"][0]["id"]
    client.get(f"/api/mrs/{mr_id}", headers=DEE, params={"action": "take"})
    assert client.get("/api/demo", headers=MAX).json()["version"] == before


def test_retry_with_backoff_then_dead_letter(client: TestClient) -> None:  # N-14
    webhook_mode(client)
    fake = slack_webhook.fake()
    fake.fail = 100
    client.post("/api/connections/slack/test", headers=MAX)  # one DM to Max through the DM webhook
    s = client.get("/api/connections", headers=MAX).json()["slack"]
    assert s["retrying"] == 1 and not s["dead_letters"]
    for _ in range(6):  # each next morning moves the clock past every backoff step
        client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    s = client.get("/api/connections", headers=MAX).json()["slack"]
    dead = s["dead_letters"]
    assert dead and dead[-1]["attempts"] == 5 and dead[-1]["error"] == "HTTP 503"
    row = next(x for x in client.get("/api/connections", headers=MAX).json()["systems"] if x["key"] == "slack")
    assert row["status"] == "warn" and "not delivered" in row["lines"][-1]["text"]
    fake.fail = 0
    r = client.post(f"/api/connections/slack/deliveries/{dead[-1]['id']}/retry", headers=MAX).json()
    assert r["message"] == "Sent."


def test_send_test_per_url(client: TestClient) -> None:  # N-12
    webhook_mode(client)
    r = client.post("/api/connections/slack/webhooks/channel/test", headers=MAX).json()
    assert r["message"] == "Test sent to team channel posts."
    assert slack_webhook.fake().posts[-1][0] == URL_CH


def test_off_mode_sends_dms_by_email_and_posts_stay_on_the_dashboard(client: TestClient) -> None:  # N-15
    client.put("/api/settings/slack", json={"mode": "off"}, headers=MAX)
    client.post("/api/demo/clock", json={"action": "next_morning"}, headers=MAX)
    today = client.get("/api/today", headers=MAX).json()["today"]["master"]["id"]
    s = client.get(f"/api/slack?person={today}", headers=MAX).json()
    new_dms = [m for m in s["dms"] if m["kind"].startswith("morning") and m["day_label"] == "Today"]
    assert not new_dms
    emails = [m for m in s["emails"] if m["kind"].startswith("morning") and m["day_label"] == "Today"]
    assert len(emails) == 1 and not any("<@" in ln for ln in emails[0]["lines"])
    post = [m for m in s["channel"] if m["kind"] == "morning" and m["day_label"] == "Today"]
    assert post and post[0]["delivery"] == "dashboard"
    row = next(x for x in client.get("/api/connections", headers=MAX).json()["systems"] if x["key"] == "slack")
    assert row["status"] == "off" and row["lines"][0]["text"] == "Off · messages go by email"


def test_profile_shows_only_channels_in_this_mode(client: TestClient) -> None:  # N-16
    def chans() -> set[str]:
        p = client.get("/api/profile", headers=DEE).json()
        return {c["channel"] for n in p["notifications"] for c in n["channels"]}
    assert chans() == {"dm", "email"}
    client.put("/api/settings/slack", json={"mode": "off"}, headers=MAX)
    assert chans() == {"email"}


def test_templates_preview_and_checks_follow_the_mode(client: TestClient) -> None:  # N-11, N-12
    d = client.get("/api/templates/mr_thread_update", headers=MAX).json()
    assert d["slack_mode"] == "app" and not d["preview_slack"][0].startswith("Update on")
    assert any(c["label"] == "Under 2500 characters (Slack app)" for c in d["checks"])
    webhook_mode(client)
    d = client.get("/api/templates/mr_thread_update", headers=MAX).json()
    assert d["preview_slack"][0].startswith("Update on !624: ") and "own post" in d["mode_note"]
    assert any(c["label"] == "Under 2000 characters (webhook)" for c in d["checks"])
    client.put("/api/settings/slack", json={"mode": "off"}, headers=MAX)
    d = client.get("/api/templates/new_mr_dm", headers=MAX).json()
    assert d["mode_note"] == "" and d["slack_mode"] == "off"  # the preview shows the email instead
    assert not any(c["key"] == "length" for c in d["checks"])
