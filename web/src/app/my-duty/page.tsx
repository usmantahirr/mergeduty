"use client";

import { useState } from "react";
import { ConfirmAction } from "@/components/md/confirm";
import Link from "next/link";

import { Avatar, ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { Availability } from "@/components/rotation/availability";
import { SelfService } from "@/components/people/self-service";
import { useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

function count(n: number, noun: string) {
  return String(n) + " " + noun + (n === 1 ? "" : "s");
}

function label(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export default function MyDutyPage() {
  const me = useMe();
  const q = useApiQuery(["my-duty"], () => unwrap(api.GET("/api/my-duty")));
  const [answer, setAnswer] = useState<{ id: string; accept: boolean }>();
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
              You&apos;re not in a rotation. <Link href="/manage/people" className="md-hit">Add yourself in People and pool</Link> if you take duty days too.
            </p>
          ) : (
            <p className="px-5 py-4 text-[14px]">You have no scheduled shifts. You can still <Link className="font-medium text-action" href="/">check your updates</Link> or <Link className="font-medium text-action" href="/mrs">browse merge requests</Link>.</p>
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
        sub={<>This month · {count(d.days_this_month, "duty day")} · {count(d.reviews_this_month, "first review")} · {count(d.decisions_this_month, "decision")}</>}
      >
        {d.open_assigned.length ? (
          <Button variant="outline" asChild>
            <Link href="/?tab=mine" className="no-underline">{count(d.open_assigned.length, "MR")} assigned to you</Link>
          </Button>
        ) : null}
      </PageHeader>

      {!!d.availability?.length && <Panel className="p-5"><Availability checks={d.availability} /></Panel>}
      {answer && <ConfirmAction open title={answer.accept ? "Accept this swap?" : "Decline this swap?"}
        body={answer.accept ? "Both shifts will be pinned. Each pair shows on duty / backup." : "The schedule will stay as it is."}
        confirmLabel={answer.accept ? "Accept swap" : "Decline swap"} onOpenChange={() => setAnswer(undefined)}
        run={(preview, version) => unwrap(api.POST("/api/rotation/swap-requests/{swap_id}/{answer}", {
          params: { path: { swap_id: answer.id, answer: answer.accept ? "accept" : "decline" } }, body: { preview, version },
        }))} />}
      {pending.length ? (
        <Panel>
          <PanelHeader help="myduty.swaps" title="Swap requests" meta={`· ${pending.length} waiting`} />
          <ul className="divide-y divide-line-soft">
            {pending.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
                <span className="mr-auto">
                  {s.requester.id === myId ? (
                    <>You asked {s.other.name} to take your {label(s.requester_date)} {s.requester_role} for their {label(s.other_date)} {s.other_role}. Waiting for {s.other.name}.</>
                  ) : (
                    <>{s.requester.name} asks you to take their {label(s.requester_date)} {s.requester_role}; they take your {label(s.other_date)} {s.other_role}.</>
                  )}
                </span>
                {s.other.id === myId ? (
                  <>
                    <Button size="sm" onClick={() => setAnswer({ id: s.id, accept: true })}>Accept swap</Button>
                    <Button size="sm" variant="outline" onClick={() => setAnswer({ id: s.id, accept: false })}>Decline</Button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel>
            <PanelHeader help="myduty.days" title="Upcoming shifts" />
            {d.next_days.length ? (
              <ul className="divide-y divide-line-soft">
                {d.next_days.map((day) => {
                  const master = day.master?.id === myId;
                  const partner = master ? day.secondary : day.master;
                  return (
                    <li key={day.date} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-[14px]">
                      <Link href={"/rotation?date=" + day.date} className="num w-28 font-semibold text-action">
                        <time dateTime={day.date}>{day.is_today ? "Today" : label(day.date)}</time>
                      </Link>
                      <span className={cn("w-20 text-[13px] font-medium", !master && "text-muted-ink")}>
                        <span className={day.is_today ? "rounded bg-duty px-2 py-1 text-on-duty" : undefined}>
                          {master ? "On duty" : "Backup"}
                        </span>
                      </span>
                      <span className="flex w-full min-w-0 items-center gap-2 text-[13px] text-muted-ink sm:w-auto">
                        {partner ? <><Avatar person={partner} size={24} /><span className="wrap-anywhere">with {partner.full_name}</span></> : "Partner needed"}
                      </span>
                      {!!day.unverified.length && <span className="text-warn">Availability unverified</span>}
                      {day.pinned ? <span className="ml-auto text-[12px] font-semibold text-pill-ink">Pinned</span> : null}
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
