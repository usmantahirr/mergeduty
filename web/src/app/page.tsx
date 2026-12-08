"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LayoutGroup, motion } from "motion/react";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Avatar, ErrorState, Loading, MrLink, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { AnimatedList, SpotlightCard } from "@/components/md/motion-bits";
import { can, useMe } from "@/components/shell/providers";
import { QueueTable } from "@/components/today/queue-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { HelpButton } from "@/components/md/help";
import { cn, compactDuration } from "@/lib/utils";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";

function DutyPanel({ t }: { t: Schemas["TodayView"] }) {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const [handover, setHandover] = useState(false);
  const d = t.today;
  useEffect(() => {
    if (params.get("action") === "handover") setHandover(true);
  }, [params]);
  if (!d) {
    return (
      <Panel className="p-5">
        <h2 className="text-[15px] font-semibold">No duty today</h2>
        <p className="mt-1 text-[13px] text-muted-ink">
          {t.date_label} is not a working day. Next duty: {t.tomorrow?.master?.name ?? "nobody"}.
        </p>
      </Panel>
    );
  }
  // Audit 7 Dec: Hand over only for today's master; Reassign only for managers.
  const mayHandOver = can(me, "rotation.handover") && me?.person?.id === d.master?.id;
  // Text audit (Today): one strip. Counts and coverage are tooltips; the badge still travels on handover.
  const who = (p: Schemas["PersonRef"] | null | undefined, role: "master" | "secondary", tip: string) => (
    <motion.div
      key={`${role}-${p?.id ?? "none"}`}
      layout="position"
      layoutId={`duty-${p?.id ?? `none-${role}`}`}
      transition={{ duration: dur.panel(), ease: EASE_OUT }}
      className="flex items-center gap-2.5"
    >
      <Avatar person={p ?? null} size={36} variant={role === "master" ? "master" : "default"} />
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0} className="flex flex-col gap-0.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-action">
            {role === "master" ? (
              <motion.span
                layoutId="merge-master-badge"
                transition={{ duration: dur.panel(), ease: EASE_OUT }}
                className="w-fit rounded-sm bg-duty px-1.5 text-[11px] leading-4 font-bold tracking-[0.05em] text-on-duty uppercase"
              >
                Merge master
              </motion.span>
            ) : (
              <span className="t-group leading-4">Secondary</span>
            )}
            <span className="text-[15px] leading-5 font-semibold text-ink">{p?.full_name ?? (role === "master" ? "Nobody" : "Nobody (understaffed)")}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </Tooltip>
    </motion.div>
  );
  return (
    <Panel>
      <SpotlightCard className="rounded-[inherit]">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
      <LayoutGroup id="duty">
        {who(d.master, "master", `${d.master_open} assigned · ${d.master_reviewed} reviewed${d.source !== "auto" ? ` · ${d.reason}` : ""}`)}
        {who(d.secondary, "secondary", `Covers above ${t.overflow_max_open} open MRs and takes over on a handover`)}
      </LayoutGroup>
      {t.out_today.length ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} className="t-helper inline-flex items-center gap-1.5 rounded outline-none focus-visible:ring-2 focus-visible:ring-action">
              <span aria-hidden className="size-1.5 rounded-full bg-warn-strong" />
              {t.out_today.map((p) => p.name).join(", ")} out
            </span>
          </TooltipTrigger>
          <TooltipContent>Out today (calendar), skipped in the rotation</TooltipContent>
        </Tooltip>
      ) : null}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <span className="num t-helper mr-1">
          Next: {t.tomorrow?.master?.name ?? "nobody"}, {t.tomorrow?.secondary?.name ?? "nobody"}
        </span>
        {mayHandOver && d.secondary ? <Button onClick={() => setHandover(true)}>Hand over to {d.secondary.name}</Button> : null}
        {can(me, "rotation.reassign") ? (
          <Button variant="outline" asChild>
            <Link href={`/rotation?date=${d.date}`} className="no-underline">
              Reassign
            </Link>
          </Button>
        ) : null}
        <HelpButton id="today.duty" />
      </div>
      <ConfirmAction
        open={handover}
        onOpenChange={(o) => {
          setHandover(o);
          if (!o && params.get("action")) router.replace("/", { scroll: false });
        }}
        title={`Hand today over to ${d.secondary?.name ?? "the secondary"}?`}
        body={`${d.secondary?.name} becomes merge master for the rest of today and the next available person becomes secondary. Open MRs ${d.master?.name} has not reviewed move with the duty.`}
        confirmLabel="Hand over"
        run={(preview) => unwrap(api.POST("/api/rotation/handover", { body: { preview } }))}
      />
      </div>
      </SpotlightCard>
    </Panel>
  );
}

