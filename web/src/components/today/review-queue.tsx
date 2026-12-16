"use client";

import { AlertTriangle, ArrowRight, ArrowUpRight, ChevronDown, Clock3, Flag, ListFilter, Search, UserRoundPen } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { can, useMe } from "@/components/shell/providers";
import { type Schemas } from "@/lib/api";

type Item = Schemas["QueueItem"];
type Today = Schemas["TodayView"];

function owner(i: Item) {
  return i.repo_mode === "watching" ? "GitLab · " + (i.reviewers.map(p => p.name).join(" and ") || "no reviewers")
    : i.assignee?.name ?? "Awaiting assignment";
}

export function ReviewQueue({ t }: { t: Today }) {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [search, setSearch] = useState(params.has("q"));
  const [filters, setFilters] = useState(["filter", "prod", "managed", "large"].some(k => params.has(k)));
  const [filter, setFilter] = useState(params.get("filter") ?? "");
  const [prod, setProd] = useState(params.has("prod"));
  const [managed, setManaged] = useState(params.has("managed"));
  const [large, setLarge] = useState(params.has("large"));
  const clearFilters = () => {
    setFilter("");
    setProd(false);
    setManaged(false);
    setLarge(false);
  };
  const [limit, setLimit] = useState(Math.max(5, Math.min(500, Number(params.get("show")) || 5)));
  const [cursor, setCursor] = useState("");

  const admin = me?.role === "admin";
  const tabs = [
    { key: "mine", label: "I own", count: t.owned.length },
    { key: "support", label: "Also reviewing", count: t.supporting.length },
    { key: "team", label: "Team", count: t.counts.all },
  ];
  const hasUpdates = t.author_tasks.length + t.author_waiting.length > 0;
  const fallback = t.owned.length ? "mine" : t.supporting.length ? "support" : hasUpdates ? "mine" : "team";
  const tab = admin ? "team" : tabs.find(x => x.key === params.get("tab"))?.key ?? fallback;
  const updatesOnly = !admin && hasUpdates && !t.owned.length && !t.supporting.length && tab === "mine";
  const byId = new Map(t.ranked.map(i => [i.id, i]));
  const select = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? []);
  const rows = tab === "team" ? t.ranked : select(tab === "mine" ? t.owned : t.supporting);
  const matching = rows.filter(i => (!filter || i.group === filter || i.status.kind === filter)
    && (!prod || i.env === "prod") && (!managed || i.repo_mode === "taken_over")
    && (!large || i.size === "L" || i.size === "XL")
    && [i.title, i.repo, i.ref, i.author.full_name, i.resource, owner(i)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const visible = matching.slice(0, limit);
  const feature = !admin && visible[0]?.featured ? visible[0] : null;
  const list = feature ? visible.slice(1) : visible;
  const url = (i: Item, action = "") => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", tab);
    for (const [key, val] of Object.entries({ q: query, filter, prod, managed, large, show: limit > 5 && limit })) {
      if (val) next.set(key, String(val));
      else next.delete(key);
    }
    next.set("mr", i.id);
    if (action) next.set("action", action);
    else next.delete("action");
    return "?" + next;
  };

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || params.get("mr") || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]")) return;
      const pos = visible.findIndex(i => i.id === cursor);
      const item = visible[pos];
      if (e.key === "j" || e.key === "k") {
        const next = visible[Math.max(0, Math.min(visible.length - 1, pos + (e.key === "j" ? 1 : -1)))];
        if (next) {
          setCursor(next.id);
          document.getElementById("focus-" + next.id)?.focus();
        }
      } else if (item && document.activeElement?.id === "focus-" + item.id && item.repo_mode !== "watching" && item.author.id !== me?.person?.id) {
        if (e.key === "t" && can(me, "mr.take") && item.assignee?.id !== me?.person?.id && !e.repeat) router.push(url(item, "take"), { scroll: false });
        if (e.key === "p" && can(me, "mr.reassign") && (item.assignee?.id === me?.person?.id || me?.role === "manager")) router.push(url(item, "pass"), { scroll: false });
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return (
    <section>
      {can(me, "read.team_overview") && <Link className="dawn-notice" href="/">← Back to team decisions</Link>}
      {!admin && hasUpdates && <section aria-label="Your merge requests" className="mt-5">
        {!!t.author_tasks.length && <>
          <h2 className="text-base font-semibold">Your updates · {t.author_tasks.length}</h2>
          {select(t.author_tasks).map(i => <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3 text-sm [overflow-wrap:anywhere]">
            <div className="min-w-0 flex-1 basis-64">
              <Link className="font-medium" href={url(i)} scroll={false}>{i.ref} · {i.title}</Link>
              <p className="mt-1 text-muted-ink">{i.author_prompt}</p>
            </div>
            <a className="dawn-link" href={i.web_url} target="_blank" rel="noreferrer">Update in GitLab <ArrowUpRight size={16} /></a>
          </div>)}
        </>}
        {select(t.author_waiting).map(i => <Link key={i.id} className="dawn-notice" href={url(i)} scroll={false}>
          {i.ref} · Updated · {i.assignee ? "Waiting for " + i.assignee.name + " to review again" : "Awaiting another review"} <ArrowRight size={16} />
        </Link>)}
      </section>}
      {updatesOnly ? <Link className="dawn-link mt-5" href="?tab=team">Team queue · {t.counts.all} <ArrowRight size={16} /></Link> : <>
      <div className="dawn-heading dawn-queue-heading" id="queue">
        <h2>{admin ? "Team queue" : "Review queue"}</h2>
        {!admin && <nav aria-label="Queue scope">{tabs.map(x => (
          <Link href={"?tab=" + x.key} scroll={false} key={x.key} aria-current={tab === x.key ? "page" : undefined}
            onClick={() => {setLimit(5); setCursor(""); clearFilters(); setQuery("");}}>
            {x.label}<span>{x.count}</span>
          </Link>
        ))}</nav>}
        <div className="ml-auto flex items-center gap-3">
          <button aria-label="Search queue" aria-expanded={search} onClick={() => {setSearch(!search); setQuery("");}}><Search size={18} /></button>
          <button aria-expanded={filters} onClick={() => {setFilters(!filters); clearFilters();}}>Filters <ListFilter size={17} /></button>
        </div>
      </div>
      {(filters || search) && <div className="dawn-filters">
        {search && <input autoFocus aria-label="Find requests" placeholder="Title, number, resource or person" value={query} onChange={e => setQuery(e.target.value)} />}
        {filters && <select aria-label="Filter requests" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All requests</option><option value="attention">Needs attention</option><option value="review">To review</option>
          <option value="info_requested">Waiting on author</option><option value="merge">Ready to merge</option>
        </select>}
        {filters && <>
          <label><input type="checkbox" checked={prod} onChange={e => setProd(e.target.checked)} /> Production</label>
          <label><input type="checkbox" checked={managed} onChange={e => setManaged(e.target.checked)} /> Managed only</label>
          <label><input type="checkbox" checked={large} onChange={e => setLarge(e.target.checked)} /> Large changes</label>
        </>}
      </div>}
      {tab === "team" && !admin && !t.owned.length && !t.supporting.length && !hasUpdates && !!rows.length && (
        <p className="py-3 text-sm text-muted-ink">No reviews need you right now. Showing the team’s open requests.</p>
      )}
      {tab === "support" && !!t.urgent_support.length && <p className="py-3 text-sm text-muted-ink">
        {t.urgent_support.length} urgent · {t.supporting.length - t.urgent_support.length} other reviews
      </p>}
      {tab === "mine" && select(t.urgent_support).slice(0, 1).map(i => (
        <Link key={i.id} href={url(i)} scroll={false} className="dawn-notice"><AlertTriangle size={16} className="text-bad" />{i.owner_followup === me?.person?.id ? "Your follow-up" : "Backup"} · {i.ref} · {i.reason} · {owner(i)} <ArrowRight size={16} /></Link>
      ))}
      {tab === "mine" && t.urgent_support.length > 1 &&
        <Link className="dawn-link" href="?tab=support">View all {t.urgent_support.length} urgent backup requests →</Link>}
      {feature && <Link href={url(feature)} scroll={false} id={"focus-" + feature.id} className="dawn-feature">
        <span className="dawn-symbol"><AlertTriangle size={22} /></span>
        <div className="min-w-0">
          <div className="dawn-reference">
            <strong>{feature.env === "prod" ? "Production" : feature.env} / {feature.ref}</strong>
            {" · "}{feature.repo} · {feature.title}
            {tab !== "mine" && " · " + (feature.assignee ? feature.assignee.name + " owns this" : owner(feature))}
          </div>
          <h3>{feature.risk_summary}</h3>
          <p><code>{feature.resource}</code> · Latest plan{feature.coached && " · Checklist reminder sent to " + feature.author.name} · {feature.elapsed} {feature.clock}</p>
        </div>
        <span className="dawn-action">{admin ? "View plan" : "Review plan"} <ArrowRight size={16} /></span>
      </Link>}
      {!!list.length && <div className="dawn-row dawn-labels" aria-hidden><span>Merge request</span><span>What needs attention</span><span>Elapsed</span><span>Next step</span></div>}
      {list.map(i => {
        const Icon = i.escalated ? Flag : i.status.kind === "reviewer_committed" ? UserRoundPen : i.status.tone === "blue" ? Clock3 : AlertTriangle;
        return (
          <div className="dawn-row" key={i.id}>
            <Link id={"focus-" + i.id} href={url(i)} scroll={false}>{i.title}
              <small>{i.ref} · {i.repo} · {i.env || "—"} · {i.author.name}{tab !== "mine" && " · " + owner(i)}</small>
            </Link>
            <span data-tone={i.status.tone}><Icon size={16} /><span>{i.reason}
              {i.followup && <small>{i.followup.id === me?.person?.id ? "You follow up" : "Follow-up by " + i.followup.name}</small>}
              {i.updated_after_request && <small>Updated since the request · {i.assignee?.id === me?.person?.id ? "Review again" : "Awaiting review"}</small>}
              {tab === "support" && !i.followup && <small>{t.urgent_support.includes(i.id) ? "Needs your attention" : "Second review"}</small>}
              {i.status.kind === "info_requested" && i.max_risk && <small className="text-bad">{i.max_risk} risk · {i.resource}</small>}
            </span></span>
            <span>{i.elapsed}<small>{i.clock}{i.past_target ? " · past target" : ""}</small></span>
            {i.review_in_gitlab ? <a href={i.web_url} target="_blank" rel="noreferrer">{i.next_step} <ArrowUpRight size={16} /></a>
              : <Link href={url(i)} scroll={false}>{i.next_step} <ArrowRight size={16} /></Link>}
          </div>
        );
      })}
      {!visible.length && <div role="status" className="dawn-empty">{filter || query || prod || managed || large ? <>
        No requests match these filters. <button className="dawn-link" onClick={() => {clearFilters(); setQuery("");}}>Clear filters</button>
      </> : tab === "mine" ? "No reviews assigned to you." : "Nothing in this queue."}</div>}
      <div className="dawn-more">
        {matching.length > limit && <button onClick={() => setLimit(limit + 15)}>Show {Math.min(15, matching.length - limit)} more <ChevronDown size={16} /></button>}
        {limit > 5 && <button onClick={() => setLimit(5)}>Show fewer</button>}
        {t.counts.all > t.ranked.length && !admin && <Link href="/mrs">Browse all {t.counts.all} requests</Link>}
        {!!visible.length && <small className="ml-auto">Times in working hours</small>}
      </div>
      </>}
      {tab === "team" && !!t.activity.length && <details className="mt-4 border-t border-line pt-4 text-sm">
        <summary className="cursor-pointer font-medium">Recent activity</summary>
        <ol className="mt-3 space-y-2 text-muted-ink">{t.activity.slice(0, 10).map(a => (
          <li key={a.id}><time className="mr-3">{a.time_label}</time>
            {a.mr_id ? <Link href={"?tab=team&mr=" + a.mr_id} scroll={false}>{a.text}</Link> : a.text}
          </li>
        ))}</ol>
      </details>}
    </section>
  );
}
