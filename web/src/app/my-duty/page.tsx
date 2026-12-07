"use client";

import Link from "next/link";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { SelfService } from "@/components/people/self-service";
import { useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

function label(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

export default function MyDutyPage() {
  const me = useMe();
  const q = useApiQuery(["my-duty"], () => unwrap(api.GET("/api/my-duty")));
  const answer = useAction(({ id, accept }: { id: string; accept: boolean }) =>
    unwrap(api.POST("/api/rotation/swap-requests/{swap_id}/{answer}", { params: { path: { swap_id: id, answer: accept ? "accept" : "decline" } } })),
  );
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={3} />;
  if (!d.person) return <ErrorState error={{ message: "Pick a person in the role switcher to see their duty." }} />;
  const myId = d.person.id;
  if (!d.in_pool) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="My duty" sub={d.person.full_name} />
        <Panel>
          <PanelHeader help="myduty.notinpool" title="Not in the rotation" />
          {me?.role === "manager" ? (
            <p className="px-5 py-4 text-[14px]">
              You&apos;re not in a rotation. <Link href="/people" className="md-hit">Add yourself in People</Link> if you take duty days too.
            </p>
          ) : (
            <p className="px-5 py-4 text-[14px]">You can see the queue and the rotation, but you have no duty days. Ask a manager to add you to a project.</p>
          )}
        </Panel>
      </div>
    );
  }
  const pending = d.swaps.filter((s) => s.state === "pending");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My duty"
        sub={`${d.person.full_name} · ${d.days_this_month} days as merge master this month · ${d.reviews_this_month} first reviews · ${d.decisions_this_month} decisions`}
      >
        {d.open_assigned.length ? (
          <Button variant="outline" asChild>
            <Link href="/?tab=mine" className="no-underline">{d.open_assigned.length} MRs assigned to you</Link>
          </Button>
        ) : null}
      </PageHeader>

      {pending.length ? (
        <Panel>
          <PanelHeader help="myduty.swaps" title="Swap requests" meta={`· ${pending.length} waiting`} />
          <ul className="divide-y divide-line-soft">
            {pending.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
                <span className="mr-auto">
                  {s.requester.id === myId ? (
                    <>You asked {s.other.name} to take your {label(s.requester_date)} for their {label(s.other_date)}. Waiting for {s.other.name}.</>
                  ) : (
                    <>{s.requester.name} asks you to take their {label(s.requester_date)}; they take your {label(s.other_date)}.</>
                  )}
                </span>
                {s.other.id === myId ? (
                  <>
                    <Button size="sm" onClick={() => answer.mutate({ id: s.id, accept: true })}>Accept swap</Button>
                    <Button size="sm" variant="outline" onClick={() => answer.mutate({ id: s.id, accept: false })}>Decline</Button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel>
            <PanelHeader help="myduty.days" title="My next duty days" />
            {d.next_days.length ? (
              <ul className="divide-y divide-line-soft">
                {d.next_days.map((day) => {
                  const master = day.master?.id === myId;
                  return (
                    <li key={day.date} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
                      <span className={cn("num w-[190px] font-semibold", day.is_today && "text-action")}>
                        {day.is_today ? "Today" : label(day.date)}
                      </span>
                      <span className={cn("rounded-sm px-1.5 py-px text-[11px] font-bold uppercase", master ? "bg-duty text-on-duty" : "bg-subtle text-muted-ink")}>
                        {master ? "Merge master" : "Secondary"}
                      </span>
                      <span className="text-muted-ink">with {master ? day.secondary?.name ?? "nobody" : day.master?.name}</span>
                      {day.pinned ? <span className="ml-auto text-[12px] font-semibold text-navy dark:text-blue-4">Pinned</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-muted-ink">No duty in the next 45 days.</p>
            )}
          </Panel>
        </div>
        <SelfService today={me?.now?.slice(0, 10) ?? ""} />
      </div>
    </div>
  );
}
