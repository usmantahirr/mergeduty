"use client";

import { useState } from "react";

import { ChartPanel, useDrill } from "@/components/charts/chart-panel";
import { ArrivalHeatmap, FieldBars, StageBars, TargetGauge, WaitsCombo } from "@/components/charts/insight-charts";
import { ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { HelpButton } from "@/components/md/help";
import { cn } from "@/lib/utils";

type Period = "12w" | "4w" | "1w";

function exportCsv(d: Schemas["InsightsView"]) {
  const head = ["week", "arrived", "median_hours_to_first_review", "worst_hours", "resolved", "resolved_by_secondary", "missing_fields_per_mr", "past_target"];
  const rows = d.weeks.map((w) => [w.week, w.arrived, w.median_hours ?? "", w.worst_hours ?? "", w.resolved, w.resolved_by_secondary, w.missing_per_mr ?? "", w.past_target ?? ""]);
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

export default function InsightsPage() {
  const me = useMe();
  const [period, setPeriod] = useState<Period>("12w");
  const [repo, setRepo] = useState("all");
  const [clock, setClock] = useState<"working" | "wall">("working");
  const [targetOpen, setTargetOpen] = useState(false);
  const drill = useDrill();
  const q = useApiQuery(["insights", period, repo, clock], () =>
    unwrap(api.GET("/api/insights", { params: { query: { period, repo, clock } } })),
  );
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  const unit = clock === "working" ? "working hours" : "clock hours";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Insights" sub={d ? `${d.period_label} · MergeDuty launched ${Number(d.launch.slice(8))} Nov · click a bar to see its MRs` : " "}>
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
        <Button variant="outline" disabled={!d} onClick={() => d && exportCsv(d)}>Export CSV</Button>
      </PageHeader>

      {!d ? (
        <Loading rows={4} />
      ) : (
        <>
          <Panel className="relative">
          {/* Audit 8 Dec: no title row; the strip speaks for itself, help sits in its corner. */}
          <div className="absolute top-3 right-3">
            <HelpButton id="insights.figures" />
          </div>
          <div className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0 [&>*:last-child]:pr-12">
            {d.kpis.map((k) => (
              <div key={k.key} className="px-5 py-4">
                <div className="text-[13px] font-medium text-muted-ink">{k.label}</div>
                <div className={cn("num mt-1 text-[28px] leading-tight font-bold tracking-[-0.02em]", k.tone === "warn" ? "text-warn" : "text-ink")}>{k.value}</div>
                <div className={cn("num mt-0.5 text-[12px]", k.tone === "good" ? "font-semibold text-good" : "text-muted-ink")}>{k.note}</div>
              </div>
            ))}
          </div>
          </Panel>

          <ChartPanel help="insights.waits" question={d.answers.waits.question} answer={d.answers.waits.answer} useIt={d.answers.waits.use_it}>
            <WaitsCombo weeks={d.weeks} unit={unit} onBar={(w) => drill.open({ title: `MRs that arrived in the week of ${w.label}`, ids: w.mr_ids })} />
          </ChartPanel>

          <div className="grid gap-5 lg:grid-cols-2">
            <ChartPanel help="insights.stages" question={d.answers.stages.question} answer={d.answers.stages.answer} useIt={d.answers.stages.use_it}>
              <StageBars stages={d.stages} />
              <p className="mt-3 text-[11px] text-muted-ink">
                Median {unit} since launch. &quot;Author fixed&quot; is the approval that followed a request for information.
              </p>
            </ChartPanel>
            <ChartPanel help="insights.missing" question={d.answers.missing.question} answer={d.answers.missing.answer} useIt={d.answers.missing.use_it}>
              <FieldBars rates={d.field_rates} />
            </ChartPanel>
          </div>

          {d.target.target_minutes ? (
            <ChartPanel help="insights.target" question={d.answers.target.question} answer={d.answers.target.answer} useIt={d.answers.target.use_it}>
              {d.target.share !== null && d.target.share !== undefined ? <TargetGauge share={d.target.share} /> : <p className="text-[13px] text-muted-ink">No first reviews last week.</p>}
            </ChartPanel>
          ) : (
            <Panel className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <p className="mr-auto text-[13px] text-ink">
                <strong className="font-semibold">Are we meeting the target?</strong>{" "}
                <span className="text-muted-ink">No turnaround target yet, so there is nothing honest to measure against.</span>
              </p>
              {can(me, "settings.turnaround") ? (
                <Button variant="outline" size="sm" onClick={() => setTargetOpen(true)}>Set a turnaround target</Button>
              ) : null}
            </Panel>
          )}

          <ChartPanel help="insights.heatmap" question={d.answers.heatmap.question} answer={d.answers.heatmap.answer} useIt={d.answers.heatmap.use_it}>
            <ArrivalHeatmap heat={d.heatmap} />
          </ChartPanel>

          {can(me, "read.team_overview") ? (
            <p className="text-[13px] text-muted-ink">
              Which teams send changes that need more work, how risky the incoming stream is, and whether review load is fair are on{" "}
              <a href="/team">Team overview</a>.
            </p>
          ) : null}
        </>
      )}
      {drill.node}
      <TargetDialog open={targetOpen} onOpenChange={setTargetOpen} />
    </div>
  );
}
