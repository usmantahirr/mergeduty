# Can each person finish the review?

**MergeDuty · 15 December 2026 · Product audit after DW-21**

**Implementation update.** This walkthrough records the original findings. PX-1, PX-2, PX-3 and PX-7 are now implemented in the local portal. See the [implementation notes](DAWN.md) for the current behavior, automated checks and remaining browser verification. The specialist workflow was dropped after review.

**Verdict at audit time.** MergeDuty already helps reviewers prioritize work and managers plan coverage. Two details can undermine trust today. The escalation dialog can name the wrong follow-up owner, and an author with an outstanding update can see an empty queue.

For unfamiliar code, give the reviewer one more piece of context in the MR drawer and full page. **Show who worked on the affected code**, with a link to the relevant change. Domain knowledge is part of a developer’s work. It needs no separate persona, queue or configuration. See [requirements PX-1, PX-2, PX-3 and PX-7](PRD.md).

## Who actually uses it?

There are three access roles and several jobs. A person can do several jobs in the same morning. A reviewer who knows networking may need advice on a billing worker. Expertise depends on the change. It should never be a permanent “junior” label.

| Job and immediate question | Fit today | What would let them finish? |
|---|---|---|
| On-duty reviewer · What should I open first, and can I judge it? | Good for triage. Dee gets seven MRs with risk, age, evidence and suggested actions. | Identify the current author and, when useful, the developer behind a previous change to the same file. |
| Backup or second reviewer · Am I covering, reviewing independently or chasing someone? | Partial. Eli sees seven supporting MRs. The row for !624 says “Follow up” even though Dee owns that task. | Put “You owe a follow-up” above routine second reviews. State when another review is needed and what is already done. |
| MR author · What do I need to fix, and did anyone notice my update? | Partial. The author gets a specific prompt and a GitLab link. The personal queue can appear empty. | Group requested changes, show who is waiting and distinguish “updated, awaiting another look” from “still missing”. External authors need the same essentials on the MR. |
| Off-duty, returning or newly invited engineer · Do I owe anything before my next shift? | Good for dates, mixed for outstanding work. My duty handles shifts, swaps and absences. A non-member sees instructions to join. | Lead with a retained review or pending shift confirmation. Show the next shift only if relevant. Explain what stayed with me after handover. |
| Engineering manager · Where am I needed today, and will next week work? | Good for scheduling and operational exceptions. | Keep decisions focused on workload, availability and unresolved risks. Show who owns the next action. |
| Manager configuring a team · Can I safely let this rotation take over? | Partial. Setup checks access, people and delivery. Owners tests one path. | Make it easy to check whether existing ownership rules match the intended paths before takeover. |
| Access administrator · Who can run the team? | Good for the narrow mandate. Managers and access protects the last manager. | Keep this surface small. Explain combined roles and show the result of a grant or removal without requiring access to the full operational audit. |

The last two jobs often belong to one person. In the product, the manager operates the service and the admin grants or removes manager access. Rotation membership is separate. A GitLab approver may also have worked on the code. Only GitLab can determine whether an approval counts. A partner author without a portal account remains a participant through the MR.

## One review that exposes the gap

On the sample Monday, 7 December, **!918 · Add retry worker for billing** replaces an IAM role policy in staging. The current plan shows a declared replacement. The rollback plan is missing. Dee owns the review, Eli is the backup and GitLab shows 0 of 1 approvals.

| What the team needs | What I observed |
|---|---|
| Find an appropriate contact | The billing path maps to Bo and Fay. The shared workers module maps only to Gus, who is away. The reviewer has to open More → Escalate → Why these owners to see the mapping. |
| Ask about the replacement | “Request information” addresses Sam, the author. “Pass on” changes the assignee on confirmation. “Escalate” starts a broader team discussion. A reviewer should be able to identify a previous contributor before choosing any action. |
| Know who took responsibility | I escalated as Dee in disposable demo state. The channel post tagged Sam, Bo, Fay and Gus. The simulated recipient list included Gus and Eli. Dee retained the MR and Eli owned escalation follow-up. The tags identified area owners without assigning them the review. |
| Trust the confirmation | I repeated the case as Eli from fresh state. The dialog data named Eli as follow-up owner. The action preview and saved escalation both named Dee. The dialog reads the duty pair directly while the action accounts for who clicked. **Fix this first.** |
| Know whether a manager must intervene | Manager Today still showed the watched !301 risk and calendar checks. That is reasonable for a fresh escalation with a named follow-up owner. |

