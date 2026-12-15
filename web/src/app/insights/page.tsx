"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { useDrill } from "@/components/charts/chart-panel";
import { WaitTrend, hours } from "@/components/charts/wait-trend";
import { Bottlenecks, linkStyle, type ReportProps, type Review } from "@/components/charts/evidence";
import { ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { HelpButton } from "@/components/md/help";
import { TeamOverview } from "@/components/team/team-overview";
import { cn } from "@/lib/utils";

type Period = "12w" | "4w" | "1w";

function exportCsv(d: Schemas["InsightsView"]) {
  const head = ["week", "repo", "clock", "zone", "arrived", "median_hours_to_first_review_or_age", "p90_hours_to_first_review_or_age",
    "still_waiting", "first_decisions", "first_decisions_by_backup", "merged_or_closed", "arrivals_still_open",
    "undeclared_question_or_escalation_first", "undeclared_approved_first", "undeclared_no_decision"];
  const rows = d.trend.slice(-parseInt(d.period, 10)).map(w => {
    const risk = w.reviews.filter(r => r.undeclared);
    return [w.week, d.repo, d.clock, d.zone, w.count, w.median_hours ?? "", w.p90_hours ?? "", w.still_waiting,
      w.resolved.length, w.resolved.filter(r => r.by_backup).length, w.finished.length, w.open_ids.length,
      risk.filter(r => r.first === "request_info" || r.first === "escalate").length,
      risk.filter(r => r.first === "approve").length, risk.filter(r => !r.first).length];
  });
  const csv = [head, ...rows].map((r) => r.join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `mergeduty-insights-${d.period}-${d.repo}-${d.clock}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function TargetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [hours, setHours] = useState("4");
  const save = useAction(() => unwrap(api.PUT("/api/settings/target", { body: { minutes: Math.round(Number(hours) * 60) } })));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Set a turnaround target</DialogTitle>
          <DialogDescription>Working hours from ready to first human review. Turns on &quot;waiting past target&quot; and the midday nudge.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="target-h">Target in working hours</Label>
          <Input id="target-h" type="number" min={0.5} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!(Number(hours) > 0) || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => onOpenChange(false) })}>
            Save target
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Week = Schemas["TrendWeek"];
const stages = [
  ["review", "With reviewers"], ["author", "Waiting on author"],
  ["escalation", "Escalated"], ["merge", "Ready to merge"],
] as const;

function WeeklyWork({ data, drill, openWeek }: {
  data: Schemas["InsightsView"]; drill: ReturnType<typeof useDrill>; openWeek: (w: Week) => void;
}) {
  const weeks = data.trend.slice(-parseInt(data.period, 10)).reverse();
  const total = Object.values(data.open_work).reduce((sum, rows) => sum + rows.length, 0);
  const columns = ["Arrived", "First decisions", "By backup", "Merged or closed", "Arrivals still open"];
  return <Panel className="min-w-0 px-4 py-4 sm:px-5" >
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      <h2 className="text-[15px] font-semibold">{total} open now · all dates</h2>
      {stages.map(([key, title]) => {
        const reviews = data.open_work[key] ?? [];
        return <button key={key} disabled={!reviews.length}
          className="inline-flex min-h-9 items-center gap-2 text-[13px] text-action hover:underline disabled:text-muted-ink disabled:no-underline"
          onClick={() => drill.open({ title: title + " · Open now", reviews, clock: data.clock })}>
          {title} <strong className="num">{reviews.length}</strong>
        </button>;
      })}
    </div>
    <details className="mt-2 border-t border-line-soft pt-2">
      <summary className="cursor-pointer py-1 text-[13px] font-semibold text-action">Weekly activity · {data.period_label.split(" · ")[0]}</summary>
      <p className="my-2 text-xs leading-5 text-muted-ink">
        First decisions include requests for information and escalations. Decisions and finishes can include earlier arrivals.
        By backup counts those decisions made by the backup on the day. The last column counts that week’s arrivals still open today.
      </p>
      <div className="hidden grid-cols-6 border-b border-line py-2 text-right text-xs text-muted-ink sm:grid" aria-hidden>
        <span className="text-left">Week of</span>{columns.map(label => <span key={label}>{label}</span>)}
      </div>
      {weeks.map(w => {
        const groups = [w.reviews, w.resolved, w.resolved.filter(r => r.by_backup), w.finished, w.reviews.filter(r => w.open_ids.includes(r.id))];
        return <div key={w.week} className="grid grid-cols-2 items-center gap-x-3 border-b border-line-soft py-2 text-[13px] last:border-0 sm:grid-cols-6 sm:gap-0 sm:py-0">
          <time className="col-span-2 font-medium sm:col-span-1" dateTime={w.week}>{w.label}</time>
          {groups.map((reviews, i) => <button key={columns[i]} aria-label={`${columns[i]} · ${reviews.length} · week of ${w.label}`}
            disabled={!reviews.length} className="num flex min-h-10 items-center justify-between gap-2 text-action hover:underline disabled:text-muted-ink disabled:no-underline sm:justify-end"
            onClick={() => i === 0 ? openWeek(w) : drill.open({ title: columns[i] + " · Week of " + w.label, reviews, clock: data.clock })}>
            <span className="text-xs text-muted-ink sm:hidden">{columns[i]}</span>{reviews.length}
          </button>)}
        </div>;
      })}
    </details>
  </Panel>;
}

function Insights() {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const rawPeriod = params.get("period");
  const period: Period = rawPeriod === "12w" || rawPeriod === "4w" ? rawPeriod : "1w";
  const repo = params.get("repo") || "all";
  const clock = params.get("clock") === "wall" ? "wall" : "working";
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    next.set(key, value);
    router.replace("?" + next, { scroll: false });
  }
  const [targetOpen, setTargetOpen] = useState(false);
  const drill = useDrill();
  const q = useApiQuery(["insights", period, repo, clock], () =>
    unwrap(api.GET("/api/insights", { params: { query: { period, repo, clock } } })));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  const manager = can(me, "read.team_overview");
  const rawTab = params.get("tab");
  const tab = rawTab === "risk" || (rawTab === "team" && params.get("section") === "destroys") ? "risk"
    : rawTab === "team" && manager ? "team" : rawTab === "bottlenecks" ? "bottlenecks" : "overview";
  const tabs = [["overview", "Overview"], ["bottlenecks", "Bottlenecks"],
    ...(manager ? [["team", "Team & capacity"]] : []), ["risk", "Risk & quality"]];
  const rows = d?.trend.slice(-parseInt(period, 10)).flatMap(w => w.reviews) ?? [];
  function openWeek(w: Schemas["TrendWeek"]) {
    if (!d || q.isPlaceholderData) return;
    const end = new Date(w.week + "T00:00:00Z");
    end.setUTCDate(end.getUTCDate() + 6);
    const query = new URLSearchParams({ ready_from: w.week, ready_to: end.toISOString().slice(0, 10) });
    if (repo !== "all") query.set("repo", repo);
    drill.open({ title: "MRs ready in the week of " + w.label, reviews: w.reviews, clock, list: "/mrs?" + query });
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Insights" sub={d && d.period_label + " · " + d.zone}>
        <Select value={period} onValueChange={(v) => filter("period", v)}>
          <SelectTrigger className="h-9 w-[124px] bg-panel" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="12w">12 weeks</SelectItem>
            <SelectItem value="4w">4 weeks</SelectItem>
            <SelectItem value="1w">Last week</SelectItem>
          </SelectContent>
        </Select>
        <Select value={repo} onValueChange={v => filter("repo", v)}>
          <SelectTrigger className="h-9 w-[190px] bg-panel" aria-label="Repository"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All repos</SelectItem>
            {(d?.repos ?? []).map((r) => <SelectItem key={r.id} value={r.id}>{r.path}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={clock} onValueChange={(v) => filter("clock", v)}>
          <SelectTrigger className="h-9 w-[148px] bg-panel" aria-label="Hours"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="working">Working hours</SelectItem>
            <SelectItem value="wall">Clock hours</SelectItem>
          </SelectContent>
        </Select>
        {tab === "overview" && clock === "working" && d && !d.target_hours && can(me, "settings.turnaround") ? (
          // Text audit: the "Are we meeting the target?" panel becomes one button.
          <Button variant="outline" onClick={() => setTargetOpen(true)}>Set a target</Button>
        ) : null}
        <Button variant="outline" disabled={!d || q.isPlaceholderData} onClick={() => d && exportCsv(d)}>Export weekly CSV</Button>
      </PageHeader>
      <nav aria-label="Insights" data-words-skip className="-mt-2 flex gap-5 overflow-x-auto border-b border-line">
        {tabs.map(([key,label]) => {
          const next = new URLSearchParams(params.toString());
          next.set("tab", key);
          next.delete("section");
          return <Link key={key} href={"?" + next} scroll={false} aria-current={tab === key ? "page" : undefined}
            className={cn("inline-flex min-h-11 shrink-0 items-center border-b-2 text-sm font-semibold no-underline",
              tab === key ? "border-action text-action" : "border-transparent text-muted-ink hover:text-ink")}>
            {label}
          </Link>;
        })}
      </nav>
      {!d ? <Loading rows={4} /> : tab === "overview" ? <Overview data={d} rows={rows} drill={drill} openWeek={openWeek} />
        : tab === "bottlenecks" ? <Bottlenecks data={d} rows={rows} drill={drill} manager={manager} />
        : <TeamOverview data={d} rows={rows} drill={drill} manager={manager} tab={tab} />}
      {drill.node}
      <TargetDialog open={targetOpen} onOpenChange={setTargetOpen} />
    </div>
  );
}

function waiting(rows: Review[]) {
  return rows.filter(r => r.waiting).sort((a,b) => (b.wait_minutes ?? 0) - (a.wait_minutes ?? 0));
}

function Overview({ data, rows, drill, openWeek }: ReportProps & { openWeek: (w: Week) => void }) {
  const { current: c, previous, clock, launch_comparison: comparison } = data;
  const pending = waiting(rows);
  const mine = pending.filter(r => r.mine);
  const oldest = pending[0];
  const target = data.target_hours;
  const overdue = target == null ? [] : pending.filter(r => (r.wait_minutes ?? 0) > Math.round(target * 60));
  const sample = rows.filter(r => r.wait_minutes != null).sort((a,b) => b.wait_minutes! - a.wait_minutes!);
  const done = sample.filter(r => !r.waiting);
  const merged = rows.filter(r => r.merge_minutes != null).sort((a,b) => b.merge_minutes! - a.merge_minutes!);
  const show = (title: string, reviews: Review[]) => drill.open({ title, reviews, clock });
  const comparable = previous && previous.samples + previous.pending >= 5 && sample.length >= 5;
  const metrics = [
    { label: "Waiting for first review", value: c.pending + " of " + c.count, list: pending,
      sub: oldest ? "Oldest " + oldest.ref + " · " + oldest.duration + " · " + (oldest.followup || oldest.reviewer || "Unassigned") : c.count ? "None waiting" : "No arrivals" },
    { label: "Median wait", value: hours(c.median), list: sample,
      sub: comparable ? "Previously " + hours(previous.median) : sample.length + " measured" },
    { label: "90th percentile", value: hours(c.p90), list: sample,
      sub: comparable ? "Previously " + hours(previous.p90) : sample.length + " measured" },
    { label: "Median to merge", value: hours(c.merge_median), list: merged,
      sub: c.merged + " merged" + (previous && previous.merged >= 5 && c.merged >= 5 ? " · was " + hours(previous.merge_median) : "") },
  ];
  return <>
    <Panel className="min-w-0">
      <div className="grid grid-cols-2 border-b border-line-soft md:grid-cols-4">
        {metrics.map(m => <button key={m.label} disabled={!m.list.length} className="group px-4 py-4 text-left enabled:hover:bg-subtle sm:px-5"
          onClick={() => show(m.label, m.list)}>
          <span className="text-[13px] font-medium text-muted-ink">{m.label}</span>
          <strong className="num my-1 block text-2xl tracking-tight group-enabled:group-hover:text-action">{m.value}</strong>
          <span className="num t-meta">{m.sub}</span>
        </button>)}
      </div>
      <div className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="t-card">First review in {data.unit}</h2><HelpButton id="insights.trend" />
          {target != null && <button className={cn(linkStyle, "text-[13px]")} disabled={!overdue.length}
            onClick={() => show("Waiting past target", overdue)}>{overdue.length} waiting past target</button>}
          {(!data.load || mine.length > 0) && <button className={cn(linkStyle, "text-[13px] sm:ml-auto")} disabled={!mine.length}
            onClick={() => show("Waiting · My responsibilities", mine)}>My responsibilities · {mine.length}</button>}
        </div>
        <p className="mb-4 text-[13px] leading-5 text-muted-ink">
          Waits include the current age of pending reviews.{" "}
          {done.length > 0 && <button className={linkStyle} onClick={() => show("Completed first reviews", done)}>
            {done.length} completed first reviews
          </button>}
          {done.length > 0 && <> · Median {hours(c.completed_median)} · p90 {hours(c.completed_p90)}</>}
          {c.count > sample.length && <> · {c.count - sample.length} closed without review</>}
        </p>
        <WaitTrend data={data} onWeek={openWeek} onWaiting={w => show("Waiting · Week of " + w.label, waiting(w.reviews))} />
        <div className="t-meta mt-3 flex flex-wrap justify-between gap-2 border-t border-line-soft pt-3">
          <span>{comparable ? "Previous period · " + previous.start + " – " + previous.end : "No comparable previous period"}</span>
          {clock === "wall" && <span>Clock hours include nights and weekends. Targets use working hours.</span>}
          {!!c.count && comparison.length === 2 && comparison.every(p => p.samples + p.pending >= 5) &&
            <details>
              <summary className="cursor-pointer font-medium text-action">Compare around launch</summary>
              {comparison.map((p,i) => <p className="mt-1" key={p.start}>{i ? "After" : "Before"} · {p.start} – {p.end} · {p.count} arrivals · Median {hours(p.median)} · p90 {hours(p.p90)}</p>)}
            </details>}
        </div>
      </div>
    </Panel>
    <WeeklyWork data={data} drill={drill} openWeek={openWeek} />
  </>;
}

export default function InsightsPage() {
  return <Suspense fallback={<Loading rows={4} />}><Insights /></Suspense>;
}
