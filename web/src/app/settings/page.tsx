"use client";

import { useEffect, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

type Rot = Schemas["RotationSettings"];
type Repo = Schemas["RepoSettings"];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ZONES = ["Europe/Amsterdam", "Europe/London", "Europe/Berlin", "America/New_York", "Asia/Singapore", "UTC"];
const FIELD_LABELS: Record<string, string> = {
  summary: "Summary",
  ticket: "Linked ticket",
  areas: "Areas",
  environments: "Environments",
  expected_destroys: "Expected destroys or replacements",
  test_evidence: "Test evidence",
  rollback_plan: "Rollback plan",
  dependent_mrs: "Dependent MRs",
};

function Row({ label, hint, id, children }: { label: string; hint?: string; id?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-line-soft px-5 py-3.5 first:border-0 sm:grid-cols-[260px_minmax(0,1fr)] sm:items-center">
      {/* Shared list text (design round 8 Dec): title 14/600 text-1, subline 12 text-3, 2 px apart. */}
      <div className="flex flex-col gap-0.5">
        <div id={id ? `${id}-label` : undefined} className="text-[14px] leading-5 font-semibold text-ink">{label}</div>
        {hint ? <div id={id ? `${id}-hint` : undefined} className="t-meta">{hint}</div> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const BASIC = ["time_zone", "notify_at", "working_days", "overflow_max_open", "secondary_max_open", "turnaround_target_minutes"] as const;
const ADVANCED = ["channels", "llm", "shadow_mode", "monday_digest", "tone_emoji", "timeline_max_people"] as const;

/** Percent of weekday arrivals at or after a time of day: the same rule as domain/metrics.share_after. */
function shareAfter(slots: number[], hhmm: string): number | null {
  const total = slots.reduce((a, b) => a + b, 0);
  const [h, m] = hhmm.split(":").map(Number);
  if (!total || Number.isNaN(h)) return null;
  const first = Math.floor((h * 60 + (m || 0) + 14) / 15);
  return Math.round((100 * slots.slice(first).reduce((a, b) => a + b, 0)) / total);
}

const MODES: { key: Rot["slack_mode"]; label: string; explain: string }[] = [
  { key: "app", label: "Slack app", explain: "The MergeDuty app posts and sends DMs; buttons work inside Slack. Needs a Slack admin to install the app." },
  { key: "webhook", label: "Webhooks", explain: "Your Slack workflows post the messages; buttons are links that open MergeDuty to confirm. No app needed." },
  { key: "off", label: "Off", explain: "DMs go by email. Team posts show on the dashboard only." },
];

/** N-11, N-12: the Slack delivery mode, saved at once (audited, with undo), and the webhook URLs in webhook mode. */
function SlackModeRow({ mode, hooks, readOnly }: { mode: Rot["slack_mode"]; hooks: Schemas["WebhookUrlView"][]; readOnly: boolean }) {
  const setMode = useAction((m: Rot["slack_mode"]) => unwrap(api.PUT("/api/settings/slack", { body: { mode: m ?? "off" } })));
  const current = MODES.find((m) => m.key === (mode ?? "off")) ?? MODES[2];
  return (
    <>
      <Row id="slack" label="Slack" hint="How messages reach Slack">
        <div className="flex flex-col gap-2">
          <div role="radiogroup" aria-labelledby="slack-label" className="inline-flex gap-0.5 self-start rounded-lg bg-subtle p-[3px]">
            {MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={m.key === current.key}
                disabled={readOnly || setMode.isPending}
                onClick={() => m.key !== current.key && setMode.mutate(m.key)}
                className={cn("min-h-[30px] rounded-md px-3 text-[12px] font-semibold", m.key === current.key ? "bg-panel text-ink shadow-xs" : "text-muted-ink")}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-muted-ink">{current.explain}</p>
        </div>
      </Row>
      {current.key === "webhook" ? hooks.map((h) => <WebhookRow key={h.key} hook={h} readOnly={readOnly} />) : null}
    </>
  );
}

function WebhookRow({ hook, readOnly }: { hook: Schemas["WebhookUrlView"]; readOnly: boolean }) {
  const [url, setUrl] = useState("");
  const save = useAction((u: string) => unwrap(api.PUT("/api/settings/slack/webhooks/{key}", { params: { path: { key: hook.key } }, body: { url: u } })));
  return (
    <Row id={`hook-${hook.key}`} label={`Webhook · ${hook.label}`} hint={hook.masked ? `Saved: ${hook.masked}` : "No URL saved yet"}>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(url.trim(), { onSuccess: () => setUrl("") });
        }}
      >
        <Input
          type="password"
          autoComplete="off"
          aria-labelledby={`hook-${hook.key}-label`}
          className="w-[360px] max-w-full font-mono text-[12px]"
          placeholder={hook.masked ? "Paste a new URL to replace it" : "https://hooks.slack.com/triggers/…"}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={readOnly || !url.trim() || save.isPending}>Save URL</Button>
      </form>
    </Row>
  );
}

function RotationSection({ rot, readOnly, part, hooks = [] }: { rot: Rot; readOnly: boolean; part: "basic" | "advanced"; hooks?: Schemas["WebhookUrlView"][] }) {
  const [v, setV] = useState(rot);
  const arrivals = useApiQuery(["insights", "12w", "all", "working"], () =>
    unwrap(api.GET("/api/insights", { params: { query: { period: "12w", repo: "all", clock: "working" } } })),
  );
  const notifyShare = arrivals.data && v.notify_at ? shareAfter(arrivals.data.heatmap.slots, v.notify_at) : null;
  useEffect(() => setV(rot), [rot]);
  const save = useAction((changes: Partial<Rot>) => unwrap(api.PATCH("/api/settings", { body: changes as Record<string, unknown> })));
  const keys: readonly (keyof Rot)[] = part === "basic" ? BASIC : ADVANCED;
  const dirtyKeys = keys.filter(
    (k) => JSON.stringify(v[k]) !== JSON.stringify(rot[k]),
  );
  const ch = v.channels ?? { slack_dm: true, channel_post: true, email: true };
  return (
    <Panel>
      <PanelHeader help="settings.rotation" title={part === "basic" ? `Rotation · ${rot.name}` : "Messages and modes"}>
        {/* Research 8 Dec: no dead primary button. Save shows once a field that needs it changes; the Slack mode
            and webhook URLs save on their own. */}
        {!readOnly && dirtyKeys.length ? (
          <Button disabled={save.isPending} onClick={() => save.mutate(Object.fromEntries(dirtyKeys.map((k) => [k, v[k]])) as Partial<Rot>)}>
            Save
          </Button>
        ) : null}
      </PanelHeader>
      <fieldset disabled={readOnly}>
        {part === "basic" ? (<>
        <Row label="Time zone">
          <Select value={v.time_zone} onValueChange={(z) => setV({ ...v, time_zone: z })} disabled={readOnly}>
            <SelectTrigger className="w-[240px]"><SelectValue /></SelectTrigger>
            <SelectContent>{ZONES.map((z) => <SelectItem key={z} value={z}>{z}</SelectItem>)}</SelectContent>
          </Select>
        </Row>
        <Row label="Morning message time">
          <div className="flex flex-col gap-3">
            <Input type="time" className="w-[140px]" value={v.notify_at} onChange={(e) => setV({ ...v, notify_at: e.target.value })} />
            {/* Research 8 Dec: one computed line, following the time being edited; amber at 70% or less. */}
            {notifyShare != null ? (
              <p className={cn("text-[13px]", notifyShare <= 70 ? "font-semibold text-warn" : "text-muted-ink")}>
                Goes out before {notifyShare}% of MRs arrive{notifyShare <= 70 ? ": many arrive before the message, so the master starts late" : ""}.
              </p>
            ) : null}
          </div>
        </Row>
        <Row label="Working days">
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1.5 text-[13px]">
                <Checkbox
                  disabled={readOnly}
                  checked={v.working_days.includes(i + 1)}
                  onCheckedChange={(c) => setV({ ...v, working_days: c ? [...v.working_days, i + 1].sort() : v.working_days.filter((x) => x !== i + 1) })}
                />
                {d}
              </label>
            ))}
          </div>
        </Row>
        <Row label="Overflow threshold" hint="Past this many open MRs, new ones go to the secondary">
          <Input type="number" min={1} className="w-[100px]" value={v.overflow_max_open ?? 8} onChange={(e) => setV({ ...v, overflow_max_open: Number(e.target.value) })} />
        </Row>
        <Row label="Backup capacity" hint="Suggest relief when both reviewers reach their limit">
          <Input type="number" min={1} max={500} className="w-[100px]" value={v.secondary_max_open ?? 8} onChange={(e) => setV({ ...v, secondary_max_open: Number(e.target.value) })} />
        </Row>
        <Row label="Turnaround target" hint="Working hours to first review">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              step={0.5}
              className="w-[100px]"
              placeholder="none"
              value={v.turnaround_target_minutes ? v.turnaround_target_minutes / 60 : ""}
              onChange={(e) => setV({ ...v, turnaround_target_minutes: e.target.value ? Math.round(Number(e.target.value) * 60) : null })}
            />
            <span className="text-[13px] text-muted-ink">hours</span>
          </div>
        </Row>
        </>) : (<>
        <SlackModeRow mode={rot.slack_mode} hooks={hooks} readOnly={readOnly} />
        <Row label="Channels" hint="Turn a channel off to stop every message of that kind">
          <div className="flex flex-wrap gap-4 text-[13px]">
            {(["slack_dm", "channel_post", "email"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2">
                <Switch aria-labelledby={`ch-${k}`} disabled={readOnly} checked={ch[k] ?? true} onCheckedChange={(c) => setV({ ...v, channels: { ...ch, [k]: c } })} />
                <span id={`ch-${k}`}>{{ slack_dm: "Slack DMs", channel_post: "Team channel posts", email: "Email" }[k]}</span>
              </label>
            ))}
          </div>
        </Row>
        <Row label="Summary writer" hint="The LLM writes only summary line 1 and the hint sentence; everything else is computed">
          <Select value={v.llm ?? "off"} onValueChange={(l) => setV({ ...v, llm: l as Rot["llm"] })} disabled={readOnly}>
            <SelectTrigger className="w-[240px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="off">Off: templates only</SelectItem>
              <SelectItem value="bedrock">Bedrock (company account)</SelectItem>
              <SelectItem value="anthropic">Anthropic API</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        <Row id="shadow" label="Shadow mode" hint="Compute everything, post no MR comments, send messages to a test channel only">
          <Switch aria-labelledby="shadow-label" aria-describedby="shadow-hint" disabled={readOnly} checked={v.shadow_mode ?? false} onCheckedChange={(c) => setV({ ...v, shadow_mode: c })} />
        </Row>
        <Row id="digest" label="Monday digest" hint="Email and DM to the manager with last week's numbers">
          <Switch aria-labelledby="digest-label" aria-describedby="digest-hint" disabled={readOnly} checked={v.monday_digest ?? true} onCheckedChange={(c) => setV({ ...v, monday_digest: c })} />
        </Row>
        <Row id="tone" label="Emoji and exclamation marks" hint="Off by default. Turn on if your team's posts already use them; the template check follows this">
          <Switch aria-labelledby="tone-label" aria-describedby="tone-hint" disabled={readOnly} checked={v.tone_emoji ?? false} onCheckedChange={(c) => setV({ ...v, tone_emoji: c })} />
        </Row>
        <Row id="timeline" label="Rotation timeline up to" hint="Larger pools open Rotation as a list; anyone can switch">
          <span className="flex items-center gap-2 text-[13px]">
            <Input
              type="number"
              min={2}
              max={50}
              aria-labelledby="timeline-label"
              disabled={readOnly}
              className="w-[90px]"
              value={v.timeline_max_people ?? 10}
              onChange={(e) => setV({ ...v, timeline_max_people: Number(e.target.value) || 10 })}
            />
            people
          </span>
        </Row>
        </>)}
      </fieldset>
    </Panel>
  );
}

