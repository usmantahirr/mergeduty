"use client";

/**
 * All MRs (/mrs, queue round 8 Dec): every MR in the configured repos, open, merged and closed, as a data table.
 * The URL is the state (filters, sort, page), so a view can be shared and Back works. Sorting, filtering and paging
 * happen on the server (GET /api/mrs); "priority" is the queue's own order (domain/queue.sort_key). A row opens the
 * same MR drawer as Today. CSV export covers every page of the current filter and is written to the audit log.
 */
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, Download, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Empty, ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { API_BASE, api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { sessionHeaders } from "@/lib/session";
import { cn } from "@/lib/utils";

type Row = Schemas["MRTableRow"];
const LIST_KEYS = ["repo", "team", "env", "flag", "state", "reviewer", "group"] as const;
type ListKey = (typeof LIST_KEYS)[number];
const LIST_LABEL: Record<ListKey, string> = {
  repo: "Repo",
  team: "Team",
  env: "Env",
  flag: "Flag",
  state: "State",
  reviewer: "Reviewer",
  group: "Group",
};
const GROUP_OPTIONS = [
  { value: "attention", label: "Needs attention" },
  { value: "review", label: "To review" },
  { value: "merge", label: "Ready to merge" },
];
const STATE_LABEL: Record<string, string> = { opened: "Open", open: "Open", merged: "Merged", closed: "Closed" };
const RED = new Set(["critical_destroy", "escalated", "undeclared_destroy"]);
const GREEN = new Set(["approved"]);

/** The columns: key, header, sort column (null: not sortable), width class. */
const COLUMNS: { key: string; label: string; sort: string | null; cls?: string; hidden?: boolean }[] = [
  { key: "status", label: "Status", sort: "priority", cls: "w-[200px] min-w-[200px] max-w-[200px]" },
  { key: "mr", label: "MR", sort: "title", cls: "min-w-[260px]" },
  { key: "author", label: "Author", sort: "author" },
  { key: "reviewers", label: "Reviewers", sort: null },
  { key: "env", label: "Env", sort: "env" },
  { key: "plan", label: "Plan", sort: null },
  { key: "size", label: "Size", sort: "size" },
  { key: "cm", label: "CM", sort: "cm" },
  { key: "effort", label: "Effort", sort: "effort", hidden: true },
  { key: "approvals", label: "Approvals", sort: "approvals", hidden: true },
  { key: "ready", label: "Ready", sort: "ready", hidden: true },
  { key: "opened", label: "Opened", sort: "opened", hidden: true },
  { key: "waited", label: "Waited", sort: "waited", cls: "text-right" },
  { key: "state", label: "State", sort: "state" },
  { key: "outcome", label: "Outcome", sort: "outcome", cls: "min-w-[180px]", hidden: true },
];

/** Research 8 Dec: a Columns chooser, remembered in this browser; a column you sort by is always shown. */
function useColumns(): [Set<string>, (k: string) => void] {
  const KEY = "mergeduty.mrs.columns";
  const [shown, setShown] = useState<Set<string>>(() => new Set(COLUMNS.filter((c) => !c.hidden).map((c) => c.key)));
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setShown(new Set(JSON.parse(raw) as string[]));
    } catch {
      // defaults
    }
  }, []);
  const toggle = (k: string) =>
    setShown((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      next.add("status");
      next.add("mr");
      try {
        localStorage.setItem(KEY, JSON.stringify([...next]));
      } catch {
        // ignore
      }
      return next;
    });
  return [shown, toggle];
}

function fmtDate(iso: string): string {
  // Both timestamps use the rotation offset. Keep the date seen by the weekly digest.
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function hours(min: number | null | undefined): string {
  if (min == null) return "–";
  return min < 60 ? `${min}m` : `${Math.round(min / 6) / 10}h`;
}

/** Read the filters from the URL; write them back with one helper so links can be shared. */
function useTableUrl() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const set = (patch: Record<string, string | string[] | null>, keepPage = false) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      next.delete(k);
      if (Array.isArray(v)) v.forEach((x) => next.append(k, x));
      else if (v) next.set(k, v);
    }
    if (!keepPage) next.delete("page");
    next.delete("mr");
    const qs = next.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  return { params, set };
}

