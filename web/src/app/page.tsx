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
import { cn } from "@/lib/utils";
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
  return (
    <Panel>
      <SpotlightCard className="rounded-[inherit]">
      <PanelHeader help="today.duty" title="On duty today" />
      <div className="flex flex-col gap-4 p-5">
      {/* On handover the badge travels to the new master and the blocks swap places (shared layout). */}
      <LayoutGroup id="duty">
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        <motion.div
          key={`m-${d.master?.id ?? "none"}`}
          layout="position"
          layoutId={`duty-${d.master?.id ?? "none"}`}
          transition={{ duration: dur.panel(), ease: EASE_OUT }}
          className="flex items-center gap-3"
        >
          <Avatar person={d.master} size={52} variant="master" />
          <div>
            <motion.span
              layoutId="merge-master-badge"
              transition={{ duration: dur.panel(), ease: EASE_OUT }}
              className="inline-flex rounded-sm bg-duty px-1.5 py-px text-[11px] font-bold tracking-[0.05em] text-on-duty uppercase"
            >
              Merge master
            </motion.span>
            <div className="text-[18px] font-semibold text-ink">{d.master?.full_name ?? "Nobody"}</div>
            <div className="num text-[12px] text-muted-ink">
              {d.master_open} assigned · {d.master_reviewed} reviewed
              {d.source !== "auto" ? ` · ${d.reason}` : ""}
            </div>
          </div>
        </motion.div>
        <motion.div
          key={`s-${d.secondary?.id ?? "none"}`}
          layout="position"
          layoutId={`duty-${d.secondary?.id ?? "none-s"}`}
          transition={{ duration: dur.panel(), ease: EASE_OUT }}
          className="flex items-center gap-3"
        >
          <Avatar person={d.secondary} size={52} />
          <div>
            <span className="text-[11px] font-semibold tracking-[0.05em] text-muted-ink uppercase">Secondary</span>
            <div className="text-[18px] font-semibold text-ink">{d.secondary?.full_name ?? "Nobody (understaffed)"}</div>
            <div className="num text-[12px] text-muted-ink">covers above {t.overflow_max_open} open MRs</div>
          </div>
        </motion.div>
      </div>
      </LayoutGroup>
      {t.out_today.length ? (
        <p className="text-[12px] text-muted-ink">
          {t.out_today.map((p) => p.name).join(", ")} out today (calendar), skipped
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-4">
        {mayHandOver && d.secondary ? (
          <Button onClick={() => setHandover(true)}>Hand over to {d.secondary.name}</Button>
        ) : null}
        {can(me, "rotation.reassign") ? (
          <Button variant="outline" asChild>
            <Link href={`/rotation?date=${d.date}`} className="no-underline">
              Reassign today
            </Link>
          </Button>
        ) : null}
        <span className="num ml-auto text-[13px] text-muted-ink">
          Next: {t.tomorrow?.master?.name ?? "nobody"}, then {t.tomorrow?.secondary?.name ?? "nobody"}
        </span>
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
  const tone: Record<string, string> = { red: "text-bad", blue: "text-navy dark:text-blue-4", green: "text-good" };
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
              {t.value}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-[14px] font-semibold text-ink">{t.label}</span>
              <span className="truncate text-[12px] text-muted-ink">{t.sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function TodayInner() {
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const queue = useApiQuery(["queue"], () => unwrap(api.GET("/api/queue")));
  const me = useMe();
  const [filter, setFilter] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const t = today.data;

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/^!/, "");
    return (queue.data?.items ?? []).filter(
      (i) =>
        (!filter || i.group === filter) &&
        (!needle || `${i.title} ${i.ref.slice(1)} ${i.author.name} ${i.author.full_name}`.toLowerCase().includes(needle)),
    );
  }, [queue.data, filter, q]);

  if (today.error) return <ErrorState error={today.error} />;
  if (!t) return <Loading rows={4} />;
  const next = t.tomorrow?.master?.name;
  const total = queue.data?.items.length ?? 0;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Today" sub={`${t.date_label} · ${t.time_label} · ${t.next_run_label}`} />

      <DutyPanel t={t} />

      {queue.data ? <Tiles tiles={queue.data.tiles} filter={filter} setFilter={setFilter} /> : null}

      <Panel className="overflow-hidden" id="queue">
        <PanelHeader help="today.queue" title="Open queue" meta={`${total} MRs · most urgent first`}>
          <Input
            type="search"
            aria-label="Filter the queue"
            placeholder="Filter by title, !number or author"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-[260px]"
          />
        </PanelHeader>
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

      <Panel>
        <PanelHeader help="today.latest" title="Latest">
          {can(me, "read.audit") ? (
            <Link href="/audit" className="md-hit text-[13px] font-semibold">
              All changes
            </Link>
          ) : null}
        </PanelHeader>
        <AnimatedList
          className="space-y-1.5 px-5 py-3"
          itemClassName="flex gap-3 text-[13px] leading-snug"
          items={t.activity.slice(0, 3)}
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
      </Panel>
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
