"""Generate MergeDuty's demo data. Deterministic: same seed, same files.

Run:  python3 sample-data/generate.py            (stdlib only, Python 3.11+)
Out:  sample-data/out/*.json and sample-data/out/codeowners/*

Story the data tells:
- 12 weeks of history ending on the demo date (Mon 7 Dec 2026, 08:40 Amsterdam).
- Weeks 1-8 are "before MergeDuty": one engineer (Cy) picks up most reviews informally, MRs wait long,
  descriptions often miss fields.
- Weeks 9-12 are "after launch" (9 Nov 2026): daily rotation, faster first review, fewer missing fields.
- About 18 MRs a week per the source requirements, with two spike weeks of 33-34.
- Open MRs on the demo morning cover every demo scenario.
All names, repos, tickets and domains are invented.
"""

from __future__ import annotations

import json
import random
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

SEED = 42
TZ = ZoneInfo("Europe/Amsterdam")
DEMO_NOW = datetime(2026, 12, 7, 8, 40, tzinfo=TZ)
HISTORY_START = date(2026, 9, 14)  # Monday, 12 weeks before the demo week
LAUNCH = date(2026, 11, 9)  # MergeDuty goes live
WORK_START, WORK_END = time(9, 0), time(18, 0)
OUT = Path(__file__).parent / "out"
rng = random.Random(SEED)

# ---------------------------------------------------------------- people

POOL = ["ada", "bo", "cy", "dee", "eli", "fay", "gus", "hal", "ivy"]
FULL = {
    "ada": "Ada Lindqvist", "bo": "Bo Okafor", "cy": "Cy Moreau", "dee": "Dee Tanaka", "eli": "Eli Novak",
    "fay": "Fay Haddad", "gus": "Gus Ferreira", "hal": "Hal Jensen", "ivy": "Ivy Castillo", "max": "Max Weber",
}
AUTHORS = ["kai", "lou", "mia", "ned", "ora", "pia", "rex", "sam", "tia", "uma", "val", "wes"]  # other teams
AUTHOR_TEAMS = {"kai": "payments", "lou": "payments", "mia": "support", "ned": "support", "ora": "partners",
                "pia": "partners", "rex": "billing", "sam": "billing", "tia": "identity", "uma": "identity",
                "val": "support", "wes": "payments"}


def person(handle: str, role: str, team: str) -> dict:
    name = FULL.get(handle, handle.capitalize() + " Example")
    return {
        "id": handle, "display_name": name, "email": f"{handle}@example.com", "git_username": handle,
        "git_user_id": 1000 + sum(map(ord, handle)), "chat_user_id": f"UDEMO{handle.upper():0<6}"[:11],
        "calendar_id": f"{handle}@example.com", "role": role, "team": team, "active": True,
    }


# ---------------------------------------------------------------- calendar

def easter(y: int) -> date:  # Anonymous Gregorian algorithm
    a, b, c = y % 19, y // 100, y % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    month = (h + l_ - 7 * m + 114) // 31
    day = ((h + l_ - 7 * m + 114) % 31) + 1
    return date(y, month, day)


def nl_holidays(y: int) -> list[tuple[date, str]]:
    e = easter(y)
    kings = date(y, 4, 27) if date(y, 4, 27).weekday() != 6 else date(y, 4, 26)
    return [
        (date(y, 1, 1), "New Year's Day"), (e - timedelta(2), "Good Friday"), (e, "Easter Sunday"),
        (e + timedelta(1), "Easter Monday"), (kings, "King's Day"), (date(y, 5, 5), "Liberation Day"),
        (e + timedelta(39), "Ascension Day"), (e + timedelta(49), "Whit Sunday"),
        (e + timedelta(50), "Whit Monday"), (date(y, 12, 25), "Christmas Day"), (date(y, 12, 26), "Boxing Day"),
    ]


HOLIDAYS = {d: n for y in (2026, 2027) for d, n in nl_holidays(y)}


def is_workday(d: date) -> bool:
    return d.weekday() < 5 and d not in HOLIDAYS