function RequiredFields({ rot, readOnly }: { rot: Rot; readOnly: boolean }) {
  const [fields, setFields] = useState(rot.required_fields);
  useEffect(() => setFields(rot.required_fields), [rot]);
  const save = useAction(() => unwrap(api.PATCH("/api/settings", { body: { required_fields: fields } })));
  const dirty = JSON.stringify(fields) !== JSON.stringify(rot.required_fields);
  return (
    <Panel>
      <PanelHeader help="settings.fields" title="Required fields">
        {!readOnly ? <Button disabled={!dirty || !fields.length || save.isPending} onClick={() => save.mutate(undefined)}>Save fields</Button> : null}
      </PanelHeader>
      <div className="grid gap-2 px-5 py-4 sm:grid-cols-2">
        {Object.entries(FIELD_LABELS).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2.5 text-[13px]">
            <Checkbox disabled={readOnly} checked={fields.includes(k)} onCheckedChange={(c) => setFields(c ? [...fields, k] : fields.filter((f) => f !== k))} />
            <span>{label}</span>
            <span className="font-mono text-[11px] text-muted-ink">## {rot.headings?.[k] ?? label}</span>
          </label>
        ))}
      </div>
    </Panel>
  );
}

type RuleRow = { glob: string; value: string };

function RulesSection({ repos, readOnly }: { repos: Repo[]; readOnly: boolean }) {
  const [repoId, setRepoId] = useState(repos[0]?.id ?? "");
  const repo = repos.find((r) => r.id === repoId) ?? repos[0];
  const [areas, setAreas] = useState<RuleRow[]>([]);
  const [envs, setEnvs] = useState<RuleRow[]>([]);
  useEffect(() => {
    setAreas((repo?.area_rules ?? []).map((r) => ({ glob: r.glob, value: r.area })));
    setEnvs((repo?.env_rules ?? []).map((r) => ({ glob: r.glob, value: r.env })));
  }, [repo]);
  const body = {
    repo: repoId,
    area_rules: areas.filter((a) => a.glob).map((a) => ({ glob: a.glob, area: a.value })),
    env_rules: envs.filter((e) => e.glob).map((e) => ({ glob: e.glob, env: e.value })),
  };
  const key = JSON.stringify(body);
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 300);
    return () => clearTimeout(t);
  }, [key]);
  const preview = useApiQuery(["rules-preview", debounced], () => unwrap(api.POST("/api/settings/rules-preview", { body: JSON.parse(debounced) })));
  const save = useAction(() =>
    unwrap(api.PATCH("/api/repos/{repo_id}", { params: { path: { repo_id: repoId } }, body: { area_rules: body.area_rules, env_rules: body.env_rules } })),
  );
  const editor = (title: string, rows: RuleRow[], set: (r: RuleRow[]) => void, valueLabel: string) => (
    <div className="space-y-2">
      <div className="text-[13px] font-semibold">{title}</div>
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input className="h-9 flex-1 font-mono text-[12px]" value={r.glob} disabled={readOnly} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, glob: e.target.value } : x)))} aria-label="Path pattern" />
          <span className="text-muted-ink">→</span>
          <Input className="h-9 w-[110px]" value={r.value} disabled={readOnly} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label={valueLabel} />
          {!readOnly ? <Button variant="ghost" size="sm" onClick={() => set(rows.filter((_, j) => j !== i))} aria-label="Remove rule">Remove</Button> : null}
        </div>
      ))}
      {!readOnly ? <Button variant="outline" size="sm" onClick={() => set([...rows, { glob: "", value: "" }])}>Add rule</Button> : null}
    </div>
  );
  return (
    <Panel>
      <PanelHeader help="settings.paths" title="Areas and environments">
        <Select value={repoId} onValueChange={setRepoId}>
          <SelectTrigger className="h-9 w-[220px]"><SelectValue /></SelectTrigger>
          <SelectContent>{repos.map((r) => <SelectItem key={r.id} value={r.id}>{r.project_path}</SelectItem>)}</SelectContent>
        </Select>
        {!readOnly ? <Button disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save rules</Button> : null}
      </PanelHeader>
      <div className="grid gap-6 px-5 py-4 xl:grid-cols-2">
        <div className="space-y-5">
          {editor("Area rules", areas, setAreas, "Area")}
          {editor("Environment rules", envs, setEnvs, "Environment")}
        </div>
        <div>
          <div className="mb-2 text-[13px] font-semibold">Live preview: the last 20 MRs</div>
          <div className="max-h-[420px] overflow-y-auto rounded-md border border-line">
            <table className="w-full text-[12px]">
              <tbody>
                {(preview.data ?? []).map((m) => (
                  <tr key={m.ref} className="border-t border-line-soft first:border-0">
                    <td className="num px-3 py-1.5 font-mono font-semibold">{m.ref}</td>
                    <td className="px-2 py-1.5">{m.areas.join(", ") || <span className="text-warn">no area</span>}</td>
                    <td className="px-2 py-1.5 text-muted-ink">{m.envs.join(", ") || <span className="text-warn">no env</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function RiskSection({ rot, readOnly }: { rot: Rot; readOnly: boolean }) {
  const [types, setTypes] = useState(rot.risk.protected_types.join("\n"));
  const [addrs, setAddrs] = useState((rot.risk.protected_addresses ?? []).join("\n"));
  const [stateful, setStateful] = useState(rot.risk.stateful_types.join("\n"));
  useEffect(() => {
    setTypes(rot.risk.protected_types.join("\n"));
    setAddrs((rot.risk.protected_addresses ?? []).join("\n"));
    setStateful(rot.risk.stateful_types.join("\n"));
  }, [rot]);
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  const save = useAction(() =>
    unwrap(api.PATCH("/api/settings", { body: { risk: { protected_types: lines(types), protected_addresses: lines(addrs), stateful_types: lines(stateful) } } })),
  );
  return (
    <Panel>
      <PanelHeader help="settings.risk" title="Protected resource rules">
        {!readOnly ? <Button disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save rules</Button> : null}
      </PanelHeader>
      <div className="grid gap-5 px-5 py-4 md:grid-cols-3">
        <div className="space-y-1.5">
          <Label>Protected resource types</Label>
          <Textarea rows={9} className="font-mono text-[12px]" value={types} disabled={readOnly} onChange={(e) => setTypes(e.target.value)} />
          <p className="text-[12px] text-muted-ink">Critical in prod, High elsewhere. * works as a wildcard.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Protected addresses or modules</Label>
          <Textarea rows={9} className="font-mono text-[12px]" placeholder="module.shared.*" value={addrs} disabled={readOnly} onChange={(e) => setAddrs(e.target.value)} />
          <p className="text-[12px] text-muted-ink">Treated like protected types.</p>
        </div>
        <div className="space-y-1.5">
          <Label>Stateful types (may hold data)</Label>
          <Textarea rows={9} className="font-mono text-[12px]" value={stateful} disabled={readOnly} onChange={(e) => setStateful(e.target.value)} />
          <p className="text-[12px] text-muted-ink">High in prod, Medium elsewhere. Undeclared moves one level up.</p>
        </div>
      </div>
    </Panel>
  );
}

function TeamGroupsSection({ rot, readOnly }: { rot: Rot; readOnly: boolean }) {
  const [rows, setRows] = useState(rot.team_groups ?? []);
  useEffect(() => setRows(rot.team_groups ?? []), [rot]);
  const save = useAction(() => unwrap(api.PATCH("/api/settings", { body: { team_groups: rows.filter((r) => r.group && r.team) } })));
  return (
    <Panel>
      <PanelHeader help="settings.teams" title="Requesting teams">
        {!readOnly ? <Button disabled={save.isPending} onClick={() => save.mutate(undefined)}>Save teams</Button> : null}
      </PanelHeader>
      <div className="space-y-2 px-5 py-4">
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input className="h-9 w-[240px] font-mono text-[12px]" value={r.group} disabled={readOnly} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, group: e.target.value } : x)))} aria-label="GitLab group" />
            <span className="text-muted-ink">→</span>
            <Input className="h-9 w-[160px]" value={r.team} disabled={readOnly} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, team: e.target.value } : x)))} aria-label="Team" />
            {!readOnly ? <Button variant="ghost" size="sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button> : null}
          </div>
        ))}
        {!readOnly ? <Button variant="outline" size="sm" onClick={() => setRows([...rows, { group: "", team: "" }])}>Add group</Button> : null}
      </div>
    </Panel>
  );
}

