"use client";

import { DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CircleAlert, GripVertical } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Avatar, ErrorState, Loading, PageHeader, Panel, PanelHeader, Why } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { AccountSection, ACCOUNT_LABEL, AddPersonDialog, useAccounts } from "@/components/people/account-actions";
import { can, useAuthMode, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

type Row = Schemas["PoolRow"];

const STATUS: Record<string, string> = {
  master: "bg-tint text-pill-ink",
  secondary: "bg-tint text-pill-ink",
  out: "bg-warn-soft text-warn",
  planned_out: "bg-subtle text-ink",
  available: "bg-good-soft text-good",
  paused: "bg-subtle text-muted-ink",
};

/** "Out Thu 24 Dec to Thu 31 Dec" → "Out 24 Dec – 31 Dec": the weekday adds words, not meaning. */
function shortStatus(label: string): string {
  return label.replace(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d+ \w{3})/g, "$1").replace(" to ", " – ");
}

function SortableRow({ row, manager, draggable, onEdit, account }: { row: Row; manager: boolean; draggable: boolean; onEdit: (r: Row) => void; account?: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: row.person.id, disabled: !draggable });
  const me = useMe();
  const self = me?.person?.id === row.person.id;
  return (
    // Text audit (People): the row opens Edit; no "Edit" button text. Name is the keyboard target.
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={draggable ? () => onEdit(row) : undefined}
      className={cn("border-t border-line-soft bg-panel", manager && "cursor-pointer hover:bg-hover", isDragging && "relative z-10 shadow-sm", self && "bg-tint/40")}
    >
      <td className="w-16 px-3 py-2.5 text-muted-ink">
        <span className="flex items-center gap-1">
          {manager ? (
            <button type="button" onClick={(e) => e.stopPropagation()} className="md-hit cursor-grab rounded p-0.5 hover:bg-subtle" aria-label={`Move ${row.person.display_name}`} {...attributes} {...listeners}>
              <GripVertical className="size-4" />
            </button>
          ) : null}
          <span className="num font-semibold">{row.position}</span>
        </span>
      </td>
      <td className="md-card-grow px-2 py-2.5">
        <div className="flex items-center gap-2.5">
          <Avatar person={{ id: row.person.id, name: row.person.display_name, full_name: row.person.display_name, initials: row.person.initials }} size={28} />
          {manager ? (
            <button type="button" title={row.person.email} onClick={(e) => { e.stopPropagation(); onEdit(row); }} className="font-semibold text-ink hover:underline">
              {row.person.display_name}{self ? " (you)" : ""}
            </button>
          ) : (
            <span title={row.person.email} className="font-semibold">{row.person.display_name}{self ? " (you)" : ""}</span>
          )}
          {row.person.role !== "engineer" ? (
            <span className="rounded-md bg-subtle px-1.5 py-0.5 text-[12px] font-semibold capitalize">{row.person.role.replace("_", " ")}</span>
          ) : null}
        </div>
      </td>
      <td className="md-card-last px-2 py-2.5">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap", STATUS[row.status])}>{shortStatus(row.status_label)}</span>
          {/* Phase 1 accounts: only the exception shows (invited, expired, deactivated). */}
          {account && account !== "active" ? (
            <span className={cn("rounded px-1.5 py-0.5 text-[12px] font-semibold whitespace-nowrap", account === "deactivated" ? "bg-bad-soft text-bad" : "bg-subtle text-muted-ink")}>
              {ACCOUNT_LABEL[account]}
            </span>
          ) : null}
          {row.problems.length ? (
            // Text audit: problems fold into the status as an icon; the words are on hover.
            <span role="img" aria-label={row.problems.join(", ")} title={row.problems.join(", ")} className="text-warn">
              <CircleAlert className="size-4" aria-hidden />
            </span>
          ) : null}
        </span>
      </td>
      <td className="num px-4 py-2.5 text-right" data-label={row.open_mrs ? "Open MRs" : undefined} title={row.open_mrs ? `${row.open_mrs} open MRs assigned` : undefined}>{row.open_mrs || ""}</td>
    </tr>
  );
}

