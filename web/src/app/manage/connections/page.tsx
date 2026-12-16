"use client";

import Link from "next/link";
import { useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { Button } from "@/components/ui/button";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

const DOT: Record<string, string> = { ok: "bg-good", warn: "bg-warn-strong", off: "bg-muted-ink/50" };
const CHIP: Record<string, [string, string]> = {
  ok: ["bg-good-soft text-good", "Healthy"],
  warn: ["bg-warn-soft text-warn", "Needs attention"],
  off: ["bg-subtle text-muted-ink", "Off"],
};

/** CX-1: is everything MergeDuty depends on working? Healthy systems stay one line; problems say what to do. */
export default function ConnectionsPage() {
  const q = useApiQuery(["connections"], () => unwrap(api.GET("/api/connections")));
  const [open, setOpen] = useState<string | null>(null);
  const test = useAction((key: string) => unwrap(api.POST("/api/connections/{key}/test", { params: { path: { key } } })));
  const testHook = useAction((key: string) => unwrap(api.POST("/api/connections/slack/webhooks/{key}/test", { params: { path: { key } } })));
  const retry = useAction((id: string) => unwrap(api.POST("/api/connections/slack/deliveries/{delivery_id}/retry", { params: { path: { delivery_id: id } } })));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={4} />;
  // Text audit (Connections): systems that need attention first; healthy rows are one line, details on click.
  const systems = [...d.systems].sort((a, b) => Number(b.status === "warn") - Number(a.status === "warn"));
  const highOpen = d.bot.find((k) => k.key === "open_high");
  const slack = d.slack;
  const webhook = slack?.mode === "webhook";
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Connections" sub="Simulated checks on local data.">
        <Button variant="outline" asChild><Link href="/manage/setup" className="no-underline">Setup checklist</Link></Button>
      </PageHeader>
      {d.banner.length ? (
        <div className="rounded-lg border border-warn-strong/40 bg-warn-soft px-5 py-3 text-[13px] font-semibold text-warn" role="status">
          {d.banner.length} need attention
        </div>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel className="overflow-hidden">
          <PanelHeader help="connections.systems" title="Systems" meta={`· ${d.systems.filter((s) => s.status === "ok").length} of ${d.systems.length} healthy`} />
          <ul className="divide-y divide-line-soft">
            {systems.map((s) => {
              const expanded = open === s.key;
              const fix = s.status === "warn" && !(s.key === "slack" && webhook) ? s.lines.find((l) => !l.ok) : undefined;
              const extra = s.key === "review_bot" && highOpen ? [{ text: `${highOpen.label}: ${highOpen.value}`, ok: highOpen.tone !== "warn" }] : [];
              return (
                <li key={s.key} id={s.key} className="scroll-mt-20 px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span role="img" aria-label={CHIP[s.status][1]} title={CHIP[s.status][1]} className={cn("size-2 shrink-0 rounded-full", DOT[s.status])} />
                    <button type="button" title={s.role} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-action max-sm:basis-[calc(100%-20px)]" onClick={() => setOpen(open === s.key ? null : s.key)} aria-expanded={expanded}>
                      <span className="text-[14px] leading-5 font-semibold text-ink">{s.name}{s.status === "off" ? <span className="t-meta"> · off</span> : null}</span>
                      {fix && !expanded ? <span className="text-[13px] font-semibold text-warn">{fix.text}</span> : null}
                    </button>
                    {/* PM review 16 Dec: on phones the name and status take the whole line; time and action go below. */}
                    <span className="num t-meta max-sm:ml-5">{s.when}</span>
                    {s.key === "okta" || !s.action || (s.key === "slack" && webhook) ? null : s.key === "reviewers" ? (
                      <Button size="sm" variant="outline" className="max-sm:ml-auto" asChild>
                        <Link href="/manage/repositories" className="no-underline">{s.action}</Link>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="max-sm:ml-auto" onClick={() => test.mutate(s.key)} disabled={test.isPending}>{s.action}</Button>
                    )}
                  </div>
                  {s.key === "slack" && webhook && slack ? (
                    <ul className="mt-2 ml-5 flex flex-col gap-1.5 text-[13px]">
                      {slack.webhooks.map((h) => (
                        <li key={h.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="min-w-[150px] font-semibold">{h.label}</span>
                          {h.masked ? (
                            <>
                              <span className={cn("num", h.failures_24h ? "font-semibold text-warn" : "text-muted-ink")}>
                                {h.last_delivery ? `last delivery ${h.last_delivery}` : "nothing sent yet"} · {h.failures_24h} failed in 24 h
                              </span>
                              <Button size="sm" variant="outline" className="ml-auto" onClick={() => testHook.mutate(h.key)} disabled={testHook.isPending}>Send test</Button>
                            </>
                          ) : (
                            <Link href="/manage/delivery" className="font-semibold text-warn">No URL. Add it in Delivery</Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {expanded ? (
                    <ul className="mt-2 ml-5 space-y-1 text-[13px]">
                      <li className="text-muted-ink">{s.role}</li>
                      {[...s.lines, ...extra].map((l) => (
                        <li key={l.text} className={l.ok ? "text-ink" : "font-semibold text-warn"}>{l.text}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Panel>
        <aside className="flex flex-col gap-5">
          {slack && (webhook || slack.dead_letters.length) ? (
            <Panel>
              <PanelHeader help="connections.deliveries" title="Failed deliveries" meta={`· ${slack.dead_letters.length}`} />
              {slack.dead_letters.length ? (
                <ul className="divide-y divide-line-soft">
                  {slack.dead_letters.map((x) => (
                    <li key={x.id} className="flex flex-col gap-1 px-5 py-2.5 text-[12px] leading-snug">
                      <div className="flex items-center gap-2">
                        <span className="num font-mono text-muted-ink">{x.time}</span>
                        <strong className="truncate">{x.target}</strong>
                        <Button size="sm" variant="outline" className="ml-auto" onClick={() => retry.mutate(x.id)} disabled={retry.isPending}>Retry</Button>
                      </div>
                      <span className="truncate text-muted-ink" title={x.preview}>{x.preview}</span>
                      <span className="font-semibold text-warn">{x.error}. {x.attempts === 1 ? "Tried once." : `Tried ${x.attempts} times.`}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-4 text-[13px] text-muted-ink">
                  {slack.retrying ? `None. ${slack.retrying} waiting to retry.` : "None. Every webhook post went through."}
                </p>
              )}
            </Panel>
          ) : null}
          <Panel>
            <PanelHeader help="connections.jobs" title="Scheduled runs" />
            <ul className="divide-y divide-line-soft">
              {d.jobs.map((j) => (
                <li key={j.name} title={j.note} className="flex justify-between gap-2 px-5 py-2.5 text-[13px]">
                  <span className="font-semibold">{j.name}</span>
                  <span className={cn("num font-semibold", j.ok ? "text-good" : "text-warn")}>{j.last.replace(/^ran /, "")}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel>
            <PanelHeader help="connections.errors" title="Errors, last 24 hours" meta={`· ${d.errors.length}`} />
            {d.errors.length ? (
              <ul className="divide-y divide-line-soft">
                {d.errors.map((e) => (
                  <li key={e.system + e.message} className="flex gap-3 px-5 py-2 text-[12px] leading-snug">
                    <span className="num w-10 shrink-0 font-mono text-muted-ink">{e.time}</span>
                    <span><strong>{e.system}</strong> {e.message} <span className="text-muted-ink">× {e.count}</span></span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-4 text-[13px] text-muted-ink">No errors in the last 24 hours.</p>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
