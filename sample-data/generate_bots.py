"""Sample data for the bots a team already has (docs/EXISTING-BOTS.md), written to out/bots.json.

Runs after generate.py and leaves its files untouched: it only adds
- the repo modes (two repos taken over, three watching) and three watching repos,
- one open MR per watching repo, with reviewers picked by the older bot,
- per-MR bot data for every MR: diff stats, approvals, pushes, committers, the change-management note and label,
  the code-review note with its sha marker, the review-effort label, the pipeline.

Special cases the demo needs (EXISTING-BOTS §6): an approval reset by a push (!917), a reviewer who committed (!920),
a code review on an older commit (!918), a change-management check older than the latest push (!624). Notes come
as GitLab returns them (addendum 267af06): system notes for pushes and review requests, and the bots' notes. On
storage!301 the CM label is missing, so the score comes from the note; on observability!412 the CM note can't be
read at all. storage is the pilot repo: watched, and no mergeduty-plan job yet, so its destroys are estimated.
Everything is deterministic: each MR seeds its own generator from its key.

Run: python sample-data/generate_bots.py
"""

from __future__ import annotations

import hashlib
import json
import random
from datetime import datetime, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parent / "out"

# Generic bot identities (the company fork puts its real usernames in config, never here).
REVIEWER_BOT = "reviewer-bot"
CM_BOT = "cm-bot"
REVIEW_BOT = "claude-review-bot"
MARKER = "review-bot"

WATCHING = [
    {"id": "storage", "path": "infra/storage-terraform"},
    {"id": "observability", "path": "infra/observability-terraform"},
    {"id": "edge", "path": "infra/edge-terraform"},
]

WATCHING_MRS = [
    {"repo": "storage", "iid": 301, "title": "Raise retention on billing exports bucket", "author": "rex",
     "ready_at": "2026-12-04T10:00:00+01:00", "area": "billing", "env": "prod", "ticket": "ABC-701",
     "reviewers": ["bo", "fay"], "approved_by": []},
    {"repo": "observability", "iid": 412, "title": "Add alarm for support queue depth", "author": "mia",
     "ready_at": "2026-12-07T07:55:00+01:00", "area": "support", "env": "staging", "ticket": "ABC-702",
     "reviewers": ["cy", "dee"], "approved_by": []},
    {"repo": "edge", "iid": 150, "title": "Tighten identity WAF rule", "author": "tia",
     "ready_at": "2026-12-03T14:00:00+01:00", "area": "identity", "env": "prod", "ticket": "ABC-703",
     "reviewers": ["hal", "ivy"], "approved_by": ["ivy"]},
]

# Tickets for the watched MRs, titled after the MR they belong to (the history's tickets are left alone).
TICKETS = [
    {"key": "ABC-701", "title": "Keep billing exports for 13 months", "status": "In Review"},
    {"key": "ABC-702", "title": "Alert when the support queue backs up", "status": "In Progress"},
    {"key": "ABC-703", "title": "Tighten the identity WAF rule for login", "status": "In Review"},
]

CM_ITEMS = ["Valid description", "Ticket keys referenced", "Approval rule met", "Risk level taken from the tickets"]
def verdict_for(findings: list[dict]) -> str:
    """The review's verdict line follows its own open findings, so the summary, the card and the counts agree."""
    sev = {f.get("severity_hint") for f in findings if not f.get("resolved")}
    if "high" in sev:
        return "Needs changes: a high finding is open, see the inline thread."
    if "medium" in sev:
        return "One issue to fix before merging: see the inline thread."
    if "low" in sev:
        return "No blocking findings. Small suggestions inline."
    return "No findings."


def watched_review(mr: dict) -> list[dict]:
    """Watched MRs have no review in the history fixture: one summary and one inline thread, like the others."""
    key = f"{mr['repo']}-{mr['iid']}"
    at = iso(dt(mr["ready_at"]) + timedelta(minutes=8))
    path = mr["changed_paths"][-1]
    return [
        {"id": f"{key}-review", "author": REVIEW_BOT, "kind": "note", "created_at": at,
         "body": f"## Claude review: {mr['title']}\n\n### High (0)\n\n### Medium (1)\n- Unpinned module version "
                 f"(`{path}`)\n\n### Low (0)"},
        {"id": f"{key}-d0", "author": REVIEW_BOT, "kind": "discussion", "created_at": at, "path": path, "line": 4,
         "severity_hint": "medium", "resolved": False,
         "body": "**Medium:** Unpinned module version. Pin it so the plan doesn't change under you."},
    ]