function Tiles({ tiles, filter, setFilter }: { tiles: Schemas["QueueTile"][]; filter: string | null; setFilter: (f: string | null) => void }) {
  const tone: Record<string, string> = { red: "text-bad", blue: "text-pill-ink", green: "text-good" };
  return (
    <div className="flex flex-wrap gap-3">
      {tiles.map((t) => {
        const on = filter === t.key;
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.key === "oldest" ? undefined : on}
            onClick={() => setFilter(t.key === "oldest" || on ? null : t.key)}
            className={cn(
              "flex min-h-[72px] min-w-[220px] flex-[1_1_220px] items-center gap-3 rounded-xl border bg-panel px-4 py-2.5 text-left",
              on ? "border-action shadow-[0_0_0_3px_color-mix(in_oklab,var(--md-blue)_14%,transparent)]" : "border-line hover:border-muted-ink/40",
            )}
          >
            <span
              className={cn(
                "num leading-none font-bold tracking-[-0.02em] whitespace-nowrap",
                t.value.length > 3 ? "text-[22px]" : "text-[28px]",
                tone[t.tone] ?? "text-ink",
              )}
            >
              {compactDuration(t.value)}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-[14px] font-semibold text-ink">{t.label}</span>
              {t.key === "oldest" ? <span className="t-meta truncate">{t.sub.split(",")[0]}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Text audit: Latest is one line ("3 changes since 08:45 · Show") until opened. */
function Latest({ t }: { t: Schemas["TodayView"] }) {
  const [open, setOpen] = useState(false);
  const day = t.now.slice(0, 10);
  const today = t.activity.filter((a) => a.at.slice(0, 10) === day);
  const since = today.length ? today[today.length - 1].time_label : null;
  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-3 px-5 py-3">
        <span className="t-card">Latest</span>
        {t.activity.length ? (
          <Button variant="ghost" size="sm" className="num" aria-expanded={open} title={since ? `Since ${since}` : undefined} onClick={() => setOpen(!open)}>
            {today.length ? `${today.length} change${today.length === 1 ? "" : "s"} today` : "Earlier changes"}
          </Button>
        ) : (
          <span className="t-helper">No changes yet</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <HelpButton id="today.latest" />
        </div>
      </div>
      {open ? (
        <AnimatedList
          className="space-y-1.5 border-t border-line-soft px-5 py-3"
          itemClassName="flex gap-3 text-[13px] leading-snug"
          items={t.activity.slice(0, 5)}
          getKey={(a) => a.id}
          render={(a) => (
            <>
              <span className="num w-[44px] shrink-0 font-mono text-[12px] text-muted-ink">{a.time_label}</span>
              <span className="min-w-0">
                {a.mr_id ? (
                  <MrLink id={a.mr_id} className="md-hit text-ink no-underline hover:underline">
                    {a.text}
                  </MrLink>
                ) : (
                  a.text
                )}
              </span>
            </>
          )}
        />
      ) : null}
    </Panel>
  );
}

const CHIPS = [
  ["mine", "Mine"],
  ["prod", "Prod only"],
  ["taken", "Taken-over repos"],
  ["large", "Large (L/XL)"],
] as const;
type ChipKey = (typeof CHIPS)[number][0];

/** Queue round: the filter chips, remembered per person in this browser. */
function useQueueChips(person: string | null): [Record<ChipKey, boolean>, (k: ChipKey) => void] {
  const empty = { mine: false, prod: false, taken: false, large: false };
  const [chips, setChips] = useState<Record<ChipKey, boolean>>(empty);
  const key = `mergeduty.queue.chips.${person ?? "anon"}`;
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      setChips(saved ? { ...empty, ...JSON.parse(saved) } : empty);
    } catch {
      setChips(empty);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const toggle = (k: ChipKey) =>
    setChips((c) => {
      const next = { ...c, [k]: !c[k] };
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  return [chips, toggle];
}

function TodayInner() {
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const queue = useApiQuery(["queue"], () => unwrap(api.GET("/api/queue")));
  const me = useMe();
  const [filter, setFilter] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [chips, toggleChip] = useQueueChips(me?.person?.id ?? null);
  const t = today.data;

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^!/, "");
    const meId = me?.person?.id;
    return (queue.data?.items ?? []).filter(
      (i) =>
        (!filter || i.group === filter) &&
        (!needle || `${i.title} ${i.ref.slice(1)} ${i.author.name} ${i.author.full_name}`.toLowerCase().includes(needle)) &&
        // Queue round: the chips combine with the tiles and the search.
        (!chips.mine || i.assignee?.id === meId || i.reviewers.some((r) => r.id === meId)) &&
        (!chips.prod || i.env === "prod") &&
        (!chips.taken || i.repo_mode === "taken_over") &&
        (!chips.large || i.size === "L" || i.size === "XL"),
    );
  }, [queue.data, filter, q, chips, me]);

  if (today.error) return <ErrorState error={today.error} />;
  if (!t) return <Loading rows={4} />;
  const next = t.tomorrow?.master?.name;
  const total = queue.data?.total ?? 0;
  const capped = queue.data && queue.data.total > queue.data.items.length;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Today" sub={compactDuration(t.answer)} />

      <DutyPanel t={t} />

      {queue.data ? <Tiles tiles={queue.data.tiles} filter={filter} setFilter={setFilter} /> : null}

      {/* overflow-clip, not hidden: hidden would make the panel a scroll box and stop the sticky headers. */}
      <Panel className="overflow-clip" id="queue">
        <PanelHeader help="today.queue" title="Open queue" meta={String(total)}>
          <Input
            type="search"
            aria-label="Filter the queue"
            placeholder="Filter by title, !number or author"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-[260px]"
          />
        </PanelHeader>
        <div role="group" aria-label="Filter the queue" className="flex flex-wrap items-center gap-1.5 border-b border-line-soft px-5 py-2">
          {CHIPS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={chips[k]}
              onClick={() => toggleChip(k)}
              className={cn(
                "min-h-7 rounded-full border px-3 text-[12px] font-semibold",
                chips[k] ? "border-action bg-tint text-pill-ink" : "border-line bg-panel text-muted-ink hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
          {capped ? (
            <span className="num ml-auto text-[12px] font-semibold text-warn">
              Showing {queue.data!.items.length} of {queue.data!.total}: filter to narrow
            </span>
          ) : null}
        </div>
        {queue.error ? (
          <ErrorState error={queue.error} />
        ) : (
          <QueueTable
            items={items}
            emptyText={
              filter || q
                ? "Nothing matches. Clear the filter to see every open MR."
                : `Queue clear. Next duty: ${next ?? "nobody"} ${t.next_run_label.includes("tomorrow") ? "tomorrow" : "next"}.`
            }
          />
        )}
      </Panel>

      <Latest t={t} />
    </div>
  );
}

export default function TodayPage() {
  return (
    <Suspense>
      <TodayInner />
    </Suspense>
  );
}
