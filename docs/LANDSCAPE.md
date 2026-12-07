# Landscape: what exists and what we copy

Researched December 2026. Rows marked (unverified) come from background knowledge, not a fresh read; check
before quoting them.

| Tool | What it does | Missing for us | Licence | Copy |
|---|---|---|---|---|
| GitLab Reviewer Roulette (Danger) | Suggests reviewer/maintainer from team YAML by area, skips OOO | No daily owner, no chat, no dashboard | Danger MIT | One bot comment updated in place ([dangerbot docs](https://docs.gitlab.com/development/dangerbot/)) |
| GitHub team review assignment (unverified) | Round robin or load balance in a team | GitHub only, no day owner, no schedule | Proprietary | Load = open review requests per person |
| PullApprove, gitStream, Reviewpad (unverified) | Review rules as code in the repo | Not a rotation; metrics paid | Mixed | Per-repo YAML rules |
| PagerDuty / Opsgenie / Grafana OnCall (unverified) | Layers, overrides, handoff time, preview | Not MR-aware | Grafana OnCall OSS AGPL | Rotation model (ROTATION.md) |
| Pull Reminders, scheduled reminders, Axolo (unverified) | Slack reminders, channel per PR | Reminders without ownership; Axolo noisy | Proprietary | Quiet daily digest, DM with deep link |
| Swarmia, LinearB, Sleuth, Haystack (unverified) | Review and DORA metrics | SaaS, no rotation | Proprietary | Pickup-time definition, business hours |
| Apache DevLake (unverified) | Open-source engineering metrics pipeline | Heavy (Grafana + DB) | Apache-2.0 | Normalised event tables |
| Atlantis, tfcmt, Digger, tf-summarize, conftest (unverified) | Plan in MR comments, destroy highlighting, policy | No rotation or approver summary | Open source | Destroys first; read plan JSON, never text |
| CodeRabbit (unverified) | LLM walkthrough, "learnings" from feedback | Proprietary, not approver-facing | Proprietary | Learn from reviewer feedback |
| PR-Agent / Qodo ([repo](https://github.com/qodo-ai/pr-agent)) | `/describe`, `/review`, GitLab support | No rotation, no memory by default | Open source (check LICENSE; Apache-2.0 reported) | Bounded structured output, per-repo prompt config |

## The gap MergeDuty fills

No single tool combines: a named daily owner + automatic assignment + notifications people see + an
approver summary built from plan, review bot and ticket + a non-blocking checklist + decision memory +
OOO-aware fairness and SLA metrics, self-hosted and provider-neutral.

## Gotchas found

- GitLab MR webhooks have had incomplete reviewer data, and `reviewer_ids` updates had bugs in some versions
  ([#351514](https://gitlab.com/gitlab-org/gitlab/-/issues/351514),
  [#320780](https://gitlab.com/gitlab-org/gitlab/-/issues/320780),
  [!93663](https://gitlab.com/gitlab-org/gitlab/-/merge_requests/93663)). Re-fetch after webhooks, read back after
  setting, reconcile on a timer.
- Reviewer is not approver. CODEOWNERS approval rules are a paid-tier GitLab feature and stay untouched.
- Google Calendar `events.list` filters by `eventTypes=outOfOffice`
  ([guide](https://developers.google.com/calendar/api/guides/calendar-status)); reading colleagues' calendars needs
  delegated or shared access, which the company grants.
- Slack interactions must be acknowledged within 3 s; use Socket Mode where there's no public URL (unverified
  details: check Slack's current rate-limit tiers).