Of seven managed MRs, **three** had no overlap between GitLab reviewers and mapped owners on any changed path (!624, !920 and !918). The other four had at least one match, which still says nothing about coverage of every path. All three watched examples returned no owner matches in MR detail. This is a sample diagnostic. It cannot establish anyone’s competence, or estimate how often a real team will need help.

## What the reviewer should see on !918

Keep **By Sam · Billing** in the header. Beside the affected shared worker file, show one understated line.

> Previous change · Lou · !908 · 1 Dec

Link !908 to the earlier MR. Lou authored the latest merged MR in the sample history touching `modules/workers/main.tf` in the same repository. It changed payments worker memory. That gives Dee a developer to ask and a concrete change to inspect. Gus is the mapped owner of the file. The two facts answer different questions.

For `lobs/billing/staging/workers.tf`, Sam also authored the latest merged change, !890. The header already names Sam, so omit the extra line. Skip the hint when no accessible match exists. Avoid guessing from a similar filename, team membership or an ownership rule. A merged MR identifies its author but cannot prove who originally wrote every line.

Keep review ownership with Dee and backup with Eli. Use the existing author request for the missing rollback plan. No new contact button, notification, task, expertise directory or rotation rule is needed.

### Choose the action by the problem

| Situation | Action | Who acts next |
|---|---|---|
| !919 has an undeclared deletion | Request information with the exact resource | Author supplies intent. Reviewer checks the updated evidence. |
| !918 touches unfamiliar code | Inspect the prior change, !908, if needed | Dee continues the review and can ask Lou through the team’s usual channel. |
| !920 has a reviewer who pushed a commit | Check independence and pass on when appropriate | Eligible replacement takes review ownership. GitLab determines approval validity. |
| !624 has an open escalation | Follow up and record the outcome | Dee owns follow-up. Eli opened the escalation and can see its progress. |
| !301 has a possible deletion and no current plan in a watched repo | Verify the plan and assign local follow-up if needed | Local follow-up owner investigates. GitLab reviewers stay in place. |
| !917 lost approval after a push | Recheck the new revision | Reviewer inspects current evidence and GitLab approval status. |

## Whole-portal walkthrough