def sha(key: str, n: int = 0) -> str:
    return hashlib.sha1(f"{key}:{n}".encode()).hexdigest()[:12]


def dt(s: str) -> datetime:
    return datetime.fromisoformat(s)


def iso(d: datetime) -> str:
    return d.isoformat()


def cm_note(score: int, ticket: str | None, risk: str) -> str:
    lines = ["**Change management**", f"Score: {score}/5", f"Tickets: {ticket or 'none'}", f"Risk level: {risk}", ""]
    lines += [f"- [{'x' if i < score - 1 else ' '}] {item}" for i, item in enumerate(CM_ITEMS)]
    return "\n".join(lines)


UNREADABLE_CM = "Change management run finished. Details are in the attached report."


def note(i: int, author: str, body: str, at: datetime, system: bool = False) -> dict:
    return {"id": i, "author": author, "body": body, "system": system, "created_at": iso(at), "updated_at": iso(at)}


def review_note(head: str, verdict: str) -> str:
    return f"<!-- {MARKER}:summary -->\n**Verdict:** {verdict}\n\nFiles reviewed: 3\n<!-- {MARKER}:sha={head} -->"


def signals(mr: dict, review: list[dict]) -> dict:
    key = f"{mr['repo']}!{mr['iid']}"
    rng = random.Random(key)
    ready = dt(mr["ready_at"])
    adds = rng.choice([12, 30, 48, 90, 140, 260, 420, 610, 1200])
    dels = rng.randint(0, adds // 2)
    pushes = [ready - timedelta(minutes=20)]
    head = sha(key, 0)
    approvals = [{"person": e["actor"], "at": e["at"]} for e in mr.get("events", []) if e["kind"] == "approval"]
    approvals += [{"person": p, "at": iso(ready + timedelta(hours=3))} for p in mr.get("approved_by", [])]
    score = rng.choice([2, 3, 3, 4, 4, 5])
    cm_at = ready - timedelta(minutes=10)
    review_head = head
    committers = [mr["author"]]
    if key == "messaging!917":  # approval reset by a push
        approvals = [{"person": "dee", "at": "2026-12-04T17:10:00+01:00"}]
        pushes.append(dt("2026-12-07T08:20:00+01:00"))
        head = sha(key, 1)
        review_head = head
        cm_at = dt("2026-12-07T08:25:00+01:00")
    if key == "messaging!920":  # the reviewer has committed to the MR
        committers = [mr["author"], "dee"]
    if key == "messaging!918":  # code review is for an older commit
        pushes.append(dt("2026-12-04T17:40:00+01:00"))
        review_head = sha(key, 0)
        head = sha(key, 1)
        cm_at = dt("2026-12-04T17:45:00+01:00")
    if key == "network!624":  # change-management check ran before the latest push
        pushes.append(dt("2026-12-04T11:30:00+01:00"))
        head = sha(key, 1)
        review_head = head
    effort = rng.choice(["low", "medium", "medium", "high"])
    risk = rng.choice(["low", "medium", "medium", "high"])
    nid = int(sha(key, 7)[:6], 16)
    notes = [note(nid + k, mr["author"], "added 1 commit", p, system=True) for k, p in enumerate(pushes)]
    if mr.get("reviewers"):  # the older bot's pick, as GitLab records it
        asked = " and ".join(f"@{r}" for r in mr["reviewers"])
        notes.append(note(nid + 10, REVIEWER_BOT, f"requested review from {asked}", ready + timedelta(minutes=1),
                          system=True))
    cm_body = UNREADABLE_CM if key == "observability!412" else cm_note(score, mr.get("ticket"), risk)
    notes.append(note(nid + 20, CM_BOT, cm_body, cm_at))
    if review:  # the marker note mirrors the same review record (no review, no note)
        threads = [r for r in review if r.get("kind") == "discussion"]
        notes.append(note(nid + 30, REVIEW_BOT, review_note(review_head, verdict_for(threads)),
                          ready + timedelta(minutes=8)))
    labels = [f"review-effort::{effort}"]
    if key not in ("storage!301", "observability!412"):  # the CM bot's label is missing on these two
        labels.append(f"CM Score {score}/5")
    out = {
        "additions": adds, "deletions": dels, "files": rng.randint(1, max(1, adds // 25)),
        "head_sha": head, "approvals_required": 1, "approvals": approvals, "committers": committers,
        "pipeline": "passed" if mr["state"] != "opened" else rng.choice(["passed", "passed", "running"]),
        "labels": labels, "notes": notes,
    }
    if key == "storage!301":  # pilot repo, no plan job: destroys estimated from the diff
        out["estimated_changes"] = [{"address": "module.billing.aws_s3_bucket.exports_archive", "type": "aws_s3_bucket",
                                     "action": "delete"}]
    return out


def watching_mr(w: dict) -> dict:
    base = (f"## Summary\n{w['title']}.\n\n## Ticket\n{w['ticket']}\n\n## Areas\n{w['area']}\n\n## Environments\n"
            f"{w['env']}\n\n## Expected destroys or replacements\nnone\n\n## Test evidence\nPlan reviewed in staging."
            f"\n\n## Rollback plan\nRevert this MR and re-apply.\n\n## Dependent MRs\nnone")
    ready = dt(w["ready_at"])
    return {
        "repo": w["repo"], "iid": w["iid"], "title": w["title"], "author": w["author"], "state": "opened",
        "draft": False, "scenario": "watching", "created_at": w["ready_at"], "ready_at": w["ready_at"],
        "target_branch": "main", "web_url": f"https://gitlab.example.com/infra/{w['repo']}-terraform/-/merge_requests/"
        f"{w['iid']}", "description": base,
        "changed_paths": [f"lobs/{w['area']}/{w['env']}/main.tf", "modules/shared/main.tf"], "ticket": w["ticket"],
        "expected_missing": [], "declared_destroys": [], "assignments": [],
        "events": [{"kind": "review_requested", "actor": REVIEWER_BOT, "at": iso(ready + timedelta(minutes=1)),
                    "note": ", ".join(w["reviewers"])}],
        "reviewers": w["reviewers"], "approved_by": w["approved_by"],
    }


def main() -> None:
    repos = json.loads((OUT / "repos.json").read_text())
    base = repos[0]
    watching_repos = [{**base, "id": w["id"], "project_path": w["path"],
                       "token_ref": "env:GITLAB_TOKEN"} for w in WATCHING]
    mrs = [watching_mr(w) for w in WATCHING_MRS]
    all_mrs = json.loads((OUT / "merge_requests.json").read_text()) + mrs
    reviews = json.loads((OUT / "review_bot_notes.json").read_text())
    extra_reviews = {f"{m['repo']}!{m['iid']}": watched_review(m) for m in mrs}
    reviews = {**reviews, **extra_reviews}
    out = {
        "bots": {"reviewer_bot": [REVIEWER_BOT], "change_management": [CM_BOT], "code_review": [REVIEW_BOT],
                 "marker_prefix": MARKER},
        "modes": {"network": {"mode": "taken_over", "since": "2026-11-09T09:00:00+01:00", "by": "max"},
                  "messaging": {"mode": "taken_over", "since": "2026-11-09T09:00:00+01:00", "by": "max"},
                  **{w["id"]: {"mode": "watching"} for w in WATCHING},
                  "storage": {"mode": "watching", "pilot": True, "plan_job": False}},
        "repos": watching_repos,
        "merge_requests": mrs,
        "signals": {f"{m['repo']}!{m['iid']}": signals(m, reviews.get(f"{m['repo']}!{m['iid']}", []))
                    for m in all_mrs},
        "review_bot_notes": extra_reviews,
        "tickets": [{**t, "body": t["title"] + ".", "url": f"https://jira.example.com/browse/{t['key']}"}
                    for t in TICKETS],
    }
    (OUT / "bots.json").write_text(json.dumps(out, indent=1) + "\n")
    print(f"bots.json: {len(out['signals'])} MRs with bot data, {len(mrs)} watching MRs")


if __name__ == "__main__":
    main()
