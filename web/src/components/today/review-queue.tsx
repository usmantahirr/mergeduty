"use client";

import { AlertTriangle, ArrowRight, ArrowUpRight, ChevronDown, Clock3, Flag, ListFilter, Search, UserRoundPen } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { can, useMe } from "@/components/shell/providers";
import { api, type Schemas, unwrap, useAction } from "@/lib/api";

type Item = Schemas["QueueItem"];
type Today = Schemas["TodayView"];

function owner(i: Item) {
  if (i.followup && i.repo_mode === "watching") return "GitLab · " + i.followup.name + " following up";
  return i.repo_mode === "watching" ? "GitLab · " + (i.reviewers.map(p => p.name).join(" and ") || "no reviewers")
    : i.assignee?.name ?? "Awaiting assignment";
}

export function ReviewQueue({ t }: { t: Today }) {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(false);
  const [filters, setFilters] = useState(false);
  const [filter, setFilter] = useState("");
  const [prod, setProd] = useState(false);
  const [managed, setManaged] = useState(false);
  const [large, setLarge] = useState(false);
  const clearFilters = () => {
    setFilter("");
    setProd(false);
    setManaged(false);
    setLarge(false);
  };
  const [limit, setLimit] = useState(5);
  const [cursor, setCursor] = useState("");
  const take = useAction((id: string) => unwrap(api.POST("/api/mrs/{mr_id}/take", { params: { path: { mr_id: id } }, body: { preview: false } })));
  const admin = me?.role === "admin";
  const tabs = [
    { key: "mine", label: "I own", count: t.owned.length },
    { key: "support", label: "Also reviewing", count: t.supporting.length },
    { key: "team", label: "Team", count: t.counts.all },
  ];
  // Dawn fix (14 Dec): with no ?tab, open the first scope that has something in it (I own counts your own MR
  // follow-ups too), so a backup with nothing assigned lands on Also reviewing. Same rule for every role.
  const fallback = [t.owned.length + t.author_tasks.length, t.supporting.length, t.counts.all].findIndex(n => n > 0);
  const tab = admin ? "team" : tabs.find(x => x.key === params.get("tab"))?.key ?? tabs[Math.max(0, fallback)].key;
  const byId = new Map(t.ranked.map(i => [i.id, i]));
  const select = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? []);
  const rows = tab === "team" ? t.ranked : select(tab === "mine" ? t.owned : t.supporting);
  const matching = rows.filter(i => (!filter || i.group === filter || i.status.kind === filter)
    && (!prod || i.env === "prod") && (!managed || i.repo_mode === "taken_over")
    && (!large || i.size === "L" || i.size === "XL")
    && [i.title, i.repo, i.ref, i.author.full_name, i.resource, owner(i)].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const visible = matching.slice(0, limit);
  const feature = visible[0]?.risk_summary && visible[0].status.kind === "undeclared_destroy" ? visible[0] : null;
  const list = feature ? visible.slice(1) : visible;
  const url = (i: Item, action = "") => "?tab=" + tab + "&mr=" + encodeURIComponent(i.id) + (action ? "&action=" + action : "");

  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (params.get("mr") || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]")) return;
      const pos = visible.findIndex(i => i.id === cursor);
      const item = visible[pos];
      if (e.key === "j" || e.key === "k") {
        const next = visible[Math.max(0, Math.min(visible.length - 1, pos + (e.key === "j" ? 1 : -1)))];
        if (next) {
          setCursor(next.id);
          document.getElementById("focus-" + next.id)?.focus();
        }
      } else if (item && document.activeElement?.id === "focus-" + item.id && item.repo_mode !== "watching" && item.author.id !== me?.person?.id) {
        if (e.key === "t" && can(me, "mr.take") && !e.repeat) take.mutate(item.id);
        if (e.key === "p" && can(me, "mr.reassign") && (item.assignee?.id === me?.person?.id || me?.role === "manager")) router.push(url(item, "pass"), { scroll: false });
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return (
    <section>
      {can(me, "read.team_overview") && <Link className="dawn-notice" href="/">← Back to team decisions</Link>}
      {!admin && tab === "mine" && select(t.author_tasks).map(i => (
        <a key={i.id} className="dawn-notice" href={i.web_url} target="_blank" rel="noreferrer">
          <UserRoundPen size={17} />{i.ref} · {i.author_prompt} · Update your MR <ArrowUpRight size={16} />
        </a>
      ))}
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
      {tab === "mine" && select(t.urgent_support).slice(0, 1).map(i => (
        <Link key={i.id} href={url(i)} scroll={false} className="dawn-notice"><AlertTriangle size={16} className="text-bad" />Backup · {i.ref} · {i.reason} · {owner(i)} <ArrowRight size={16} /></Link>
      ))}
      {tab === "mine" && t.urgent_support.length > 1 &&
        <Link className="dawn-link" href="?tab=support">View all {t.urgent_support.length} urgent backup requests →</Link>}
      {feature && <Link href={url(feature)} scroll={false} id={"focus-" + feature.id} className="dawn-feature">
        <span className="dawn-symbol"><AlertTriangle size={22} /></span>
        <div className="min-w-0">
          <strong>{feature.env === "prod" ? "Production" : feature.env} / {feature.ref} · {feature.repo} · {feature.title}{tab === "team" && " · " + owner(feature)}</strong>
          <h3>{feature.risk_summary}</h3>
          <p><code>{feature.resource}</code> · Latest plan{feature.coached && " · Checklist reminder sent to " + feature.author.name} · {feature.elapsed} {feature.clock}</p>
        </div>
        <span className="dawn-action">{admin ? "View plan" : "Review plan"} <ArrowRight size={16} /></span>
      </Link>}
      {!!list.length && <div className="dawn-row dawn-labels" aria-hidden><span>Merge request</span><span>What needs attention</span><span>Elapsed</span><span>Next step</span></div>}
      {list.map(i => {
        const Icon = i.escalated ? Flag : i.status.kind === "reviewer_committed" ? UserRoundPen : i.status.tone === "blue" ? Clock3 : AlertTriangle;
        const external = !admin && i.group === "review" && i.author.id !== me?.person?.id;
        return (
          <div className="dawn-row" key={i.id}>
            <Link id={"focus-" + i.id} href={url(i)} scroll={false}>{i.title}
              <small>{i.ref} · {i.repo} · {i.env || "—"} · {i.author.name}{tab !== "mine" && " · " + owner(i)}</small>
            </Link>
            <span data-tone={i.status.tone}><Icon size={16} /><span>{i.reason}
              {i.status.kind === "info_requested" && i.max_risk && <small className="text-bad">{i.max_risk} risk · {i.resource}</small>}
            </span></span>
            <span>{i.elapsed}<small>{i.clock}{i.past_target ? " · past target" : ""}</small></span>
            {external ? <a href={i.web_url} target="_blank" rel="noreferrer">Review in GitLab <ArrowUpRight size={16} /></a>
              : <Link href={url(i)} scroll={false}>{admin || i.author.id === me?.person?.id ? "View request" : i.next_step} <ArrowRight size={16} /></Link>}
          </div>
        );
      })}
      {!visible.length && <p className="dawn-empty">{filter || query || prod || managed || large ? "No requests match these filters." : tab === "mine" ? "No requests assigned to you." : "Nothing in this queue."}</p>}
      <div className="dawn-more">
        {matching.length > limit && <button onClick={() => setLimit(limit + 15)}>Show {Math.min(15, matching.length - limit)} more <ChevronDown size={16} /></button>}
        {limit > 5 && <button onClick={() => setLimit(5)}>Show fewer</button>}
        {t.counts.all > t.ranked.length && !admin && <Link href="/mrs">Browse all {t.counts.all} requests</Link>}
        {!!visible.length && <small className="ml-auto">Times in working hours</small>}
      </div>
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
