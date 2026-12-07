# Integrations

Each port is a Python `typing.Protocol` in `backend/src/mergeduty/core/ports/` (signatures below are in short
TypeScript-like notation; translate to Protocols with Pydantic models). Adapters implement it. A contract test in
`backend/tests/contracts/` runs against every adapter's fake and, with credentials, against the real one.

## GitHost

```ts
interface GitHost {
  getMergeRequest(repo: RepoRef, iid: number): Promise<MergeRequest>;          // title, body, author, draft, labels, reviewers, target branch, state, web URL, updatedAt
  listOpenMergeRequests(repo: RepoRef, updatedAfter?: Date): Promise<MergeRequestSummary[]>;
  getChangedPaths(repo: RepoRef, iid: number): Promise<string[]>;
  getLatestPipeline(repo: RepoRef, iid: number): Promise<PipelineRef | null>;
  getJobArtifact(repo: RepoRef, pipeline: PipelineRef, jobName: string, path: string): Promise<Buffer | null>;
  readFile(repo: RepoRef, ref: string, path: string): Promise<string | null>;  // CODEOWNERS
  setReviewers(repo: RepoRef, iid: number, userIds: string[]): Promise<void>;
  addLabels(repo: RepoRef, iid: number, labels: string[]): Promise<void>;
  upsertBotComment(repo: RepoRef, iid: number, marker: string, body: string): Promise<CommentRef>;
  postComment(repo: RepoRef, iid: number, body: string): Promise<CommentRef>;
  listReviewEvents(repo: RepoRef, iid: number): Promise<ReviewEvent[]>;        // comments, approvals, by whom, when
  resolveUser(username: string): Promise<GitUser | null>;
  verifyWebhook(headers: Record<string, string>, rawBody: Buffer): boolean;
  parseWebhook(rawBody: Buffer): GitEvent | null;                              // normalised: mr_opened, mr_ready, mr_updated, mr_approved, mr_merged, mr_closed, note_added, pipeline_finished
}
```

GitLab notes (verify against the company's GitLab version):
- Token: a project or group access token with role Developer and scope `api`. Store by reference.
- Webhooks: Merge request events, Comments, Pipeline events. Verify `X-Gitlab-Token`.
- Reviewer data in MR webhooks has been incomplete in some versions; always re-fetch the MR after a webhook and
  keep the reconcile job (O-2).
- Set reviewers with `PUT /projects/:id/merge_requests/:iid` and `reviewer_ids`; older versions had bugs here, so
  the contract test reads the MR back after setting.
- Reviewer is not approver: assigning a reviewer does not satisfy approval rules. MergeDuty never touches approval
  rules (A-8).
- Find the sticky comment by a hidden marker `<!-- mergeduty:summary v1 -->`, never by author alone.

## ReviewArtifact

```ts
interface ReviewArtifact {
  getFindings(repo: RepoRef, mr: MergeRequest, pipeline: PipelineRef | null): Promise<ReviewFindings | null>;
}
type ReviewFindings = { source: string; counts: { high: number; medium: number; low: number }; items: { severity: string; title: string; path?: string }[]; summary?: string; };
```
Default `ci-artifact-json`: job name and file path from config, mapped with a small field mapping in config
(`findingsPath`, `severityField`, `titleField`), so any review bot's JSON works without code. Fallback adapter
`mr-comment-marker` reads a bot's MR comment.

## PlanSource

```ts
interface PlanSource { getPlan(repo: RepoRef, pipeline: PipelineRef | null): Promise<TerraformPlanJson | null>; }
```
Core function `planFacts(plan)` returns `{ creates, updates, deletes, replaces }` with resource addresses and types,
from `resource_changes[].change.actions` (`["delete"]`, `["delete","create"]` or `["create","delete"]` = replace).
Many workspaces per MR: config lists several job/artifact pairs; facts are merged and labelled by workspace.

## Chat

```ts
interface Chat {
  sendDm(user: ChatUserId, msg: ChatMessage): Promise<MessageRef>;
  postChannel(channel: string, msg: ChatMessage): Promise<MessageRef>;   // msg.mentions rendered natively
  updateMessage(ref: MessageRef, msg: ChatMessage): Promise<void>;
  publishHome(user: ChatUserId, view: HomeView): Promise<void>;
  handleInteraction(payload: unknown): ChatAction | null;                 // normalised button press
}
```
`ChatMessage` is a neutral structure (text, sections, buttons with action IDs); the Slack adapter renders Block Kit.
Slack: Socket Mode supported for networks without a public URL; acknowledge interactions within 3 s and do the work
in a job.

## Mailer

`send({ to, subject, text, html })`. SMTP adapter; companies with a mail API add one.

## Calendar

```ts
interface Calendar {
  outOfOffice(person: Person, from: Date, to: Date): Promise<DateRange[]>;
  holidays(calendarRef: string, from: Date, to: Date): Promise<LocalDate[]>;
}
```
Google adapter: `events.list` on the person's calendar with `eventTypes=outOfOffice` (and optionally treat all-day
events whose title matches a pattern as OOO). Needs read access to each pool member's calendar: domain-wide
delegation with a read-only calendar scope, or calendars shared with a service account. That access is the
company's to grant; the adapter only takes a credential reference. `ics` adapter reads an iCal URL (public holidays,
or an HR OOO feed).

## Tickets

`getTicket(key): { key, title, status, body, url } | null`, plus `extractKeys(text): string[]` driven by a
configurable regex (default `[A-Z][A-Z0-9]+-\d+`). Jira adapter: REST v3 or v2 per config; read-only.

## Llm

```ts
interface Llm { completeJson<T>(req: { system: string; input: unknown; schema: ZodSchema<T>; maxTokens: number }): Promise<T | null>; }
```
Returns `null` on any failure; callers always have a non-LLM fallback (S-3, C-2, L-5). Prompts live in
`core/prompts/` as versioned files. Inputs are facts and quoted, truncated text; never the full diff.

## Identity

OIDC authorization code flow with PKCE. Config: issuer, client ID, client secret ref, group claim name, mapping of
groups → roles. Works with any OIDC IdP. `dev-local` adapter for development only, refused when `NODE_ENV=production`.

## Settings reference

All settings live in `config.py` (Pydantic). Each rotation: `timeZone`, `workingDays`, `holidayCalendar`,
`notifyAt` (default `08:45`), `channels { dm, channel, email }`, `teamChannel`, `overflow { maxOpen: 8, maxAgeMinutes }`,
`turnaroundTargetMinutes` (empty = off), `reassignCarryOver`, `removeOldReviewer`. Each repo: `ignore { drafts,
botUsers, labels, targetBranches }`, `label`, `requiredFields`, `areaRules`, `envRules`, `planArtifacts`,
`reviewArtifact`, `ticketKeyPattern`.