function EditPerson({ row, onClose, account, people }: { row: Row; people: Schemas["PeopleView"]; onClose: () => void; account?: string }) {
  const me = useMe();
  const [name, setName] = useState(row?.person.display_name ?? "");
  const [git, setGit] = useState(row?.person.git_username ?? "");
  const [moveTo, setMoveTo] = useState("");
  const [remove, setRemove] = useState(false);
  const save = useAction(() =>
    unwrap(api.PATCH("/api/people/{pid}", { params: { path: { pid: row!.person.id } }, body: { display_name: name, git_username: git } })),
  );
  const [dialog, show] = useState<"move" | "active" | "handover">();
  const pid = row.person.id;
  const pool = people.available_reviewers.filter(p => p.id !== pid);
  const lead = people.master?.id === pid;
  const role = lead ? "On duty" : people.secondary?.id === pid ? "Backup" : "Off duty";
  const target = pool.find(p => p.id === moveTo);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-panel p-0 sm:max-w-[440px]">
        <SheetHeader className="border-b border-line p-5">
          <SheetTitle>{row.person.display_name}</SheetTitle>
          <SheetDescription>Rotation and workload</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-5 p-5">
          <div className="space-y-1 rounded-lg bg-subtle p-4">
            <p className="font-semibold">{role} today · {row.open_mrs} open MRs</p>
            <p>{row.status_label}</p>
            <p className="text-muted-ink">Next on duty · {row.next_duty ? new Date(row.next_duty + "T12:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : "None in 30 days"}</p>
            {row.problems.map(issue => <p key={issue} className="text-warn">{issue}</p>)}
            {lead && <Button className="mt-2" onClick={() => show("handover")}>Hand over today</Button>}
          </div>
          <div className="flex items-center justify-between border-t border-line pt-4">
            <div>
              <div className="text-[13px] font-semibold">In the rotation</div>
              <div className="text-[12px] text-muted-ink">Pausing skips future automatic assignments. Current work stays assigned.</div>
            </div>
            <Switch checked={row.person.active} onCheckedChange={() => show("active")} aria-label="In the rotation" />
          </div>
          {row.open_mrs ? (
            <div className="space-y-2 border-t border-line pt-4">
              <Label htmlFor="move-reviewer">Move open MRs</Label>
              <div className="flex gap-2">
                <Select value={moveTo} onValueChange={setMoveTo}>
                  <SelectTrigger id="move-reviewer" className="min-w-0 flex-1"><SelectValue placeholder="Choose a reviewer" /></SelectTrigger>
                  <SelectContent>{pool.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}</SelectContent>
                </Select>
                <Button variant="outline" onClick={() => show("move")} disabled={!target}>Preview move</Button>
              </div>
            </div>
          ) : null}
          <details className="border-t border-line pt-4">
            <summary className="cursor-pointer font-semibold">Identity and linked accounts</summary>
            <div className="mt-4 grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="p-name">Display name</Label>
            <Input id="p-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="p-git">GitLab username</Label>
            <Input id="p-git" value={git} onChange={(e) => setGit(e.target.value)} />
            {!git.trim() ? <p className="text-[12px] text-bad">A GitLab username is required: MergeDuty assigns MRs with it.</p> : null}
          </div>
          <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-[13px]">
            <dt className="text-muted-ink">Email</dt><dd>{row.person.email}</dd>
            <dt className="text-muted-ink">Slack user</dt><dd className="font-mono text-[12px]">{row.person.chat_user_id || "not found"}</dd>
            <dt className="text-muted-ink">Calendar</dt><dd>{row.problems.includes("Calendar can't be read") ? <span className="text-warn">Can&apos;t read {row.person.display_name.split(" ")[0]}&apos;s calendar</span> : row.person.calendar_id}</dd>
          </dl>
          {/* QA 8 Dec #8: Save stays off until something changes. */}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={!git.trim() || save.isPending || (name === row.person.display_name && git === (row.person.git_username ?? ""))}
              onClick={() => save.mutate(undefined)}
            >
              Save details
            </Button>
            {name === row.person.display_name && git === (row.person.git_username ?? "") ? <Why>Nothing changed yet</Why> : null}
          </div>
            </div>
          </details>
          {account ? <AccountSection person={{ id: row.person.id, display_name: row.person.display_name }} status={account} self={me?.person?.id === row.person.id} /> : null}
          {/* QA 8 Dec #8: pausing is the switch above; removal is the rare, separate step under Danger. */}
          <div className="mt-2 space-y-2 rounded-md border border-bad-line p-4">
            <div className="text-[12px] font-bold tracking-[0.05em] text-bad uppercase">Rotation removal</div>
            <p className="text-[12px] text-muted-ink">
              Remove {row.person.display_name} from the pool. Sign-in access and history stay intact. Future days are recalculated.
            </p>
            <Button variant="destructive" onClick={() => setRemove(true)}>Remove from the pool</Button>
          </div>
        </div>
        {dialog === "move" && target && <ConfirmAction open title={"Move reviews to " + target.name + "?"}
          confirmLabel="Move MRs" onOpenChange={() => show(undefined)} inputsKey={pid + moveTo}
          run={(preview, version) => unwrap(api.POST("/api/people/{pid}/move-mrs", {
            params: { path: { pid } }, body: { to: moveTo, preview, version },
          }))} />}
        {dialog === "active" && <ConfirmAction open title={row.person.active ? "Pause rotation?" : "Resume rotation?"}
          confirmLabel={row.person.active ? "Pause rotation" : "Resume rotation"} inputsKey={String(row.person.active)}
          onOpenChange={() => show(undefined)} run={(preview, version) => unwrap(api.POST("/api/people/{pid}/active", {
            params: { path: { pid } }, body: { active: !row.person.active, preview, version },
          }))} />}
        {dialog === "handover" && lead && <ConfirmAction open title="Hand over today?" confirmLabel="Hand over"
          onOpenChange={() => show(undefined)} run={(preview, version) => unwrap(api.POST("/api/rotation/handover", {
            body: { preview, version },
          }))} />}
        <ConfirmAction
          open={remove}
          onOpenChange={setRemove}
          destructive
          hold
          title={`Remove ${row.person.display_name} from the pool?`}
          confirmLabel="Remove and notify"
          run={(preview, version) => unwrap(api.POST("/api/people/{pid}/remove-from-pool", { params: { path: { pid: row.person.id } }, body: { preview, version } }))}
        />
      </SheetContent>
    </Sheet>
  );
}

function AddRepo({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [path, setPath] = useState("");
  const [token, setToken] = useState("");
  const [bot, setBot] = useState("claude-review-bot");
  const [expiry, setExpiry] = useState("");
  const [shadow, setShadow] = useState(true);
  const [test, setTest] = useState<Schemas["RepoTest"] | null>(null);
  const add = useAction(() =>
    unwrap(api.POST("/api/repos", { body: { id: path.split("/").pop()?.replace(/-terraform$/, "") || path, project_path: path, token_ref: token, bot_username: bot, shadow_mode: shadow, token_expires_on: expiry || null } })),
  );
  const request = useRef(0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const invalidate = () => { request.current++; setTest(null); setChecking(false); setError(""); };
  const check = async () => {
    const id = ++request.current;
    setChecking(true);
    setError("");
    setTest(null);
    try {
      const result = await unwrap(api.POST("/api/repos/test", { body: { project_path: path, token_ref: token } }));
      if (request.current === id) setTest(result);
    } catch (e) {
      if (request.current === id) setError((e as Error).message);
    } finally {
      if (request.current === id) setChecking(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-panel p-0 sm:max-w-[460px]">
        <SheetHeader className="border-b border-line p-5">
          <SheetTitle>Add a repository</SheetTitle>
          <SheetDescription>Simulated connection. No GitLab calls are made. Rule and MR counts are fixed examples.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 p-5">
          <div className="space-y-1.5">
            <Label htmlFor="r-path">GitLab project path</Label>
            <Input id="r-path" placeholder="infra/storage-terraform" value={path} onChange={(e) => { setPath(e.target.value); invalidate(); }} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="r-token">Token secret name (not the token)</Label>
            <Input id="r-token" placeholder="env:GITLAB_TOKEN_STORAGE" value={token} onChange={(e) => { setToken(e.target.value); invalidate(); }} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="r-exp">Token expires on</Label>
              <Input id="r-exp" type="date" value={expiry} onChange={(e) => { setExpiry(e.target.value); invalidate(); }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-bot">Review bot username</Label>
              <Input id="r-bot" value={bot} onChange={(e) => { setBot(e.target.value); invalidate(); }} />
            </div>
          </div>
          <p className="text-[12px] text-muted-ink">We ask for the expiry date because GitLab may not report it for project tokens; Connections warns 30 days before.</p>
          <label className="flex items-center justify-between rounded-md border border-line px-3 py-2.5 text-[13px]">
            <span>
              <span className="font-semibold">Start in shadow mode</span>
              <span className="block text-[12px] text-muted-ink">Computes everything; posts no comments and sends no DMs.</span>
            </span>
            <Switch checked={shadow} onCheckedChange={v => { setShadow(v); invalidate(); }} />
          </label>
          <Button variant="outline" disabled={!path || !token || checking} onClick={check}>{checking ? "Checking…" : "Simulate connection"}</Button>
          {error && <p role="alert" className="text-bad">{error}</p>}
          {test ? (
            <div className={cn("rounded-md px-3 py-2.5 text-[13px]", test.ok ? "bg-good-soft text-good" : "bg-bad-soft text-bad")}>
              <div role="status" className="font-semibold">Simulation · {test.message}</div>
              {test.ok ? (
                <ul className="mt-1 text-ink">
                  <li>{test.codeowners_rules} CODEOWNERS rules · {test.recent_mrs} sample MRs</li>
                  {test.preview.map((p) => <li key={p} className="text-muted-ink">{p}</li>)}
                </ul>
              ) : null}
            </div>
          ) : null}
          <Button disabled={!test?.ok || add.isPending} onClick={() => add.mutate(undefined, { onSuccess: () => onOpenChange(false) })}>
            {shadow ? "Add in shadow mode" : "Add to demo"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AuthorsTab({ canEdit }: { canEdit: boolean }) {
  const q = useApiQuery(["authors"], () => unwrap(api.GET("/api/people/authors")));
  const [editing, setEditing] = useState<Schemas["AuthorRow"] | null>(null);
  const [team, setTeam] = useState("");
  const save = useAction(() => unwrap(api.PUT("/api/people/{pid}/team", { params: { path: { pid: editing!.person.id } }, body: { team: team === "__clear" ? null : team } })));
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading />;
  const teams = new Set(q.data.authors.map((a) => a.team));
  return (
    <Panel className="overflow-hidden">
      <PanelHeader help="people.authors" title="Authors and their teams" meta={`· ${q.data.authors.length} authors, ${[...teams].filter((t) => t !== "Unassigned").length} teams`} />
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-muted-ink">
            <th className="px-5 py-2 font-semibold">Author</th>
            <th className="px-2 py-2 font-semibold">Team</th>
            <th className="px-2 py-2 font-semibold">From</th>
            <th className="px-5 py-2" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {q.data.authors.map((a) => (
            <tr key={a.person.id} className="border-t border-line-soft">
              <td className="px-5 py-2.5 font-semibold">{a.person.full_name}</td>
              <td className={cn("px-2 py-2.5", a.team === "Unassigned" && "text-muted-ink")}>{a.team}</td>
              <td className="px-2 py-2.5 text-[12px] text-muted-ink">{a.detail}</td>
              <td className="px-5 py-2.5 text-right">
                {canEdit ? <Button variant="outline" size="sm" onClick={() => { setEditing(a); setTeam(a.source === "manual" ? a.team : ""); }}>Set team</Button> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-line px-5 py-3 text-[12px] text-muted-ink">
        Teams come from GitLab group membership (mapped above). A team set here overrides it. Authors with neither show as Unassigned.
      </p>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Team for {editing?.person.full_name}</DialogTitle>
            <DialogDescription>Overrides the GitLab group. Clear it to use the group again.</DialogDescription>
          </DialogHeader>
          <Select value={team} onValueChange={setTeam}>
            <SelectTrigger aria-label="Team" className="w-full"><SelectValue placeholder="Pick a team" /></SelectTrigger>
            <SelectContent>
              {q.data.teams.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              <SelectItem value="__clear">Use the GitLab group</SelectItem>
            </SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button disabled={!team || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => setEditing(null) })}>Save team</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

export function ReposTab({ canAdd }: { canAdd: boolean }) {
  const q = useApiQuery(["repos"], () => unwrap(api.GET("/api/repos")));
  const [add, setAdd] = useState(false);
  const [mode, setMode] = useState<{ id: string; path: string; take: boolean } | null>(null);
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading />;
  return (
    <Panel className="overflow-hidden">
      <PanelHeader help="people.repos" title="Reviewer assignment" meta={q.data.taken_over}>
        {canAdd ? <Button onClick={() => setAdd(true)}>Add repository</Button> : null}
      </PanelHeader>
      <div className="overflow-x-auto">
        <table className="md-cards w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="text-left text-[12px] text-muted-ink">
              <th className="px-5 py-2 font-semibold">Repository</th>
              <th className="px-2 py-2 font-semibold">Connection</th>
              <th className="px-2 py-2 font-semibold">Owners</th>
              <th className="px-2 py-2 font-semibold">Reviewers</th>
              <th className="px-5 py-2 font-semibold">Open MRs</th>
            </tr>
          </thead>
          <tbody>
            {q.data.repos.map((r) => (
              <tr key={r.settings.id} className="border-t border-line-soft">
                <td className="md-card-full px-5 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[13px] font-semibold break-all">{r.settings.project_path}</span>
                    {r.pilot ? <span className="rounded bg-tint px-1.5 text-[11px] font-bold text-pill-ink">Pilot</span> : null}
                  </div>
                  {!r.plan_job ? (
                    <div className="text-[12px] text-muted-ink">No mergeduty-plan job yet: destroys are estimated</div>
                  ) : null}
                  <div className="text-[12px] text-muted-ink">{r.settings.host} · token {r.settings.token_ref}</div>
                </td>
                <td className="px-2 py-3">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", r.status === "ok" ? "bg-good-soft text-good" : "bg-subtle text-ink")}>{r.status_label}</span>
                </td>
                <td className="num px-2 py-3 text-[12px]">{r.codeowners_rules} rules from CODEOWNERS</td>
                <td className="md-card-full px-2 py-3">
                  {/* EXISTING-BOTS §2: the mode as a plain sentence, with the one action that changes it. */}
                  <div className="flex flex-wrap items-center gap-x-1.5 text-[13px]">
                    <span>{r.mode_line}</span>
                    {canAdd ? (
                      <>
                        <span className="text-muted-ink">·</span>
                        <button
                          type="button"
                          className="md-hit font-semibold text-action hover:underline"
                          onClick={() => setMode({ id: r.settings.id, path: r.settings.project_path, take: r.mode !== "taken_over" })}
                        >
                          {r.mode === "taken_over" ? "Hand back" : "Take over"}
                        </button>
                      </>
                    ) : null}
                  </div>
                  {r.two_systems ? (
                    <div className="mt-1 text-[12px] font-semibold text-warn">
                      Two systems are assigning reviewers here. Ask for the older bot to be switched off.
                    </div>
                  ) : r.suggest_switch_off ? (
                    <div className="mt-1 text-[12px] text-muted-ink">Two weeks with no clashes: ask for the older bot to be switched off here.</div>
                  ) : null}
                </td>
                <td className="num px-5 py-3" data-label="Open MRs">{r.open_mrs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {add && <AddRepo open onOpenChange={setAdd} />}
      {mode ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setMode(null)}
          title={mode.take ? `Take over reviewer picking on ${mode.path}?` : `Hand ${mode.path} back to the older bot?`}
          body={
            mode.take
              ? "MergeDuty sets the reviewer to whoever is on duty today and posts one message per MR in the team channel, updated as the MR changes. The older bot must be switched off for this repo by whoever runs it: MergeDuty can't switch it off."
              : "MergeDuty stops setting reviewers and stops the per-MR posts on this repo. It keeps watching: the queue, attention reasons and destroy watch stay."
          }
          confirmLabel={mode.take ? "Take over" : "Hand back"}
          run={(preview, version) =>
            unwrap(
              api.POST(mode.take ? "/api/repos/{repo_id}/take-over" : "/api/repos/{repo_id}/hand-back", {
                params: { path: { repo_id: mode.id } },
                body: { preview, version },
              }),
            )
          }
        />
      ) : null}
    </Panel>
  );
}

/** Manage › Team › People and pool. */
export function PoolPage() {
  const me = useMe();
  const q = useApiQuery(["people"], () => unwrap(api.GET("/api/people")));
  const manager = can(me, "pool.edit");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string>();
  const [adding, setAdding] = useState(false);
  const passwordMode = useAuthMode() === "password";
  const accounts = useAccounts(passwordMode && manager);
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const [confirmOrder, setPendingOrderConfirm] = useState(false);
  const [joining, setJoining] = useState<Row | null>(null);
  const [joinAt, setJoinAt] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const rows = useMemo(() => {
    const all = q.data?.pool ?? [];
    if (!pendingOrder) return all;
    return pendingOrder.map((id, i) => ({ ...all.find((r) => r.person.id === id)!, position: i + 1 }));
  }, [q.data, pendingOrder]);
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading rows={4} />;
  const editing = rows.find(row => row.person.id === editingId);
  const shown = rows.filter((r) => !search || `${r.person.display_name} ${r.person.email}`.toLowerCase().includes(search.toLowerCase()));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = rows.map((r) => r.person.id);
    setPendingOrder(arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="People and pool" sub={manager ? "Drag reviewers to change the rotation. Select a name to edit access or availability." : "Reviewers are listed in rotation order."}>
        {passwordMode && manager ? <Button onClick={() => setAdding(true)}>Add person</Button> : null}
      </PageHeader>
      <AddPersonDialog open={adding} onOpenChange={setAdding} />
          <div className="grid items-start gap-5">
            <Panel className="overflow-hidden">
              <PanelHeader help="people.pool" title="Rotation order" meta={`· ${q.data.pool.length} in the pool${q.data.others.filter((o) => o.role === "manager").length ? ", 1 manager" : ""}`}>
                <Input className="h-9 w-[200px]" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search people" />
              </PanelHeader>
              <div className="overflow-x-auto">
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                  <table className="md-cards w-full min-w-[560px] text-[13px]">
                    <thead>
                      <tr className="text-left text-[12px] text-muted-ink">
                        <th className="px-3 py-2 font-semibold">Order</th>
                        <th className="px-2 py-2 font-semibold">Person</th>
                        <th className="px-2 py-2 font-semibold">Status</th>
                        <th className="px-4 py-2 text-right font-semibold">Open MRs</th>
                      </tr>
                    </thead>
                    <tbody>
                      <SortableContext items={shown.map((r) => r.person.id)} strategy={verticalListSortingStrategy}>
                        {shown.map((r) => <SortableRow key={r.person.id} row={r} manager={manager} draggable={manager && !search} onEdit={r => setEditingId(r.person.id)} account={passwordMode ? accounts.get(r.person.id) : undefined} />)}
                      </SortableContext>
                      {q.data.waiting.filter(w => !search || (w.person.display_name + " " + w.person.email).toLowerCase().includes(search.toLowerCase())).map((w) => (
                        <tr key={w.person.id} className="border-t border-line-soft">
                          <td className="px-3 py-2.5 text-muted-ink">–</td>
                          <td className="md-card-grow px-2 py-2.5"><span title={w.person.email} className="font-semibold">{w.person.display_name}</span></td>
                          <td className="md-card-last px-2 py-2.5"><span title={w.status_label} className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap text-warn">Not in the rotation</span></td>
                          <td className="md-card-last px-4 py-2.5 text-right">{manager ? <Button size="sm" onClick={() => setJoining(w)}>Add to rotation</Button> : null}</td>
                        </tr>
                      ))}
                      {q.data.others.filter((o) => o.role === "manager" && (!search || (o.display_name + " " + o.email).toLowerCase().includes(search.toLowerCase()))).map((o) => (
                        <tr key={o.id} className="border-t border-line-soft text-muted-ink">
                          <td className="px-3 py-2.5">–</td>
                          <td className="md-card-grow px-2 py-2.5"><span title={o.email} className="font-semibold text-ink">{o.display_name}</span> <span className="rounded-md bg-subtle px-1.5 py-0.5 text-[12px] font-semibold text-ink">Manager</span></td>
                          <td className="md-card-last px-2 py-2.5"><span className="rounded-full bg-subtle px-2.5 py-0.5 text-[12px] font-semibold">Not in the pool</span></td>
                          <td />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </DndContext>
              </div>
              {pendingOrder || !manager ? (
              <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-[12px] text-muted-ink">
                {pendingOrder ? (
                  <>
                    <span className="font-semibold text-ink">Pool order changed.</span>
                    <Button size="sm" onClick={() => setPendingOrderConfirm(true)}>Save order</Button>
                    <Button size="sm" variant="ghost" onClick={() => setPendingOrder(null)}>Discard</Button>
                  </>
                ) : (
                  "You can edit your own availability here. The manager changes roles, the pool order and other people."
                )}
              </div>
              ) : null}
            </Panel>
          </div>
      {editing ? <EditPerson key={editing.person.id} row={editing} people={q.data} onClose={() => setEditingId(undefined)} account={passwordMode ? accounts.get(editing.person.id) : undefined} /> : null}
      {joining ? (
        <ConfirmAction
          open
          onOpenChange={(o) => !o && setJoining(null)}
          title={`Add ${joining.person.display_name} to the rotation?`}
          body="Pick their place in the order. Each day's backup is on duty the next day, so put a new joiner after an experienced person. The next 3 days stay as they are."
          confirmLabel="Add and notify"
          inputsKey={joinAt}
          run={(preview, version) =>
            unwrap(api.POST("/api/pool/{pid}/add", { params: { path: { pid: joining.person.id } }, body: { position: joinAt ? Number(joinAt) - 1 : null, preview, version } }))
          }
        >
          <div className="space-y-1.5">
            <Label htmlFor="join-at">Order (1 to {q.data.pool.length + 1})</Label>
            <Select value={joinAt} onValueChange={setJoinAt}>
              <SelectTrigger id="join-at" className="w-full"><SelectValue placeholder={`Last (${q.data.pool.length + 1})`} /></SelectTrigger>
              <SelectContent>
                {q.data.pool.map((r) => (
                  <SelectItem key={r.person.id} value={String((r.position ?? 0) + 1)}>
                    {(r.position ?? 0) + 1}: after {r.person.display_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </ConfirmAction>
      ) : null}
      {pendingOrder ? (
        <ConfirmAction
          open={confirmOrder}
          onOpenChange={setPendingOrderConfirm}
          title="Save the new pool order?"
          body="Each day's backup is on duty the next day, so neighbours in the order are paired. Past days, pinned days and the next 3 days stay. These days change:"
          confirmLabel="Save and notify"
          run={async (preview, version) => {
            const r = await unwrap(api.POST("/api/pool/order", { body: { order: pendingOrder, preview, version } }));
            if (!preview) setPendingOrder(null);
            return r;
          }}
        />
      ) : null}
    </div>
  );
}