export default function SettingsPage() {
  const me = useMe();
  const q = useApiQuery(["settings"], () => unwrap(api.GET("/api/settings")));
  const readOnly = !can(me, "settings.edit");
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading rows={4} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" sub={readOnly ? "Read only: managers change these." : undefined}>
        <Button variant="outline" asChild><a href="/setup" className="no-underline">Setup checklist</a></Button>
      </PageHeader>
      <RotationSection rot={q.data.rotation} readOnly={readOnly} part="basic" />
      <details className="group flex flex-col gap-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 text-[15px] font-semibold">
          <span className="inline-block transition-transform group-open:rotate-90" aria-hidden>›</span>
          <span title="Slack delivery, channels, summary writer, shadow mode, digest, fields, path and risk rules, teams">Advanced</span>
        </summary>
        <div className="mt-5 flex flex-col gap-5">
          <RotationSection rot={q.data.rotation} readOnly={readOnly} part="advanced" hooks={q.data.slack_webhooks ?? []} />
          <RequiredFields rot={q.data.rotation} readOnly={readOnly} />
          <RulesSection repos={q.data.repos} readOnly={readOnly} />
          <RiskSection rot={q.data.rotation} readOnly={readOnly} />
          <TeamGroupsSection rot={q.data.rotation} readOnly={readOnly} />
        </div>
      </details>
    </div>
  );
}