| Surface | Keep | Change or validate |
|---|---|---|
| Sign-in, invitation, Profile | Clear demo boundary, linked accounts, preferences, personal work history | After sign-in, return to the requested MR or shift. Explain who can fix an expired invite. |
| Engineer Today | Ranked work, separate ownership and support, direct author prompt | Pia sees “Update your MR” for !919 alongside “I own 0” and “No requests assigned to you.” Show “Your updates · 1” and suppress the competing empty state. Give urgent backup tasks priority within supporting work. |
| My duty, handover, swap and absence dialogs | Dates, partners, response controls and change previews | Keep pending replies and retained work visible after a shift ends. |
| MR drawer and full page | Plan provenance, resource, checks, approval count, timeline and GitLab link | Label “Review owner” and “Escalation follow-up” consistently. Link the previous change beside the relevant file when it adds a useful name. |
| All MRs, search, filters and CSV | Broad investigation, “Waiting on author”, filtered links and return to the originating list | Keep development history in MR detail. Preserve the filtered list when the reviewer returns. |
| Manager Today, Check ownership and Check availability | Focused exceptions, evidence, GitLab versus local ownership and per-shift verification | Add one actionable row only when intervention is needed. Include person, MR, risk, wait, next move and consequence. Avoid showing every routine question. Managers taking shifts still need personal tasks. |
| Rotation, week through quarter, timeline/list, staged edits and publish | Shared selection, range totals, current load, availability, role changes, notice window and publish preview | Preserve the distinction between historical or planned shifts and live work. Keep the selected date when changing views. |
| Insights, Team and Monday digest | Trend, weekly evidence, destroy watch, requesting teams, reviewer load and export | The weekly export includes volume, wait and destroys. It lacks resolved and resolved-by-backup totals from D-5 and M-3. Reconcile those first. |
| Manage → Setup, Connections, Rotation and hours | Simulated health checks, working calendar, delivery and capacity settings | Six of seven sample setup steps pass. Keep the remaining calendar check actionable. Use available MR history without adding setup steps. |
| Manage → People and pool, Managers and access | Independent access and pool membership, previews and last-manager guard | Keep prior contributions independent of current rotation membership. No skills profile is required. |
| Manage → Repositories, Owners, Areas and environments | Watch versus take over, CODEOWNERS source, overrides, path testing and area previews | Retain the source of each rule. Explain that a mapped owner can differ from the developer who made a change. |
| Manage → Required fields, Protected resources, Requesting teams | Separate evidence rules, risk rules and author-team attribution | Keep requesting team, area owner and MR author distinct. Never infer approval rights from team membership. |
| Manage → Templates, Delivery, Chat preview and personal chat preview | Recipient-specific previews and explicit simulation | Check that escalation messages name the same follow-up owner as the dialog. Viewing development history sends nothing. |
| Manage → Audit, demo controls | Before/after history and reproducible sample clock | Reproduce an escalation from each duty role and compare the stated outcome with the saved change. |

## Release order and validation

1. **Correct misleading signals** (PX-1, PX-2). Use one escalation calculation. Make counts and responsibility labels agree. Test on-duty, backup, author-only and combined manager/reviewer accounts.
2. **Add developer context** (PX-3). Check the shared module and billing file on !918, a file with no history, an unrelated repository with an identical path and an inaccessible prior MR. Confirm that opening the drawer changes no assignments and sends no messages.
3. **Reconcile weekly reporting** (PX-7). Match arrivals, resolutions and backup resolutions to the underlying MRs. Keep personal reporting scoped.

In a pilot, ask an engineer unfamiliar with !918 who opened it, who previously changed the shared file, who owns review and what information is missing. Ask the backup who must follow up on !624. Ask a manager to trace a weekly total to the contributing MRs. These tasks test whether people can answer routine questions from the portal.

## Evidence and limits

I reviewed the [requirements](PRD.md), [workflow decisions](DAWN.md), [rotation rules](ROTATION.md), [existing bot boundaries](EXISTING-BOTS.md) and current implementation. Section 14 and the later phase-one decisions govern access. Some earlier rows still refer to admin-level configuration, Okta and local approval terminology. Use manager configuration, invitation-based phase-one access and GitLab approval when writing new scenarios.

I rendered 30 page and role combinations and 33 additional Today, My duty and MR detail states using the React components, sample API responses and mocked routing and query hooks. I checked role permissions and exercised escalation preview and confirmation in separate disposable FastAPI sessions. The API, accounts, rotation, MR table and insights suites passed 119 tests. Those tests cover existing behavior. The subsequent implementation added six regression cases for the PX requirements.

This was a product walkthrough with simulated data. It does not establish real-world task completion rates, delivery or integration reliability. Chrome could not launch in this environment, so live browser interaction, focus and responsive behavior remain unverified.

Implementation references include [role permissions](../backend/src/mergeduty/domain/roles.py), [personal work selection](../backend/src/mergeduty/domain/queue.py), [MR detail preview](../backend/src/mergeduty/services/views.py), [assignment and escalation](../backend/src/mergeduty/services/ops.py), [review actions](../web/src/components/mr/mr-actions.tsx), [Today queue](../web/src/components/today/review-queue.tsx) and [weekly export](../web/src/app/insights/page.tsx).
