"use client";

import { useState } from "react";
import { ResponsiveContainer, Sankey, Tooltip } from "recharts";

import { ChartPanel, useChartColors, useDrill } from "@/components/charts/chart-panel";
import { LoadBars, RiskWeeks, loadNote } from "@/components/charts/insight-charts";
import { ErrorState, Loading, MrLink, PageHeader, Panel, PanelHeader, RiskChip } from "@/components/md/bits";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { drawIn } from "@/lib/motion";
import { cn, shortOutcome, whyTag } from "@/lib/utils";

type Period = "launch" | "month" | "week";

function TeamSankey({ nodes, links }: { nodes: Schemas["SankeyNode"][]; links: Schemas["SankeyLink"][] }) {
  const c = useChartColors();
  const outcomeColor: Record<string, string> = {
    "Approved first time": c.action,
    "Information requested": c.spike,
    Escalated: c.navy,
  };
  if (!links.length) return <p className="text-[13px] text-muted-ink">No decided MRs in this period.</p>;
  return (
    <div ref={drawIn("team-flow")} className="h-[280px]">
      <ResponsiveContainer width="100%" height="100%">
        <Sankey
          data={{ nodes: nodes.map((n) => ({ name: n.name })), links }}
          nodePadding={18}
          nodeWidth={10}
          margin={{ top: 8, right: 160, bottom: 8, left: 8 }}
          link={{ stroke: c.after, strokeOpacity: 0.5 }}
          node={(props: { x: number; y: number; width: number; height: number; index: number; payload: { name: string } }) => {
            const { x, y, width, height, payload } = props;
            const isOutcome = payload.name in outcomeColor;
            return (
              <g>
                <rect x={x} y={y} width={width} height={height} fill={isOutcome ? outcomeColor[payload.name] : c.before} rx={2} />
                <text x={x + width + 6} y={y + height / 2} dy={4} fontSize={12} fill={c.ink}>
                  {payload.name}
                </text>
              </g>
            );
          }}
        >
          <Tooltip />
        </Sankey>
      </ResponsiveContainer>
    </div>
  );
}

