"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";

import { ChartPanel, useDrill } from "@/components/charts/chart-panel";
import { LoadBars, loadNote } from "@/components/charts/insight-charts";

import { ErrorState, Loading, MrLink, Panel, PanelHeader, RiskChip } from "@/components/md/bits";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn, shortOutcome, whyTag } from "@/lib/utils";

// Performance pass: recharts loads only when a chart renders; the placeholder keeps the height so nothing jumps.
function RiskSlot() {
  return <div style={{ height: 260 }} className="rounded-md bg-inset" />;
}
function SankeySlot() {
  return <div style={{ height: 300 }} className="rounded-md bg-inset" />;
}
const RiskWeeks = dynamic(() => import("@/components/charts/recharts-charts").then((m) => m.RiskWeeks), { ssr: false, loading: RiskSlot });
const TeamSankey = dynamic(() => import("@/components/charts/recharts-charts").then((m) => m.TeamSankey), { ssr: false, loading: SankeySlot });

type Period = "launch" | "month" | "week";

/** Insights › Team (was Team overview, folded into Insights on 14 Dec): destroy watch, teams and load. */
export function TeamOverview() {
  const [period, setPeriod] = useState<Period>("launch");
  const drill = useDrill();
  const q = useApiQuery(["team", period], () => unwrap(api.GET("/api/team-overview", { params: { query: { period } } })), { keepPrevious: true });
  const settings = useApiQuery(["settings"], () => unwrap(api.GET("/api/settings")));
  const digest = useAction((on: boolean) => unwrap(api.PUT("/api/settings/digest", { body: { active: on } })));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  // Follow-up 14 Dec: the section switcher sits on the period row as a segmented control, so Insights has one row
  // of tabs (Review speed / Team), not two. Sections stay one at a time: the page was 2,560 px tall stacked.
  return (
    <div className="flex flex-col gap-6">
      <Tabs defaultValue="destroys">
      <div className="flex flex-wrap items-center gap-3">
        <TabsList aria-label="Section">
          <TabsTrigger value="destroys">Destroys</TabsTrigger>
          <TabsTrigger value="teams">Teams</TabsTrigger>
          <TabsTrigger value="load">Load</TabsTrigger>
        </TabsList>
        <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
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
        </div>
      </div>
      {!d ? (
        <Loading rows={4} />
      ) : (
        <>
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
                    {d.watch.slice(0, 5).map((w, i) => (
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
                  // Queue round: the full list lives in All MRs, filtered to MRs with a destroy or replace.
                  <div className="border-t border-line-soft px-5 py-2.5">
                    <Link href="/mrs?destroys=true&sort=-opened" className="text-[13px] font-semibold">
                      See all {d.watch.length} in All MRs →
                    </Link>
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
        </>
      )}
      </Tabs>
      {drill.node}
    </div>
  );
}