function MultiFilter({ k, options, selected, onChange }: { k: ListKey; options: { value: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("gap-1.5", selected.length && "border-action text-action")}>
          {LIST_LABEL[k]}
          {selected.length ? <span className="num rounded bg-tint px-1 text-[11px]">{selected.length}</span> : null}
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[260px] p-2">
        {options.length > 8 ? <Input type="search" aria-label={`Search ${LIST_LABEL[k]}`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="mb-2 h-8" /> : null}
        <div role="group" aria-label={LIST_LABEL[k]} className="max-h-[280px] overflow-y-auto">
          {shown.map((o) => {
            const on = selected.includes(o.value);
            return (
              <label key={o.value} className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px] hover:bg-hover">
                <Checkbox checked={on} onCheckedChange={() => onChange(on ? selected.filter((x) => x !== o.value) : [...selected, o.value])} />
                <span className="truncate">{o.label}</span>
              </label>
            );
          })}
          {!shown.length ? <p className="px-2 py-2 text-[13px] text-muted-ink">Nothing matches.</p> : null}
        </div>
        {selected.length ? (
          <button type="button" onClick={() => onChange([])} className="md-hit mt-1 px-2 text-[12px] font-semibold text-action">
            Clear
          </button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function RangeFilter({ label, from, to, type, unit, onApply }: { label: string; from: string; to: string; type: "date" | "number"; unit?: string; onApply: (a: string, b: string) => void }) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const active = !!(from || to);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("gap-1.5", active && "border-action text-action")}>
          {label}
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[280px] flex-col gap-2 p-3">
        <div className="flex items-center gap-2 text-[13px]">
          <Input aria-label={`${label} from`} type={type} min={0} step={type === "number" ? 0.5 : undefined} value={a} onChange={(e) => setA(e.target.value)} className="h-8" />
          <span className="text-muted-ink">to</span>
          <Input aria-label={`${label} to`} type={type} min={0} step={type === "number" ? 0.5 : undefined} value={b} onChange={(e) => setB(e.target.value)} className="h-8" />
          {unit ? <span className="text-muted-ink">{unit}</span> : null}
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => onApply(a, b)}>
            Apply
          </Button>
          {active ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setA("");
                setB("");
                onApply("", "");
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** One cell, by column key (the Columns chooser decides which are drawn). */
function cell(key: string, r: Row, labels: Map<string, string>): React.ReactNode {
  switch (key) {
    case "status":
      return <StatusCell r={r} labels={labels} />;
    case "mr":
      return (
        <>
          <div className="max-w-[360px] truncate font-semibold text-ink" title={r.title}>
            {r.title}
          </div>
          <div className="num max-w-[360px] truncate text-[12px] text-muted-ink">
            <span className="font-mono">{r.ref}</span> · {r.repo}
          </div>
        </>
      );
    case "author":
      return (
        <span className="whitespace-nowrap">
          {r.author} <span className="text-muted-ink">({r.team})</span>
        </span>
      );
    case "reviewers":
      return <span className="whitespace-nowrap text-muted-ink">{r.reviewers.join(", ") || "–"}</span>;
    case "env":
      return r.envs.includes("prod") ? (
        <span className="rounded-md border border-bad-line px-1.5 text-[12px] font-semibold text-bad">prod</span>
      ) : (
        <span className="text-muted-ink">{r.envs[0] ?? "–"}</span>
      );
    case "plan": {
      // EXISTING-BOTS §8: the plan-summary bot's worst environment, e.g. "PROD · 1 destroy".
      const label = r.plan_label ?? "";
      const bad = /destroy/.test(label) && !/no destroys/.test(label);
      return label ? (
        <span className={cn("whitespace-nowrap", bad ? "font-semibold text-bad" : /couldn't|older/.test(label) ? "font-semibold text-warn" : "text-muted-ink")}>{label}</span>
      ) : (
        <span className="text-muted-ink">{r.destroys ? `${r.destroys} destroy${r.destroys === 1 ? "" : "s"}` : "–"}</span>
      );
    }
    case "size":
      return <span className="num">{r.size ?? "–"}</span>;
    case "cm":
      return <span className={cn("num", r.cm != null && r.cm <= 3 && "font-semibold text-warn")}>{r.cm ?? "–"}</span>;
    case "effort":
      return <span className="text-muted-ink capitalize">{r.effort ?? "–"}</span>;
    case "approvals":
      return (
        <span role="img" aria-label={`${r.approvals_given} of ${r.approvals_required} approvals`} className="inline-flex gap-1">
          {Array.from({ length: Math.max(r.approvals_required, r.approvals_given) }, (_, i) => (
            <span key={i} className={cn("size-2 rounded-full", i < r.approvals_given ? "bg-good" : "border border-muted-ink/50")} />
          ))}
        </span>
      );
    case "ready":
      return <span className="num whitespace-nowrap">{fmtDate(r.ready_at)}</span>;
    case "opened":
      return <span className="num whitespace-nowrap">{fmtDate(r.opened_at)}</span>;
    case "waited":
      return <span className="num">{hours(r.waited_minutes)}</span>;
    case "state":
      return STATE_LABEL[r.state] ?? r.state;
    case "outcome":
      return (
        <span className="block max-w-[240px] truncate text-muted-ink" title={r.outcome}>
          {r.outcome}
        </span>
      );
    default:
      return null;
  }
}

/** Short status labels for a 200 px column; the full label is in the tooltip. */
const SHORT: Record<string, string> = {
  approved: "Approved",
  missing: "Missing info",
  cm_outdated: "CM outdated",
  review_outdated: "Review outdated",
  approval_reset: "Approval reset",
  reviewer_committed: "Reviewer committed",
  two_systems: "Two reviewer bots",
  long_wait: "No first review yet",
  long_review: "Review in progress",
  info_requested: "Waiting on author",
};

function StatusCell({ r, labels }: { r: Row; labels: Map<string, string> }) {
  // A merged or closed MR shows its state; its flags (what it had while open) are in the tooltip.
  const top = r.state === "opened" ? r.flags[0] : undefined;
  const tone = r.state === "merged" ? "bg-good/60" : !top ? "bg-muted-ink/50" : RED.has(top) ? "bg-bad" : GREEN.has(top) ? "bg-good" : r.state === "opened" ? "bg-warn-strong" : "bg-muted-ink/50";
  const label = top ? (SHORT[top] ?? labels.get(top) ?? top) : r.state === "opened" ? "To review" : STATE_LABEL[r.state];
  return (
    <span className="flex min-w-0 items-center gap-2" title={r.flags.map((f) => labels.get(f) ?? f).join(", ") || undefined}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone)} />
      <span className="truncate text-[13px] font-medium text-ink">{label}</span>
      {top && r.flags.length > 1 ? <span className="num text-[12px] text-muted-ink">+{r.flags.length - 1}</span> : null}
    </span>
  );
}

function SavedViews({ views, query }: { views: Schemas["SavedView"][]; query: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [naming, setNaming] = useState(false);
  const save = useAction(() => unwrap(api.POST("/api/mrs/views", { body: { name, query } })));
  const remove = useAction((n: string) => unwrap(api.DELETE("/api/mrs/views/{name}", { params: { path: { name: n } } })));
  return (
    <DropdownMenu onOpenChange={(o) => !o && setNaming(false)}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="gap-1.5">
          <Bookmark className="size-4" aria-hidden />
          Views
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[300px]">
        {views.map((v) => (
          <div key={v.name} className="flex items-center">
            <MenuItem label={v.name} onSelect={() => router.replace(`/mrs?${v.query}`, { scroll: false })} />
            <button type="button" aria-label={`Delete the view ${v.name}`} onClick={() => remove.mutate(v.name)} className="md-hit mr-1 rounded p-1 text-muted-ink hover:text-ink">
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
        {!views.length ? <p className="px-2.5 py-2 text-[13px] text-muted-ink">No saved views yet.</p> : null}
        <div className="border-t border-line-soft p-1.5">
          {naming ? (
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) save.mutate(undefined, { onSuccess: () => (setNaming(false), setName("")) });
              }}
            >
              <Input autoFocus aria-label="View name" placeholder="Prod destroys this month" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} className="h-8" />
              <Button size="sm" type="submit" disabled={!name.trim()}>
                Save
              </Button>
            </form>
          ) : (
            <Button variant="ghost" size="sm" className="w-full justify-start" onClick={(e) => (e.preventDefault(), setNaming(true))}>
              Save this view
            </Button>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Pager({ page, per, total, onPage, onPer }: { page: number; per: number; total: number; onPage: (n: number) => void; onPer: (n: number) => void }) {
  const last = Math.max(1, Math.ceil(total / per));
  const from = total ? (page - 1) * per + 1 : 0;
  const to = Math.min(total, page * per);
  const nums = Array.from(new Set([1, page - 1, page, page + 1, last].filter((n) => n >= 1 && n <= last))).sort((a, b) => a - b);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5 text-[13px]">
      <span className="num text-muted-ink" aria-live="polite">
        {from}–{to} of {total}
      </span>
      <Select value={String(per)} onValueChange={(v) => onPer(Number(v))}>
        <SelectTrigger className="h-8 w-[136px]" aria-label="Rows per page">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[25, 50, 100].map((n) => (
            <SelectItem key={n} value={String(n)}>
              {n} per page
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="ml-auto flex items-center gap-1">
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        {nums.map((n, i) => (
          <span key={n} className="flex items-center">
            {i > 0 && n - nums[i - 1] > 1 ? <span className="px-1 text-muted-ink">…</span> : null}
            <Button variant={n === page ? "default" : "ghost"} size="sm" aria-current={n === page ? "page" : undefined} aria-label={`Page ${n}`} onClick={() => onPage(n)} className="num min-w-8">
              {n}
            </Button>
          </span>
        ))}
        <Button variant="ghost" size="sm" disabled={page >= last} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </span>
    </nav>
  );
}

function AllMrs() {
  const { params, set } = useTableUrl();
  const router = useRouter();
  const lists = Object.fromEntries(LIST_KEYS.map((k) => [k, params.getAll(k)])) as Record<ListKey, string[]>;
  const sort = params.get("sort") ?? "priority";
  const q = params.get("q") ?? "";
  const destroys = params.get("destroys") === "true";
  const apiQuery = useMemo(() => {
    const out = new URLSearchParams(params.toString());
    out.delete("mr");
    out.delete("action");
    return out;
  }, [params]);
  const queryObj = useMemo(() => {
    const o: Record<string, string | string[] | number | boolean> = {};
    apiQuery.forEach((v, k) => {
      if ((LIST_KEYS as readonly string[]).includes(k)) o[k] = [...((o[k] as string[]) ?? []), v];
      else o[k] = v;
    });
    return o;
  }, [apiQuery]);
  const data = useApiQuery(["mrs", apiQuery.toString()], () => unwrap(api.GET("/api/mrs", { params: { query: queryObj as never } })), { keepPrevious: true });
  const [search, setSearch] = useState(q);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  useEffect(() => setSearch(q), [q]);
  const t = data.data;
  const labels = useMemo(() => new Map((t?.facets.flags ?? []).map((f) => [f.value, f.label])), [t]);
  const keys = sort.split(",").filter(Boolean);
  const primary = keys[0] ?? "priority";
  const [shownCols, toggleColumn] = useColumns();
  const sortedCols = new Set(keys.map((k) => k.replace(/^-/, "")));
  // A column you sort by is always visible.
  const visible = new Set([...shownCols, "status", "mr", ...COLUMNS.filter((c) => c.sort && c.key !== "status" && sortedCols.has(c.sort)).map((c) => c.key)]);
  const cols = COLUMNS.filter((c) => visible.has(c.key));
  const readyRange = params.get("ready_from") || params.get("ready_to");
  const moreActive =
    (readyRange ? 1 : 0) + lists.flag.length + lists.reviewer.length + lists.group.length + (params.get("opened_from") || params.get("opened_to") ? 1 : 0) + (destroys ? 1 : 0);

  const onSort = (col: string, multi: boolean) => {
    const cur = keys.find((k) => k.replace(/^-/, "") === col);
    const flipped = cur ? (cur.startsWith("-") ? col : `-${col}`) : col;
    const rest = keys.filter((k) => k.replace(/^-/, "") !== col);
    set({ sort: (multi ? [...rest, flipped] : [flipped]).join(",") });
  };
  const exportCsv = async () => {
    setExporting(true);
    setExportError(false);
    try {
      const res = await fetch(`${API_BASE}/api/mrs/export.csv?${apiQuery.toString()}`, { headers: sessionHeaders(), credentials: "include" });
      if (!res.ok) throw new Error();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "mergeduty-mrs.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  };
  const options: Record<ListKey, { value: string; label: string }[]> = {
    repo: (t?.facets.repos ?? []).map((v) => ({ value: v, label: v })),
    team: (t?.facets.teams ?? []).map((v) => ({ value: v, label: v })),
    env: (t?.facets.envs ?? []).map((v) => ({ value: v, label: v })),
    flag: (t?.facets.flags ?? []).map((f) => ({ value: f.value, label: f.label })),
    state: (t?.facets.states ?? []).map((v) => ({ value: v, label: STATE_LABEL[v] ?? v })),
    reviewer: (t?.facets.reviewers ?? []).map((v) => ({ value: v, label: v })),
    group: GROUP_OPTIONS,
  };
  const active = LIST_KEYS.flatMap((k) => lists[k].map((v) => ({ k, v, label: options[k].find((o) => o.value === v || (k === "state" && v === "open" && o.value === "opened"))?.label ?? STATE_LABEL[v] ?? v })));
  const anyFilter = active.length || readyRange || q || destroys || params.get("opened_from") || params.get("opened_to") || params.get("waited_min") || params.get("waited_max");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="All MRs" sub={t && !data.error && (data.isPlaceholderData ? "Updating…" :
        t.total.toLocaleString() + (t.total === 1 ? " merge request" : " merge requests") + (anyFilter ? " matching your filters" : " across all states"))}>
        {t ? <SavedViews views={t.views} query={apiQuery.toString()} /> : null}
        <Button variant="outline" className="gap-1.5" onClick={exportCsv} disabled={!t?.total || exporting || data.isPlaceholderData || !!data.error}>
          <Download className="size-4" aria-hidden />
          {exporting ? "Exporting…" : "Export CSV"}
        </Button>
        <HelpButton id="mrs.table" />
      </PageHeader>

      {exportError && <p role="alert" className="text-sm text-bad">CSV export failed. Check your connection and try again.</p>}
      <nav className="dawn-scopes" aria-label="Review status">
        {[{value: "all", label: "All states"}, {value: "open", label: "Open"}, ...GROUP_OPTIONS].map(({value, label}) => {
          const open = lists.state.length === 1 && ["open", "opened"].includes(lists.state[0]);
          const active = value === "all" ? !lists.state.length && !lists.group.length :
            open && (value === "open" ? !lists.group.length : lists.group.length === 1 && lists.group[0] === value);
          return <button key={value} aria-pressed={active} onClick={() => set({
            state: value === "all" ? null : "opened", group: ["all","open"].includes(value) ? null : value,
          })}>{label}</button>;
        })}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="max-sm:w-full"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: search || null });
          }}
        >
          <Input type="search" aria-label="Search MRs" placeholder="Search by number or title" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full sm:w-[250px]" />
        </form>
        {(["repo", "team", "env", "state"] as const).map((k) => (
          <MultiFilter key={k} k={k} options={options[k]} selected={lists[k]} onChange={(v) => set({ [k]: v })} />
        ))}
        <RangeFilter key={[params.get("waited_min"), params.get("waited_max")].join("-")} label="Waited" type="number" unit="h" from={params.get("waited_min") ?? ""} to={params.get("waited_max") ?? ""} onApply={(a, b) => set({ waited_min: a || null, waited_max: b || null })} />
        {/* Research 8 Dec: the rarer filters behind one button, with how many are active. */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className={cn("gap-1.5", moreActive && "border-action text-action")}>
              More filters
              {moreActive ? <span className="num rounded bg-tint px-1 text-[11px]">{moreActive}</span> : null}
              <ChevronDown className="size-3.5" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-auto max-w-[calc(100vw-24px)] flex-wrap items-center gap-2 p-3">
            {(["flag", "reviewer", "group"] as const).map((k) => (
              <MultiFilter key={k} k={k} options={options[k]} selected={lists[k]} onChange={(v) => set({ [k]: v })} />
            ))}
            <RangeFilter key={"ready" + [params.get("ready_from"), params.get("ready_to")].join("-")} label="Ready" type="date" from={params.get("ready_from") ?? ""} to={params.get("ready_to") ?? ""} onApply={(a, b) => set({ ready_from: a || null, ready_to: b || null })} />
            <RangeFilter key={[params.get("opened_from"), params.get("opened_to")].join("-")} label="Opened" type="date" from={params.get("opened_from") ?? ""} to={params.get("opened_to") ?? ""} onApply={(a, b) => set({ opened_from: a || null, opened_to: b || null })} />
            <Button variant="outline" size="sm" aria-pressed={destroys} onClick={() => set({ destroys: destroys ? null : "true" })} className={cn(destroys && "border-action text-action")}>
              Destroys
            </Button>
          </PopoverContent>
        </Popover>
        <select className="rounded-md border border-line bg-panel p-2 text-sm md:hidden" aria-label="Sort requests" value={primary}
          onChange={e => set({sort: e.target.value})}>
          {COLUMNS.filter(c => c.sort).map(c => <optgroup key={c.key} label={c.label}>
            <option value={c.sort!}>{c.sort === "priority" ? "Priority" : c.label} ↑</option>
            <option value={"-" + c.sort}>{c.sort === "priority" ? "Priority" : c.label} ↓</option>
          </optgroup>)}
        </select>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="ml-auto hidden gap-1.5 md:flex">
              Columns
              <ChevronDown className="size-3.5" aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[220px] p-2">
            <div role="group" aria-label="Columns">
              {COLUMNS.map((c) => {
                const sortedHere = c.key !== "status" && sortedCols.has(c.sort ?? "");
                const locked = c.key === "status" || c.key === "mr" || sortedHere;
                return (
                  <label key={c.key} className={cn("flex min-h-8 items-center gap-2.5 rounded-md px-2 text-[13px]", locked ? "text-muted-ink" : "cursor-pointer hover:bg-hover")}>
                    <Checkbox checked={visible.has(c.key)} disabled={locked} onCheckedChange={() => toggleColumn(c.key)} />
                    {c.label}
                    {sortedHere ? <span className="t-meta ml-auto">sorted</span> : null}
                  </label>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      {anyFilter ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {readyRange && <span className="inline-flex items-center gap-1 rounded-md bg-tint px-2 py-0.5 text-xs font-semibold text-pill-ink">
            Ready · {params.get("ready_from") || "Any date"} – {params.get("ready_to") || "Any date"}
            <button type="button" aria-label="Remove ready dates" onClick={() => set({ready_from: null, ready_to: null})}><X size={14} /></button>
          </span>}
          {active.map((a) => (
            <span key={`${a.k}-${a.v}`} className="inline-flex items-center gap-1 rounded-md bg-tint px-2 py-0.5 text-[12px] font-semibold text-pill-ink">
              {LIST_LABEL[a.k]}: {a.label}
              <button type="button" aria-label={`Remove ${LIST_LABEL[a.k]} ${a.label}`} onClick={() => set({ [a.k]: lists[a.k].filter((x) => x !== a.v) })}>
                <X className="size-3" aria-hidden />
              </button>
            </span>
          ))}
          <button type="button" className="md-hit text-[12px] font-semibold text-action" onClick={() => router.replace(sort !== "priority" ? `/mrs?sort=${sort}` : "/mrs", { scroll: false })}>
            Clear filters
          </button>
        </div>
      ) : null}

      {/* overflow-clip (not hidden) so the pager can stick to the bottom of the window. */}
      <Panel className="overflow-clip">
        {data.error ? (
          <ErrorState error={data.error} />
        ) : !t ? (
          <div className="p-4">
            <Loading rows={8} />
          </div>
        ) : !t.items.length ? (
          <Empty>
            {anyFilter ? "No requests match these filters. " : t.total ? "This page is empty. " : "No requests yet. "}
            {(!!anyFilter || !!t.total) &&
            <button type="button" className="font-semibold text-action" onClick={() => router.replace("/mrs", { scroll: false })}>
              {anyFilter ? "Clear filters" : "First page"}
            </button>}
          </Empty>
        ) : (
          <>
            <ul className="divide-y divide-line md:hidden" aria-label="Merge requests" aria-busy={data.isPlaceholderData}>
              {t.items.map(r => <li key={r.id}>
                <button data-request={r.id} className="grid w-full gap-1.5 p-4 text-left text-[13px] hover:bg-hover [overflow-wrap:anywhere]" onClick={() => {
                  const next = new URLSearchParams(params.toString());
                  next.set("mr", r.id);
                  router.push("/mrs?" + next, { scroll: false });
                }}>
                  <span className="flex items-center justify-between gap-2">
                    <StatusCell r={r} labels={labels} />
                    <span className="text-muted-ink">{r.state === "opened" ? "Ready " + fmtDate(r.ready_at) : fmtDate(r.opened_at)}</span>
                  </span>
                  <strong className="text-[15px] leading-snug">{r.title}</strong>
                  <span className="text-muted-ink">{r.repo} · {r.ref} · {r.author} {r.envs.length > 0 && "· " + r.envs.join(", ")}</span>
                  <span>Reviewers · {r.reviewers.join(", ") || "Unassigned"}</span>
                  {r.plan_label && <span>{r.plan_label}</span>}
                </button>
              </li>)}
            </ul>
            <div role="region" aria-label="Request columns" tabIndex={0} aria-busy={data.isPlaceholderData} className={cn("mr-columns hidden overflow-x-auto transition-opacity md:block", data.isPlaceholderData && "opacity-60")}>
              <table className="w-full text-[13px]" aria-label="All merge requests" aria-rowcount={t.total}>
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-muted-ink">
                    {cols.map((c, ci) => {
                      const k = keys.find((x) => x.replace(/^-/, "") === c.sort);
                      const dir = k ? (k.startsWith("-") ? "descending" : "ascending") : undefined;
                      return (
                        <th key={c.key} scope="col" aria-sort={c.sort && c.sort === primary.replace(/^-/, "") ? dir : undefined} className={cn("h-11 bg-inset px-3 font-semibold whitespace-nowrap first:pl-4", c.cls, ci < 2 && "z-10")}>
                          {c.sort ? (
                            <button
                              type="button"
                              title="Click to sort; shift-click to add a second sort"
                              onClick={(e) => onSort(c.sort!, e.shiftKey)}
                              className={cn("inline-flex min-h-9 items-center gap-1 hover:text-ink", k && "text-action")}
                            >
                              {c.label}
                              {k ? k.startsWith("-") ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden /> : null}
                              {k && keys.length > 1 ? <span className="num text-[10px]">{keys.indexOf(k) + 1}</span> : null}
                            </button>
                          ) : (
                            c.label
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {t.items.map((r) => (
                    <tr
                      key={r.id}
                      data-request={r.id}
                      tabIndex={0}
                      onClick={() => {
                        const next = new URLSearchParams(params.toString());
                        next.set("mr", r.id);
                        router.push(`/mrs?${next.toString()}`, { scroll: false });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const next = new URLSearchParams(params.toString());
                          next.set("mr", r.id);
                          router.push(`/mrs?${next.toString()}`, { scroll: false });
                        }
                      }}
                      className="group h-14 cursor-pointer border-b border-line-soft hover:bg-hover focus-visible:bg-tint focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action"
                    >
                      {cols.map((c, ci) => (
                        <td
                          key={c.key}
                          className={cn(
                            "px-3 first:pl-4",
                            c.cls,
                            ci < 2 && "z-[5] bg-panel group-hover:bg-hover group-focus-visible:bg-tint",
                          )}
                        >
                          {cell(c.key, r, labels)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mr-pager sticky bottom-0 z-20 bg-panel">
              <Pager page={t.page} per={t.per_page} total={t.total} onPage={(n) => set({ page: String(n) }, true)} onPer={(n) => set({ per_page: String(n) })} />
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

export default function AllMrsPage() {
  return (
    <Suspense>
      <AllMrs />
    </Suspense>
  );
}
