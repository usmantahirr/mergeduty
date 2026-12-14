"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { CHART, ChartPanel, LegendDot, useDrill } from "@/components/charts/chart-panel";
import dynamic from "next/dynamic";

import { ArrivalHeatmap, ChecklistBars, QualityCard, Sparkline, SplitBars } from "@/components/charts/insight-charts";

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

function TrendSlot() {
  return <div style={{ height: 150 }} className="rounded-md bg-inset" />;
}
// Performance pass: recharts loads only here, when the chart renders.
const WaitTrend = dynamic(() => import("@/components/charts/recharts-charts").then((m) => m.WaitTrend), {
  ssr: false,
  loading: TrendSlot,
});

type Period = "12w" | "4w" | "1w";

function exportCsv(d: Schemas["InsightsView"]) {
  const head = ["week", "mrs", "median_hours_to_first_review", "p90_hours_to_first_review", "still_waiting", "destroys_caught", "destroys_approved_anyway"];
  const rows = d.trend.map((w, i) => [w.week, w.count, w.median_hours ?? "", w.p90_hours ?? "", w.still_waiting, d.quality.weeks[i]?.caught ?? "", d.quality.weeks[i]?.approved_anyway ?? ""]);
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

function Tile({ t, launchIndex }: { t: Schemas["InsightTile"]; launchIndex: number }) {
  const body = (
    <>
      <div className="text-[13px] font-medium text-muted-ink">{t.label}</div>
      <div className="flex items-baseline gap-2">
        <span className={cn("num mt-1 text-[26px] leading-tight font-bold tracking-[-0.02em]", t.tone === "bad" ? "text-warn" : "text-ink")}>{t.value}</span>
        {t.change ? <span className="num text-[13px] font-semibold text-muted-ink">{t.change}</span> : null}
      </div>
      <div className="mt-2">
        <Sparkline values={t.spark} launchIndex={launchIndex} label={`${t.label}, last 12 weeks`} />
      </div>
      <div className="num t-meta mt-1">{t.sub}</div>
    </>
  );
  const cls = "block px-5 py-4";
  return t.href ? (
    <a href={t.href} title={`${t.hover} ${t.n}.`} className={cn(cls, "text-inherit no-underline hover:bg-subtle")}>{body}</a>
  ) : (
    <div title={`${t.hover} ${t.n}.`} className={cls}>{body}</div>
  );
}

function ReviewSpeed({ tabs }: { tabs: React.ReactNode }) {
  const me = useMe();
  const [period, setPeriod] = useState<Period>("12w");
  const [repo, setRepo] = useState("all");
  const [clock, setClock] = useState<"working" | "wall">("working");
  const [targetOpen, setTargetOpen] = useState(false);
  const drill = useDrill();
  const q = useApiQuery(["insights", period, repo, clock], () =>
    unwrap(api.GET("/api/insights", { params: { query: { period, repo, clock } } })), { keepPrevious: true });
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Insights" sub={d?.period_label}>
        <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <SelectTrigger className="h-9 w-[124px] bg-panel" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="12w">12 weeks</SelectItem>
            <SelectItem value="4w">4 weeks</SelectItem>
            <SelectItem value="1w">Last week</SelectItem>
          </SelectContent>
        </Select>
        <Select value={repo} onValueChange={setRepo}>
          <SelectTrigger className="h-9 w-[190px] bg-panel" aria-label="Repository"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All repos</SelectItem>
            {(d?.repos ?? []).map((r) => <SelectItem key={r.id} value={r.id}>{r.path}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={clock} onValueChange={(v) => setClock(v as "working" | "wall")}>
          <SelectTrigger className="h-9 w-[148px] bg-panel" aria-label="Hours"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="working">Working hours</SelectItem>
            <SelectItem value="wall">Clock hours</SelectItem>
          </SelectContent>
        </Select>
        {d && !d.target_hours && can(me, "settings.turnaround") ? (
          // Text audit: the "Are we meeting the target?" panel becomes one button.
          <Button variant="outline" onClick={() => setTargetOpen(true)}>Set a target</Button>
        ) : null}
        <Button variant="outline" disabled={!d} onClick={() => d && exportCsv(d)}>Export CSV</Button>
      </PageHeader>
      {tabs}

      {!d ? (
        <Loading rows={4} />
      ) : (
        <>
          <Panel className="relative">
            <div className="absolute top-3 right-3">
              <HelpButton id="insights.figures" />
            </div>
            <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x [&>*:last-child]:pr-12">
              {d.tiles.map((t) => <Tile key={t.key} t={t} launchIndex={d.trend.findIndex((w) => w.after_launch)} />)}
            </div>
          </Panel>

          <ChartPanel help="insights.trend" question={d.answers.trend.question} answer={d.answers.trend.answer} useIt={d.answers.trend.use_it} legend={<span className="num">{d.since_label}</span>}>
            <WaitTrend weeks={d.trend} target={d.target_hours} onWeek={(w) => drill.open({ title: `MRs ready in the week of ${w.label}`, ids: w.mr_ids })} />
          </ChartPanel>

          <div className="grid gap-5 lg:grid-cols-2">
            <ChartPanel help="insights.split" question={d.answers.split.question} answer={d.answers.split.answer} useIt={d.answers.split.use_it} legend={<span className="num">{d.since_label}</span>}>
              <SplitBars bars={d.split} />
            </ChartPanel>
            <ChartPanel help="insights.checklist" question={d.answers.checklist.question} answer={d.answers.checklist.answer} useIt={d.answers.checklist.use_it} legend={<><LegendDot color={CHART.before}>Before launch</LegendDot><LegendDot color={CHART.action}>Last 4 weeks</LegendDot></>}>
              <ChecklistBars rates={d.checklist.rates} />
            </ChartPanel>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
          <ChartPanel help="insights.quality" question={d.answers.quality.question} answer={d.answers.quality.answer} useIt={d.answers.quality.use_it} legend={<span className="num">{d.since_label}</span>}>
            <QualityCard q={d.quality} launchIndex={d.trend.findIndex((w) => w.after_launch)} />
          </ChartPanel>

          <ChartPanel help="insights.heatmap" question={d.answers.heatmap.question} answer={d.answers.heatmap.answer} useIt={d.answers.heatmap.use_it}>
            {d.heatmap.notify_share != null ? (
              <p className="t-meta -mt-2 mb-1">
                {d.heatmap.notify_at} message: before {d.heatmap.notify_share}% of arrivals.
              </p>
            ) : null}
            <ArrivalHeatmap heat={d.heatmap} period={d.heatmap.period_label} />
          </ChartPanel>
          </div>
        </>
      )}
      {drill.node}
      <TargetDialog open={targetOpen} onOpenChange={setTargetOpen} />
    </div>
  );
}

/** Insights tabs (14 Dec): Team overview folds in here as a tab, for managers. Links keep ?tab=team shareable. */
function InsightsTabs({ tab }: { tab: "speed" | "team" }) {
  const tabs = [
    { key: "speed", label: "Review speed", href: "/insights" },
    { key: "team", label: "Team", href: "/insights?tab=team" },
  ];
  return (
    <nav aria-label="Insights" data-words-skip className="-mt-2 flex gap-6 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          scroll={false}
          aria-current={tab === t.key ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex min-h-10 items-center border-b-2 text-[14px] font-semibold no-underline",
            tab === t.key ? "border-action text-action" : "border-transparent text-muted-ink hover:text-ink",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

function Insights() {
  const me = useMe();
  const params = useSearchParams();
  const team = can(me, "read.team_overview");
  const tab = team && params.get("tab") === "team" ? "team" : "speed";
  const tabs = team ? <InsightsTabs tab={tab} /> : null;
  if (tab === "speed") return <ReviewSpeed tabs={tabs} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Insights" sub="Destroy watch, requesting teams and load" />
      {tabs}
      <TeamOverview />
    </div>
  );
}

export default function InsightsPage() {
  return (
    <Suspense fallback={<Loading rows={4} />}>
      <Insights />
    </Suspense>
  );
}