def workdays(start: date, end: date) -> list[date]:
    out, d = [], start
    while d <= end:
        if is_workday(d):
            out.append(d)
        d += timedelta(1)
    return out


def add_business_minutes(start: datetime, minutes: int) -> datetime:
    t = start
    while minutes > 0:
        if not is_workday(t.date()) or t.time() >= WORK_END:
            nxt = t.date() + timedelta(1)
            while not is_workday(nxt):
                nxt += timedelta(1)
            t = datetime.combine(nxt, WORK_START, TZ)
            continue
        if t.time() < WORK_START:
            t = datetime.combine(t.date(), WORK_START, TZ)
        left_today = int((datetime.combine(t.date(), WORK_END, TZ) - t).total_seconds() // 60)
        step = min(left_today, minutes)
        t += timedelta(minutes=step)
        minutes -= step
    return t


# Out of office: (person, first day, last day, title)
OOO = [
    ("fay", date(2026, 12, 14), date(2026, 12, 18), "Out of office: holiday"),
    ("gus", date(2026, 12, 7), date(2026, 12, 7), "Out of office: dentist and school run"),
    ("dee", date(2026, 10, 19), date(2026, 10, 23), "Out of office"),
    ("hal", date(2026, 11, 16), date(2026, 11, 20), "Out of office: conference"),
    ("ivy", date(2026, 12, 21), date(2027, 1, 1), "Out of office: winter break"),
    ("bo", date(2026, 12, 24), date(2026, 12, 31), "Out of office"),
    ("eli", date(2026, 11, 27), date(2026, 11, 27), "Out of office: moving house"),
]


def is_out(handle: str, d: date) -> bool:
    return any(p == handle and a <= d <= b for p, a, b, _ in OOO)


# ---------------------------------------------------------------- repos

AREAS = ["billing", "support", "partners", "payments", "identity"]
ENVS = ["dev", "staging", "prod"]
REPOS = [
    {"id": "network", "host": "gitlab.example.com", "project_path": "infra/network-terraform",
     "modules": ["vpc_endpoints", "security_groups", "dns", "load_balancers"]},
    {"id": "messaging", "host": "gitlab.example.com", "project_path": "infra/messaging-terraform",
     "modules": ["queues", "topics", "workers", "archives", "access_profiles"]},
]
REQUIRED = ["summary", "ticket", "areas", "environments", "expected_destroys", "test_evidence",
            "rollback_plan", "dependent_mrs"]
HEADINGS = {"summary": "Summary", "ticket": "Ticket", "areas": "Areas", "environments": "Environments",
            "expected_destroys": "Expected destroys or replacements", "test_evidence": "Test evidence",
            "rollback_plan": "Rollback plan", "dependent_mrs": "Dependent MRs"}
RESOURCES = {
    "vpc_endpoints": ["aws_vpc_endpoint", "aws_security_group_rule"],
    "security_groups": ["aws_security_group", "aws_security_group_rule"],
    "dns": ["aws_route53_record", "aws_route53_zone"],
    "load_balancers": ["aws_lb_listener_rule", "aws_lb_target_group"],
    "queues": ["aws_sqs_queue", "aws_sqs_queue_policy"],
    "topics": ["aws_sns_topic", "aws_sns_topic_subscription"],
    "workers": ["aws_lambda_function", "aws_cloudwatch_log_group", "aws_iam_role_policy"],
    "archives": ["aws_s3_bucket", "aws_s3_bucket_lifecycle_configuration"],
    "access_profiles": ["aws_iam_role", "aws_iam_policy", "aws_iam_role_policy_attachment"],
}
VERBS = {
    "vpc_endpoints": ["Add endpoint for {a} exports", "Restrict endpoint policy for {a}"],
    "security_groups": ["Open egress for {a} workers", "Tighten ingress rules for {a}"],
    "dns": ["Add internal record for {a} service", "Move {a} alias to new balancer"],
    "load_balancers": ["Route {a} health checks to new target group", "Add listener rule for {a} API"],
    "queues": ["Add dead-letter queue for {a}", "Raise visibility timeout on {a} queue"],
    "topics": ["Subscribe {a} worker to order events", "Add alert topic for {a}"],
    "workers": ["Bump {a} worker memory", "Add retry worker for {a}"],
    "archives": ["Shorten {a} archive retention", "Add archive bucket for {a} transcripts"],
    "access_profiles": ["Add access profile for {a} agents", "Narrow {a} role permissions"],
}


# ---------------------------------------------------------------- MRs

@dataclass
class MR:
    repo: str
    iid: int
    title: str
    author: str
    area: str
    envs: list[str]
    module: str
    created: datetime
    ticket: str | None
    missing: list[str]
    changes: list[dict]
    declared_destroys: list[str]
    findings: dict
    scenario: str = "normal"
    events: list[dict] = field(default_factory=list)
    state: str = "merged"
    assignments: list[dict] = field(default_factory=list)
    decision: dict | None = None


iid_counter = {"network": 500, "messaging": 800}
ticket_counter = [100]
tickets: dict[str, dict] = {}


def make_changes(module: str, area: str, n_destroy: int, n_replace: int) -> list[dict]:
    types = RESOURCES[module]
    changes = []
    for i in range(rng.randint(1, 4)):
        t = rng.choice(types)
        changes.append({"address": f"module.{area}.{t}.{module}_{i}", "type": t, "actions": [rng.choice(["create", "update"])]})
    for i in range(n_destroy):
        t = rng.choice(types)
        changes.append({"address": f"module.{area}.{t}.legacy_{i}", "type": t, "actions": ["delete"]})
    for i in range(n_replace):
        t = rng.choice(types)
        changes.append({"address": f"module.{area}.{t}.renamed_{i}", "type": t, "actions": ["delete", "create"]})
    return changes


def new_ticket(title: str, area: str, rollback_in_ticket: bool) -> str:
    ticket_counter[0] += 1
    key = f"ABC-{ticket_counter[0]}"
    body = f"Request from the {area} team: {title.lower()}."
    if rollback_in_ticket:
        body += "\n\nRollback: revert the MR and re-apply; no data is lost."
    tickets[key] = {"key": key, "title": title, "status": rng.choice(["In Progress", "In Review", "To Do"]),
                    "body": body, "url": f"https://jira.example.com/browse/{key}"}
    return key


def make_mr(repo: dict, created: datetime, missing_rate: float, scenario: str = "normal") -> MR:
    module = rng.choice(repo["modules"])
    area = rng.choice(AREAS)
    author = rng.choice([a for a in AUTHORS if AUTHOR_TEAMS[a] == area] or AUTHORS)
    envs = sorted(rng.sample(ENVS, rng.choice([1, 1, 2, 3])), key=ENVS.index)
    title = rng.choice(VERBS[module]).format(a=area)
    n_destroy = 1 if rng.random() < 0.12 else 0
    n_replace = 1 if rng.random() < 0.08 else 0
    changes = make_changes(module, area, n_destroy, n_replace)
    missing = [f for f in REQUIRED[2:] if rng.random() < missing_rate]
    ticket = None if rng.random() < missing_rate * 0.4 else new_ticket(title, area, rng.random() < 0.3)
    if ticket is None:
        missing.append("ticket")
    destroyed = [c["address"] for c in changes if c["actions"] in (["delete"], ["delete", "create"])]
    declared = [] if (destroyed and rng.random() < 0.25) else destroyed
    findings = {"high": 1 if rng.random() < 0.05 else 0, "medium": rng.choice([0, 0, 1, 2]), "low": rng.randint(0, 3)}
    iid_counter[repo["id"]] += 1
    return MR(repo["id"], iid_counter[repo["id"]], title, author, area, envs, module, created, ticket,
              sorted(set(missing)), changes, declared, findings, scenario)


def description(mr: MR) -> str:
    parts = []
    values = {
        "summary": f"{mr.title}. Needed by the {mr.area} team.",
        "ticket": mr.ticket or "",
        "areas": mr.area,
        "environments": ", ".join(mr.envs),
        "expected_destroys": ", ".join(mr.declared_destroys) or "None",
        "test_evidence": "Plan reviewed in staging; smoke test passed.",
        "rollback_plan": "Revert this MR and re-apply.",
        "dependent_mrs": "None",
    }
    for f in REQUIRED:
        if f in mr.missing and f != "ticket":
            continue
        if f == "ticket" and not mr.ticket:
            continue
        parts.append(f"## {HEADINGS[f]}\n{values[f]}")
    return "\n\n".join(parts)


def rotation_for(days: list[date]) -> dict[date, tuple[str, str]]:
    plan, cursor = {}, 0
    for d in days:
        avail = [p for p in POOL[cursor:] + POOL[:cursor] if not is_out(p, d)]
        master, secondary = avail[0], avail[1]
        plan[d] = (master, secondary)
        cursor = POOL.index(secondary)
    return plan


def simulate_review(mr: MR, after_launch: bool, plan: dict[date, tuple[str, str]], ready: datetime) -> None:
    day = ready.date()
    while not is_workday(day):
        day += timedelta(1)
    if after_launch:
        master, secondary = plan[day]
        reviewer = secondary if mr.author == master else master
        mr.assignments.append({"person": reviewer, "reason": "rotation", "at": max(ready, datetime.combine(day, time(8, 45), TZ)).isoformat()})
        wait = int(rng.lognormvariate(4.3, 0.6))  # median ~75 business minutes
    else:
        reviewer = rng.choices(POOL, weights=[1, 1, 9, 1, 1, 1, 1, 1, 1])[0]
        wait = int(rng.lognormvariate(5.9, 0.8))  # median ~6 business hours, long tail
    first = add_business_minutes(ready, max(wait, 5))
    flagged = bool(mr.missing) or any(
        c["address"] not in mr.declared_destroys for c in mr.changes if "delete" in c["actions"])
    kind = "escalate" if rng.random() < 0.04 else ("request_info" if flagged and rng.random() < 0.8 else "approve")
    mr.events.append({"kind": "comment" if kind != "approve" else "approval", "actor": reviewer, "at": first.isoformat()})
    mr.decision = {"kind": kind, "person": reviewer, "at": first.isoformat(),
                   "note": {"approve": "Plan matches the description.",
                            "request_info": "Please add the missing details before I can approve.",
                            "escalate": "Needs the owning team to confirm the permission change."}[kind]}
    if kind != "approve":
        fix = add_business_minutes(first, int(rng.lognormvariate(5.0, 0.7)))
        mr.events.append({"kind": "approval", "actor": reviewer, "at": fix.isoformat()})
        mr.decision["final"] = "approve"
        mr.decision["final_at"] = fix.isoformat()
    merged_at = add_business_minutes(datetime.fromisoformat(mr.events[-1]["at"]), rng.randint(5, 120))
    mr.events.append({"kind": "merged", "actor": mr.author, "at": merged_at.isoformat()})


def add_realism(mrs: list[MR]) -> None:
    """Insights review (8 Dec): real history is messier. Uses its own generator and only changes MRs that exist, so
    every iid and every other random draw stays as it was.
    - drive-by comments from someone who isn't reviewing (they don't count as a first review),
    - a second round of questions on some MRs where information was requested,
    - a few MRs that became ready in the evening or at the weekend,
    - two MRs from early this week still open and unreviewed, a few days old."""
    extra = random.Random(SEED + 1)
    for mr in mrs:
        reviewer = mr.decision["person"] if mr.decision else None
        if mr.events and extra.random() < 0.15:
            first = datetime.fromisoformat(mr.events[0]["at"])
            at = mr.created + (first - mr.created) * extra.uniform(0.2, 0.8)
            actor = extra.choice([p for p in POOL if p not in (reviewer, mr.author)])
            mr.events.insert(0, {"kind": "comment", "actor": actor, "at": at.isoformat()})
        if mr.decision and mr.decision["kind"] == "request_info" and extra.random() < 0.3:
            fix = datetime.fromisoformat(mr.decision["final_at"])
            new_fix = add_business_minutes(fix, int(extra.lognormvariate(4.6, 0.6)))
            merged = add_business_minutes(new_fix, extra.randint(5, 120))
            mr.events = [e for e in mr.events if e["kind"] not in ("approval", "merged")]
            mr.events += [{"kind": "comment", "actor": reviewer, "at": fix.isoformat()},
                          {"kind": "approval", "actor": reviewer, "at": new_fix.isoformat()},
                          {"kind": "merged", "actor": mr.author, "at": merged.isoformat()}]
            mr.decision["final_at"] = new_fix.isoformat()
        if extra.random() < 0.05:
            day = mr.created.date()
            prev = day - timedelta(days=extra.choice([1, 2])) if day.weekday() == 0 else day - timedelta(days=1)
            mr.created = datetime.combine(prev, time(extra.randint(18, 22), extra.randint(0, 59)), TZ)
    stale = [m for m in mrs if date(2026, 12, 1) <= m.created.date() <= date(2026, 12, 3)]
    for mr in extra.sample(stale, 2):
        mr.state, mr.events, mr.decision = "opened", [], None


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "codeowners").mkdir(exist_ok=True)

    people = [person(p, "engineer", "platform-infra") for p in POOL] + [person("max", "manager", "platform-infra")]
    people += [person(a, "author", AUTHOR_TEAMS[a]) for a in AUTHORS]

    end_of_history = DEMO_NOW.date() - timedelta(days=3)  # Friday before the demo
    days = workdays(HISTORY_START, end_of_history)
    plan = rotation_for([d for d in days if d >= LAUNCH] + workdays(DEMO_NOW.date(), DEMO_NOW.date() + timedelta(30)))
    spike_weeks = {date(2026, 10, 5), date(2026, 11, 23)}

    mrs: list[MR] = []
    week = HISTORY_START
    while week <= end_of_history:
        after = week >= LAUNCH
        target = rng.randint(33, 34) if week in spike_weeks else rng.randint(15, 21)
        weeks_since = max(0, (week - LAUNCH).days // 7)
        missing_rate = 0.32 if not after else max(0.08, 0.22 - 0.05 * weeks_since)
        wdays = [d for d in workdays(week, week + timedelta(4)) if d <= end_of_history]
        for _ in range(target if wdays else 0):
            d = rng.choice(wdays)
            created = datetime.combine(d, time(rng.randint(8, 17), rng.randint(0, 59)), TZ)
            mr = make_mr(rng.choice(REPOS), created, missing_rate)
            simulate_review(mr, after, plan, created)
            mrs.append(mr)
        week += timedelta(7)

    add_realism(mrs)

    # A decided past MR the open "similar" scenario will match.
    past = make_mr(REPOS[1], datetime(2026, 11, 18, 10, 5, tzinfo=TZ), 0)
    past.title, past.module, past.area = "Add access profile for partners agents", "access_profiles", "partners"
    past.changes = make_changes("access_profiles", "partners", 0, 0)
    simulate_review(past, True, plan, past.created)
    past.decision = {"kind": "request_info", "person": past.decision["person"], "at": past.decision["at"],
                     "note": "Owner confirmed the permission change in the ticket; approved after that.",
                     "final": "approve", "final_at": past.events[-2]["at"]}
    past.scenario = "similar-source"
    mrs.append(past)

    # Open MRs on the demo morning.
    fri = datetime(2026, 12, 4, 15, 30, tzinfo=TZ)
    open_specs = [
        ("complete", fri, 0.0),
        ("missing-rollback", fri + timedelta(minutes=50), 0.0),
        ("undeclared-destroy", fri + timedelta(hours=1, minutes=20), 0.0),
        ("escalated", datetime(2026, 12, 3, 11, 0, tzinfo=TZ), 0.0),
        ("similar-to-past", datetime(2026, 12, 7, 8, 10, tzinfo=TZ), 0.0),
    ]
    for scenario, created, rate in open_specs:
        repo = REPOS[1] if scenario == "similar-to-past" else rng.choice(REPOS)
        mr = make_mr(repo, created, rate, scenario)
        mr.state, mr.events, mr.decision = "opened", [], None
        if scenario == "missing-rollback":
            mr.missing = ["rollback_plan"]
            if mr.ticket:  # the rollback must be missing from the ticket too (C-5 reads both)
                tickets[mr.ticket]["body"] = tickets[mr.ticket]["body"].split("\n\nRollback:")[0]
        if scenario == "undeclared-destroy":
            mr.changes.append({"address": f"module.{mr.area}.aws_sqs_queue.legacy", "type": "aws_sqs_queue", "actions": ["delete"]})
            mr.declared_destroys = []
        if scenario == "escalated":
            mr.events = [{"kind": "comment", "actor": "eli", "at": "2026-12-04T10:15:00+01:00"}]
            # The note fits the MR it sits on (payments exports; Research 8 Dec).
            mr.decision = {"kind": "escalate", "person": "eli", "at": "2026-12-04T10:15:00+01:00",
                           "note": "Opens the payments exports endpoint to another team; waiting for the payments owners to confirm."}
        if scenario == "similar-to-past":
            mr.title, mr.module, mr.area = "Add access profile for partners supervisors", "access_profiles", "partners"
            mr.changes = make_changes("access_profiles", "partners", 0, 0)
        mrs.append(mr)

    # Injectable scenarios for the demo controls (not yet in the Git host).
    inject = []
    for scenario in ["complete", "missing-rollback", "undeclared-destroy", "author-is-master", "similar-to-past"] + ["burst"] * 15:
        mr = make_mr(rng.choice(REPOS), DEMO_NOW, 0.1, scenario)
        if scenario == "author-is-master":
            mr.author = plan[DEMO_NOW.date()][0]
        inject.append(mr)

    def dump_mr(mr: MR) -> dict:
        return {
            "repo": mr.repo, "iid": mr.iid, "title": mr.title, "author": mr.author, "state": mr.state,
            "draft": False, "scenario": mr.scenario, "created_at": mr.created.isoformat(),
            "ready_at": mr.created.isoformat(), "target_branch": "main",
            "web_url": f"https://gitlab.example.com/{next(r['project_path'] for r in REPOS if r['id'] == mr.repo)}/-/merge_requests/{mr.iid}",
            "description": description(mr),
            "changed_paths": sorted({f"lobs/{mr.area}/{e}/{mr.module}.tf" for e in mr.envs} | {f"modules/{mr.module}/main.tf"}),
            "ticket": mr.ticket, "expected_missing": mr.missing, "declared_destroys": mr.declared_destroys,
            "assignments": mr.assignments, "events": mr.events, "decision": mr.decision,
        }

    plans = {f"{m.repo}!{m.iid}": {"format_version": "1.2", "resource_changes": [
        {"address": c["address"], "type": c["type"], "name": c["address"].split(".")[-1], "change": {"actions": c["actions"]}}
        for c in m.changes]} for m in mrs + inject}
    reviews = {f"{m.repo}!{m.iid}": {"tool": "ai-code-review", "counts": m.findings, "items": [
        {"severity": s, "title": f"{s.capitalize()} finding in {m.module}", "path": f"modules/{m.module}/main.tf"}
        for s in ("high", "medium", "low") for _ in range(m.findings[s])]} for m in mrs + inject}

    # The Claude review bot's GitLab notes: one review comment plus one inline discussion per finding.
    def bot_notes(m: MR) -> list[dict]:
        posted = add_business_minutes(m.created, rng.randint(3, 12))
        lines = [f"## Claude review: {m.title}", "", f"This change touches `{m.module}` for **{m.area}**."]
        for sev in ("high", "medium", "low"):
            items = [i for i in reviews[f"{m.repo}!{m.iid}"]["items"] if i["severity"] == sev]
            lines += ["", f"### {sev.capitalize()} ({len(items)})"] + [f"- {i['title']} (`{i['path']}`)" for i in items]
        notes = [{"id": f"{m.repo}-{m.iid}-review", "author": "claude-review-bot", "kind": "note",
                  "created_at": posted.isoformat(), "body": "\n".join(lines)}]
        merged = m.state == "merged"
        for n, item in enumerate(reviews[f"{m.repo}!{m.iid}"]["items"]):
            notes.append({"id": f"{m.repo}-{m.iid}-d{n}", "author": "claude-review-bot", "kind": "discussion",
                          "created_at": posted.isoformat(), "path": item["path"], "line": rng.randint(3, 80),
                          "severity_hint": item["severity"], "resolved": merged or rng.random() < 0.2,
                          "body": f"**{item['severity'].capitalize()}:** {item['title']}. Consider tightening this."})
        return notes

    review_notes = {f"{m.repo}!{m.iid}": bot_notes(m) for m in mrs + inject}

    repos_out = []
    for r in REPOS:
        repos_out.append({
            "id": r["id"], "host": r["host"], "project_path": r["project_path"], "rotation": "platform-infra",
            "token_ref": f"env:GITLAB_TOKEN_{r['id'].upper()}", "label": "merge-duty",
            "required_fields": REQUIRED, "headings": HEADINGS,
            "area_rules": [{"glob": f"lobs/{a}/**", "area": a} for a in AREAS],
            "env_rules": [{"glob": f"lobs/*/{e}/**", "env": e} for e in ENVS],
            "plan_artifacts": [{"job": "terraform-plan", "path": "plan.json"}],
            "review_bot": {"usernames": ["claude-review-bot"], "severity_headings": ["High", "Medium", "Low"]},
            "review_artifact": {"job": "ai-code-review", "path": "review.json", "findings_path": "items",
                                "severity_field": "severity", "title_field": "title"},
            "ticket_key_pattern": "ABC-\\d+",
            "ignore": {"drafts": True, "bot_users": ["renovate-bot"], "labels": ["no-merge-duty"], "target_branches": ["main"]},
        })
        owners = ["# CODEOWNERS (sample)", "* @cy @ada"]
        owners += [f"/lobs/{a}/ @{rng.choice(POOL)} @{rng.choice(POOL)}" for a in AREAS]
        owners += [f"/modules/{m}/ @{rng.choice(POOL)}" for m in r["modules"]]
        (OUT / "codeowners" / f"{r['id']}.CODEOWNERS").write_text("\n".join(owners) + "\n")

    rotation = {"id": "platform-infra", "name": "Platform infra", "time_zone": "Europe/Amsterdam",
                "working_days": [1, 2, 3, 4, 5], "notify_at": "08:45", "holiday_calendar": "nl",
                "pool": POOL, "manager": "max", "team_channel": "#platform-infra",
                "launched_on": LAUNCH.isoformat(), "overflow": {"max_open": 8}, "turnaround_target_minutes": None}
    day_plans = [{"date": d.isoformat(), "master": m, "secondary": s, "source": "auto", "pinned": False}
                 for d, (m, s) in sorted(plan.items()) if d <= DEMO_NOW.date()]

    files = {
        "meta.json": {"seed": SEED, "demo_now": DEMO_NOW.isoformat(), "history_start": HISTORY_START.isoformat(),
                      "launch": LAUNCH.isoformat(), "counts": {"history_mrs": len(mrs) - 5, "open_mrs": 5, "inject": len(inject)}},
        "people.json": people,
        "rotation.json": rotation,
        "day_plans.json": day_plans,
        "repos.json": repos_out,
        "holidays.json": [{"date": d.isoformat(), "name": n} for d, n in sorted(HOLIDAYS.items())],
        "out_of_office.json": [{"person": p, "from": a.isoformat(), "to": b.isoformat(), "title": t,
                                "event_type": "outOfOffice"} for p, a, b, t in OOO],
        "tickets.json": list(tickets.values()),
        "merge_requests.json": [dump_mr(m) for m in mrs],
        "inject_scenarios.json": [dump_mr(m) for m in inject],
        "plans.json": plans,
        "review_artifacts.json": reviews,
        "review_bot_notes.json": review_notes,
    }
    for name, data in files.items():
        (OUT / name).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(files["meta.json"], indent=2))


if __name__ == "__main__":
    main()
