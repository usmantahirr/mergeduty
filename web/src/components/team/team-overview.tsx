"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { gaps, linkStyle, rate, type ReportProps, type Review } from "@/components/charts/evidence";
import { ErrorState, Loading, Panel, RiskChip } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import { Switch } from "@/components/ui/switch";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

const tableClass = "comparison-table num w-full text-right text-[13px] [&_th]:px-2 [&_th]:py-3 [&_th]:font-medium [&_th]:text-muted-ink [&_td]:px-2 [&_td]:py-3 [&_tr]:border-b [&_tr]:border-line-soft";
const columns = ["Team", "Arrivals", "Approved", "Asked", "Escalated", "Undecided", "Waiting", "Top gap in asked MRs"];

function RequestingTeams({ data, rows, drill }: ReportProps) {
  const [sort, setSort] = useState({ col: 6, asc: false });
  const teams = [...new Set(rows.map(r => r.team))].map(team => {
    const all = rows.filter(r => r.team === team);
    const asked = all.filter(r => r.first === "request_info");
    const gap = gaps(asked)[0];
    const groups = [all, all.filter(r => r.first === "approve"), asked, all.filter(r => r.first === "escalate"),
      all.filter(r => !r.first), all.filter(r => r.waiting)];
    return { team, groups, gap, asked, values: [0,...groups.map((g,i) => i > 0 && i < 5 ? g.length / all.length : g.length),
      gap ? gap[1].length / asked.length : 0] };
  }).sort((a,b) => {
    const delta = sort.col ? a.values[sort.col] - b.values[sort.col] : a.team.localeCompare(b.team);
    return (sort.asc ? delta : -delta) || b.groups[0].length - a.groups[0].length || a.team.localeCompare(b.team);
  });
  return <Panel className="min-w-0 p-5">
    <div className="flex items-center gap-2"><h2 className="t-card">Requesting teams</h2><HelpButton id="team.teams" /></div>
    <p className="t-meta mt-1">First decisions as a share of each team’s arrivals. Waiting counts MRs without a first review, including escalations.</p>
    {!teams.length ? <p className="mt-4 text-sm">No arrivals for this selection.</p> :
      <div className="mt-3 scroll-pl-32 overflow-x-auto">
        <table aria-label="First decisions by requesting team" className={cn(tableClass, "min-w-[790px]")}>
          <thead><tr>{columns.map((col,i) => <th key={col} scope="col" className="first:text-left last:text-left"
            aria-sort={sort.col === i ? sort.asc ? "ascending" : "descending" : "none"}>
            <button className="min-h-8 hover:text-action" onClick={() => setSort({ col:i, asc: sort.col === i ? !sort.asc : !i })}>
              {col}{sort.col === i && (sort.asc ? " ↑" : " ↓")}
            </button>
          </th>)}</tr></thead>
          <tbody data-words-skip>{teams.map(({team,groups,gap,asked}) => <tr key={team}>
            <th scope="row" className="text-left"><strong className="text-ink">{team}</strong></th>
            {groups.map((group,i) => <td key={columns[i+1]}>
              <button className={cn(linkStyle, "min-h-8 whitespace-nowrap")} disabled={!group.length}
                aria-label={team + " · " + columns[i+1] + " · " + group.length + " of " + groups[0].length}
                onClick={() => drill.open({ title: team + " · " + columns[i+1], reviews: group, clock: data.clock })}>
                {group.length}{i > 0 && i < 5 && <span className="ml-1 text-xs text-muted-ink">{rate(group.length,groups[0].length)}</span>}
              </button>
            </td>)}
            <td className="text-left">{gap ? <button className={cn(linkStyle, "text-left")}
              onClick={() => drill.open({ title: team + " · Missing " + gap[0], reviews: gap[1], clock: data.clock })}>
              {gap[0]} · {gap[1].length}/{asked.length}
            </button> : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </Panel>;
}

function Capacity({ data, drill }: ReportProps) {
  const settings = useApiQuery(["settings"], () => unwrap(api.GET("/api/settings")));
  const digest = useAction((active: boolean) => unwrap(api.PUT("/api/settings/digest", { body: { active } })));
  const people = [...(data.load?.rows ?? [])].sort((a,b) => a.person.name.localeCompare(b.person.name));
  const n = people.reduce((sum,r) => sum + r.first_reviews,0);
  const max = Math.max(...people.map(r => r.first_reviews),0);
  const period = data.period === "1w" ? "week" : data.period === "4w" ? "month" : "quarter";
  return <Panel className="min-w-0 p-5" id="load">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="t-card">Reviewer capacity</h2><HelpButton id="team.load" />
      {settings.data && <label className="ml-auto flex items-center gap-2 text-[13px]">
        <Switch checked={settings.data.rotation.monday_digest ?? true} disabled={digest.isPending}
          onCheckedChange={v => digest.mutate(v)} aria-label="Monday digest" /> Monday digest
      </label>}
    </div>
    <p className="mt-2 text-sm">{n ? <>Busiest reviewer’s share · <strong>{rate(max,n)}</strong> ({max} of {n} first reviews by the rotation pool)</> : "No first reviews by the rotation pool."}</p>
    <p className="t-meta mt-1">By review date. Per day counts first reviews during primary shifts only. Open now includes assignments from any date.</p>
    <div className="mt-3 scroll-pl-32 overflow-x-auto">
      <table className={cn(tableClass, "min-w-[740px]")} aria-label="Review activity and scheduled capacity">
        <thead><tr>{["Reviewer", "First reviews", "Duty days", "Per day", "Backup days", "As backup", "Days out", "Weeks above range", "Open now"].map(c =>
          <th key={c} scope="col" className="first:text-left">{c}</th>)}</tr></thead>
        <tbody data-words-skip>{people.map(r => <tr key={r.person.id}>
          <th className="text-left" scope="row"><strong className="text-ink">{r.person.name}</strong></th>
          <td><button className={cn(linkStyle, "flex min-h-8 w-full items-center justify-end gap-3")} disabled={!r.first_reviews}
            aria-label={r.person.name + " · " + r.first_reviews + " first reviews"}
            onClick={() => drill.open({ title: r.person.name + " · First reviews", reviews:r.reviews, clock:data.clock })}>
            <span className="h-1.5 w-16 rounded-full bg-inset"><span className="block h-full rounded-full bg-action" style={{width:rate(r.first_reviews,max || 1)}} /></span>
            <span className="w-5">{r.first_reviews}</span>
          </button></td>
          <td>{r.days_master}</td><td>{r.days_master ? (r.on_duty_reviews / r.days_master).toFixed(1) : "—"}</td>
          <td>{r.days_backup}</td><td>{r.backup_reviews}</td><td>{r.out_days}</td>
          <td className={r.needs_attention ? "font-semibold text-warn" : ""}>{r.weeks_above} / {parseInt(data.period,10)}</td>
          <td><button className={linkStyle} disabled={!r.open_now} aria-label={r.person.name + " · Open now · " + r.open_now}
            onClick={() => drill.open({ title:r.person.name + " · Open assignments", reviews:r.assignments, clock:data.clock })}>
            {r.open_now}
          </button></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="mt-4 flex flex-wrap justify-between gap-3 text-[13px]">
      <span className="text-muted-ink">Weekly range · pool average ±25% or two reviews, whichever is wider. Rounded to whole reviews.</span>
      <Link className={linkStyle} href={"/rotation?date=" + data.current.start + "&period=" + period}>Inspect rotation →</Link>
    </div>
  </Panel>;
}

type Resource = Schemas["WatchRow"];

function WatchList({ resources, live }: { resources: Resource[]; live: boolean }) {
  const params = useSearchParams();
  const grouped = new Map<string,Resource[]>();
  for (const r of resources) {
    if (!grouped.has(r.mr_id)) grouped.set(r.mr_id,[]);
    grouped.get(r.mr_id)!.push(r);
  }
  const title = live ? "Open destroy watch · all dates" : "Destroy watch · selected arrivals";
  const count = grouped.size + " MRs · " + resources.length + " resources";
  const content = <ul className="mt-2 divide-y divide-line-soft">
    {[...grouped].map(([id,items]) => {
      const first = items[0];
      const next = new URLSearchParams(params.toString());
      next.set("mr",id);
      return <li key={id} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-4 text-[13px]">
        <RiskChip level={first.risk} />
        <div className="min-w-0 flex-1 basis-64 wrap-anywhere">
          <Link className={linkStyle} href={"?" + next} scroll={false}>{first.repo} {first.ref} · {first.title}</Link>
          <p className="mt-1 text-muted-ink">{first.team} · {first.outcome}{first.open && !first.outcome.includes(first.responsible) && " · Responsible " + first.responsible}</p>
          <details open={live}>
            <summary className="mt-1 cursor-pointer text-muted-ink">
              {items.length} {items.length === 1 ? "resource" : "resources"} · {first.exact ? first.source : "Estimated from diff"}{items.some(r => !r.declared) && " · Undeclared"}
            </summary>
            {items.map((r,i) => <p className="mt-1 text-xs leading-5" key={i}>
              <strong>{r.env} · {r.action} · {r.risk}</strong> · <code>{r.address}</code>
              <span className="block text-muted-ink">{r.why}</span>
            </p>)}
          </details>
        </div>
      </li>;
    })}
  </ul>;
  return <Panel className="px-5 py-4">
    {live ? <>
      <div className="flex flex-wrap items-center gap-2"><h2 className="t-card">{title}</h2><HelpButton id="team.watch" />
        <span className="t-meta ml-auto">{count}</span></div>
      {grouped.size ? content : <p className="t-meta mt-2">No open MRs with a detected destroy or replacement.</p>}
    </> : <details><summary className="cursor-pointer font-semibold text-action">{title} · {count}</summary>{content}</details>}
  </Panel>;
}

function Outcomes({ data, rows, drill }: ReportProps) {
  const risk = rows.filter(r => r.undeclared);
  const overall = rows.filter(r => r.risk);
  const high = overall.filter(r => r.risk === "Critical" || r.risk === "High");
  const groups: [string,Review[]][] = [
    ["Question or escalation first", risk.filter(r => r.first === "request_info" || r.first === "escalate")],
    ["Approved first", risk.filter(r => r.first === "approve")],
    ["No decision", risk.filter(r => !r.first)],
  ];
  const show = (title: string, reviews: Review[]) => drill.open({ title, reviews, clock:data.clock });
  return <Panel className="p-5">
    <div className="flex items-center gap-2"><h2 className="t-card">Undeclared changes · selected arrivals</h2><HelpButton id="insights.quality" /></div>
    <p className="mt-1 text-[13px] text-muted-ink">
      <button className={linkStyle} disabled={!risk.length} onClick={() => show("Undeclared changes", risk)}>{risk.length} of {rows.length} MRs</button> had undeclared destroys or replacements.
    </p>
    {!!risk.length && <div className="my-4 grid gap-2 sm:grid-cols-3">
      {groups.map(([label,group]) => <button key={label} disabled={!group.length} className="rounded-lg border border-line-soft p-3 text-left enabled:hover:bg-subtle"
        onClick={() => show(label,group)}>
        <span className="block text-[13px]">{label}</span>
        <strong className="num text-2xl text-action">{group.length}</strong>
        <span className="t-meta ml-2">{group.filter(r => r.state === "merged").length} merged</span>
      </button>)}
    </div>}
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-4 text-[13px]">
      <button className={linkStyle} disabled={!overall.length} onClick={() => show("All destroys and replacements", overall)}>All detected · {overall.length} MRs</button>
      {["Critical","High","Medium","Low"].map(level => {
        const group = overall.filter(r => r.risk === level);
        return <button className={linkStyle} key={level} disabled={!group.length} onClick={() => show(level + " risk",group)}>{level} · {group.length}</button>;
      })}
    </div>
    {!!rows.length && <p className="t-meta mt-2">Highest severity per MR · {high.length} high or critical ({rate(high.length,rows.length)} of all arrivals)</p>}
  </Panel>;
}

function ManagerRisk(props: ReportProps) {
  const { period, repo, clock } = props.data;
  const q = useApiQuery(["team", period, repo, clock], () =>
    unwrap(api.GET("/api/team-overview", { params: { query: { period, repo, clock } } })));
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading rows={4} />;
  return <>
    <WatchList resources={q.data.live_watch} live />
    <Outcomes {...props} />
    <WatchList resources={q.data.watch} live={false} />
  </>;
}

export function TeamOverview({ tab, manager, ...props }: ReportProps & { tab: "team" | "risk"; manager: boolean }) {
  if (tab === "team" && manager) return <><RequestingTeams {...props} /><Capacity {...props} /></>;
  return manager ? <ManagerRisk {...props} /> : <Outcomes {...props} />;
}
