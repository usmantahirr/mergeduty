"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";

import { Avatar, ErrorState, FigureList, Loading, MrLink, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { can, useMe } from "@/components/shell/providers";
import { QueueTable } from "@/components/today/queue-table";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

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
  const isMaster = me?.person?.id === d.master?.id;
  const mayHandOver = can(me, "rotation.handover") && (isMaster || me?.role === "manager" || me?.role === "super_admin");
  return (
    <Panel className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="mr-auto text-[14px] font-semibold text-muted-ink">On duty today</h2>
        {t.out_today.length ? (
          <span className="text-[12px] text-muted-ink">
            {t.out_today.map((p) => p.name).join(", ")} out today (calendar), skipped
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        <div className="flex items-center gap-3">
          <Avatar person={d.master} size={52} variant="master" />
          <div>
            <span className="inline-flex rounded-sm bg-duty px-1.5 py-px text-[11px] font-bold tracking-[0.05em] text-on-duty uppercase">
              Merge master
            </span>
            <div className="text-[18px] font-semibold text-ink">{d.master?.full_name ?? "Nobody"}</div>
            <div className="num text-[12px] text-muted-ink">
              {d.master_open} assigned · {d.master_reviewed} reviewed
              {d.source !== "auto" ? ` · ${d.reason}` : ""}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Avatar person={d.secondary} size={52} />
          <div>
            <span className="text-[11px] font-semibold tracking-[0.05em] text-muted-ink uppercase">Secondary</span>
            <div className="text-[18px] font-semibold text-ink">{d.secondary?.full_name ?? "Nobody (understaffed)"}</div>
            <div className="num text-[12px] text-muted-ink">covers above {t.overflow_max_open} open MRs</div>
          </div>
        </div>
      </div>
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
    </Panel>
  );
}

function TodayInner() {
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const queue = useApiQuery(["queue"], () => unwrap(api.GET("/api/queue")));
  const [tab, setTab] = useState<"all" | "flagged" | "mine">("all");
  const [sort, setSort] = useState<"attention" | "age">("attention");
  const t = today.data;
  const masterId = t?.today?.master?.id;

  const items = useMemo(() => {
    const all = queue.data?.items ?? [];
    const filtered = all.filter(
      (i) => tab === "all" || (tab === "flagged" && i.flagged) || (tab === "mine" && i.assignee?.id === masterId),
    );
    return sort === "age" ? [...filtered].sort((a, b) => b.age_minutes - a.age_minutes) : filtered;
  }, [queue.data, tab, sort, masterId]);

  if (today.error) return <ErrorState error={today.error} />;
  if (!t) return <Loading rows={4} />;
  const next = t.tomorrow?.master?.name;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Today" sub={`${t.date_label} · ${t.time_label} · ${t.next_run_label}`} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
        <DutyPanel t={t} />
        <Panel>
          <FigureList items={t.kpis} />
        </Panel>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel className="overflow-hidden">
          <PanelHeader title="Open queue" meta={sort === "attention" ? "· needs attention first" : "· oldest first"}>
            <ToggleGroup
              type="single"
              value={tab}
              onValueChange={(v) => v && setTab(v as typeof tab)}
              variant="outline"
              size="sm"
              aria-label="Filter the queue"
            >
              <ToggleGroupItem value="all" className="num">All {t.counts.all}</ToggleGroupItem>
              <ToggleGroupItem value="flagged" className="num">Flagged {t.counts.flagged}</ToggleGroupItem>
              {t.today?.master ? (
                <ToggleGroupItem value="mine" className="num">
                  {t.today.master.name} {t.counts.mine}
                </ToggleGroupItem>
              ) : null}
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

        <aside className="flex flex-col gap-5">
          <Panel>
            <PanelHeader title="Escalations" meta={t.escalations.length ? `· ${t.escalations.length} open` : "· none open"} />
            {t.escalations.length ? (
              <ul className="divide-y divide-line-soft">
                {t.escalations.map((e) => (
                  <li key={e.mr_id} className="px-5 py-3">
                    <MrLink id={e.mr_id} className="text-[13px] font-semibold text-ink no-underline hover:underline">
                      <span className="num font-mono text-bad">{e.ref}</span> {e.title}
                    </MrLink>
                    <div className="num mt-0.5 text-[12px] text-muted-ink">
                      Owner {e.owner?.name ?? "team channel"} · open {e.age_label}
                      {e.note ? ` · ${e.note}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-muted-ink">Nothing escalated. Escalations stay here until resolved.</p>
            )}
          </Panel>
          <Panel>
            <PanelHeader title="Activity" />
            <ol className="max-h-[440px] space-y-2.5 overflow-y-auto px-5 py-3">
              {t.activity.map((a) => (
                <li key={a.id} className="flex gap-3 text-[13px] leading-snug">
                  <span className="num w-[56px] shrink-0 font-mono text-[12px] text-muted-ink">{a.time_label}</span>
                  <span className={cn(a.kind === "escalation" && "text-bad")}>
                    {a.mr_id ? (
                      <MrLink id={a.mr_id} className="text-ink no-underline hover:underline">
                        {a.text}
                      </MrLink>
                    ) : (
                      a.text
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </aside>
      </div>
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