export default function TeamPage() {
  const [period, setPeriod] = useState<Period>("launch");
  const [allWatch, setAllWatch] = useState(false);
  const drill = useDrill();
  const q = useApiQuery(["team", period], () => unwrap(api.GET("/api/team-overview", { params: { query: { period } } })));
  const settings = useApiQuery(["settings"], () => unwrap(api.GET("/api/settings")));
  const digest = useAction((on: boolean) => unwrap(api.PUT("/api/settings/digest", { body: { active: on } })));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Team overview" sub={undefined}>
        <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
          <SelectTrigger className="h-9 w-[150px] bg-panel" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="launch">Since launch</SelectItem>
            <SelectItem value="month">Last 4 weeks</SelectItem>
            <SelectItem value="week">Last week</SelectItem>
          </SelectContent>
        </Select>
        {settings.data ? (
          <label className="flex h-9 items-center gap-2 rounded-md border border-line bg-panel px-3 text-[13px] font-medium">
            <Switch checked={settings.data.rotation.monday_digest ?? true} onCheckedChange={(v) => digest.mutate(v)} aria-label="Monday digest" />
            Monday digest
          </label>
        ) : null}
      </PageHeader>
      {!d ? (
        <Loading rows={4} />
      ) : (
        // Text audit (Team overview): tabs, one section at a time; the page was 2,560 px tall.
        <Tabs defaultValue="destroys">
          <TabsList>
            <TabsTrigger value="destroys">Destroys</TabsTrigger>
            <TabsTrigger value="teams">Teams</TabsTrigger>
            <TabsTrigger value="load">Load</TabsTrigger>
          </TabsList>
          <TabsContent value="destroys" className="mt-4 flex flex-col gap-5">
          <Panel>
          <PanelHeader help="team.tiles" title="Destroys" />
          <div className="grid divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {d.tiles.map((k) => (
              <div key={k.key} title={k.note} className={cn("px-5 py-4", k.tone === "bad" && k.key !== "undeclared" && "bg-bad-soft")}>
                <div className="text-[13px] font-medium text-muted-ink">{k.label}</div>
                <div className={cn("num mt-1 text-[28px] leading-tight font-bold", k.tone === "bad" ? "text-bad" : "text-ink")}>{k.value}</div>
              </div>
            ))}
          </div>
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader help="team.watch" title="Destroy watch" meta={`${d.watch.length}`} />
            {d.watch.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-[13px]">
                  <thead>
                    <tr className="text-left text-[12px] text-muted-ink">
                      <th className="px-5 py-2 font-semibold">MR · team</th>
                      <th className="px-2 py-2 font-semibold">Resource</th>
                      <th className="px-2 py-2 font-semibold">Risk</th>
                      <th className="px-2 py-2 font-semibold">Why</th>
                      <th className="px-2 py-2 font-semibold">Declared</th>
                      <th className="px-2 py-2 pr-5 font-semibold">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(allWatch ? d.watch : d.watch.slice(0, 5)).map((w, i) => (
                      <tr key={`${w.mr_id}-${w.address}-${i}`} className={cn("border-t border-line-soft align-top", w.open && "bg-subtle/50")}>
                        <td className="px-5 py-3">
                          <MrLink id={w.mr_id} className="font-semibold">{w.ref}</MrLink>
                          <div className="text-[12px] text-muted-ink">{w.team}</div>
                        </td>
                        <td className="max-w-[300px] px-2 py-3 font-mono text-[12px]">
                          <span className="block truncate" title={w.address}>{w.address}</span>
                          <div className="font-sans text-[12px] text-muted-ink">{w.action}{w.env === "prod" ? " · prod" : ""}</div>
                        </td>
                        <td className="px-2 py-3"><RiskChip level={w.risk} /></td>
                        <td className="px-2 py-3">
                          <span title={w.why} className="rounded bg-subtle px-1.5 py-0.5 text-[12px] font-semibold text-muted-ink">{whyTag(w.why)}</span>
                        </td>
                        <td className={cn("px-2 py-3 font-semibold", w.declared ? "text-good" : "text-bad")}>{w.declared ? "Yes" : "No"}</td>
                        <td className="px-2 py-3 pr-5 leading-snug" title={w.outcome}>{shortOutcome(w.outcome)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {d.watch.length > 5 ? (
                  <div className="border-t border-line-soft px-5 py-2.5">
                    <button type="button" className="text-[13px] font-semibold text-action" onClick={() => setAllWatch((v) => !v)}>
                      {allWatch ? "Show 5" : `Show all ${d.watch.length}`}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/no-destroys.svg" alt="" width={140} height={100} />
                <p className="text-[14px] font-semibold">Quiet week: nothing was destroyed or replaced.</p>
                <p className="text-[13px] text-muted-ink">Destroys and replacements show here the moment a plan has one.</p>
              </div>
            )}
          </Panel>

          <ChartPanel help="team.risk" question={d.answers.risk.question} answer={d.answers.risk.answer} useIt={d.answers.risk.use_it}>
            <RiskWeeks weeks={d.risk_weeks} />
          </ChartPanel>
          </TabsContent>

          <TabsContent value="teams" className="mt-4 flex flex-col gap-5">
          <ChartPanel help="team.outcomes" question={d.answers.teams.question} answer={d.answers.teams.answer} useIt={d.answers.teams.use_it}>
            <TeamSankey nodes={d.sankey_nodes} links={d.sankey_links} />
          </ChartPanel>

          <Panel className="overflow-hidden">
            <PanelHeader help="team.teams" title="Changes from other teams" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted-ink">
                    <th className="px-5 py-2 font-semibold">Team</th>
                    <th className="px-2 py-2 font-semibold">MRs</th>
                    <th className="px-2 py-2 font-semibold">With destroys</th>
                    <th className="px-2 py-2 font-semibold">Undeclared</th>
                    <th className="px-2 py-2 font-semibold">Missing fields per MR</th>
                    <th className="px-2 py-2 pr-5 font-semibold">Median wait (working h)</th>
                  </tr>
                </thead>
                <tbody>
                  {d.teams.map((t) => (
                    <tr key={t.team} className="num cursor-pointer border-t border-line-soft hover:bg-subtle" onClick={() => drill.open({ title: `MRs from ${t.team}`, ids: t.mr_ids })}>
                      <td className="px-5 py-2.5 font-semibold">{t.team}</td>
                      <td className="px-2 py-2.5">{t.mrs}</td>
                      <td className="px-2 py-2.5">{t.with_destroys}</td>
                      <td className={cn("px-2 py-2.5", t.undeclared >= 3 && "font-semibold text-bad")}>{t.undeclared}</td>
                      <td className="px-2 py-2.5">{t.missing_per_mr.toFixed(2)}</td>
                      <td className="px-2 py-2.5 pr-5">{t.median_wait_hours ?? "n/a"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          </TabsContent>

          <TabsContent value="load" className="mt-4">
          <ChartPanel help="team.load" question={d.answers.load.question} answer={d.answers.load.answer} useIt={d.answers.load.use_it} note={loadNote(d.load)}>
            <LoadBars load={d.load} />
          </ChartPanel>
          </TabsContent>
        </Tabs>
      )}
      {drill.node}
    </div>
  );
}
