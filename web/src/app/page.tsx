"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LayoutGroup, motion } from "motion/react";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Avatar, ErrorState, FigureList, LiveNumber, Loading, MrLink, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { AnimatedList, SpotlightCard } from "@/components/md/motion-bits";
import { can, useMe } from "@/components/shell/providers";
import { QueueTable } from "@/components/today/queue-table";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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

function TodayInner() {
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const queue = useApiQuery(["queue"], () => unwrap(api.GET("/api/queue")));
  const me = useMe();
  const params = useSearchParams();
  const [tab, setTab] = useState<"all" | "flagged" | "mine">(params.get("tab") === "mine" ? "mine" : "all");
  const [sort, setSort] = useState<"attention" | "age">("attention");
  const t = today.data;
  const myId = me?.person?.id;

  const items = useMemo(() => {
    const all = queue.data?.items ?? [];
    const filtered = all.filter(
      (i) => tab === "all" || (tab === "flagged" && i.flagged) || (tab === "mine" && i.assignee?.id === myId),
    );
    return sort === "age" ? [...filtered].sort((a, b) => b.age_minutes - a.age_minutes) : filtered;
  }, [queue.data, tab, sort, myId]);
  const mineCount = (queue.data?.items ?? []).filter((i) => myId && i.assignee?.id === myId).length;

  if (today.error) return <ErrorState error={today.error} />;
  if (!t) return <Loading rows={4} />;
  const next = t.tomorrow?.master?.name;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Today" sub={`${t.date_label} · ${t.time_label} · ${t.next_run_label}`} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
        <DutyPanel t={t} />
        <Panel>
          <PanelHeader help="today.figures" title="Queue" />
          <FigureList
            items={t.kpis}
            onSelect={{
              mine: () => {
                setTab("mine");
                document.getElementById("queue")?.scrollIntoView({ behavior: "smooth", block: "start" });
              },
            }}
          />
        </Panel>
      </div>

      <Panel className="overflow-hidden" id="queue">
        <PanelHeader help="today.queue" title="Open queue">
          <ToggleGroup
            type="single"
            value={tab}
            onValueChange={(v) => v && setTab(v as typeof tab)}
            variant="outline"
            size="sm"
            aria-label="Filter the queue"
          >
            <ToggleGroupItem value="all" className="num">All <LiveNumber value={t.counts.all} /></ToggleGroupItem>
            {t.counts.flagged ? <ToggleGroupItem value="flagged" className="num">Flagged <LiveNumber value={t.counts.flagged} /></ToggleGroupItem> : null}
            {mineCount ? <ToggleGroupItem value="mine" className="num">Mine <LiveNumber value={mineCount} /></ToggleGroupItem> : null}
          </ToggleGroup>
          <Button variant="ghost" size="sm" onClick={() => setSort(sort === "attention" ? "age" : "attention")}>
            {sort === "attention" ? "Sort oldest first" : "Sort by attention"}
          </Button>
        </PanelHeader>
        {queue.error ? (
          <ErrorState error={queue.error} />
        ) : (
          <QueueTable
            items={items}
            emptyText={
              tab === "all"
                ? `Queue clear. Next duty: ${next ?? "nobody"} ${t.next_run_label.includes("tomorrow") ? "tomorrow" : "next"}.`
                : "Nothing here. Switch to All to see every open MR."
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
