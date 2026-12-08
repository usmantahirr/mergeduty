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
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={4} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Connections" sub="Every system MergeDuty depends on, checked on a schedule. Healthy ones stay one line." />
      {d.banner.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warn-strong/40 bg-warn-soft px-5 py-3 text-[13px]" role="status">
          <span className="font-semibold text-warn">{d.banner.length} need attention:</span>
          {d.systems.filter((s) => s.status === "warn").map((s) => (
            <a key={s.key} href={`#${s.key}`} className="md-hit font-semibold">{s.name}</a>
          ))}
        </div>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel className="overflow-hidden">
          <PanelHeader help="connections.systems" title="Systems" meta={`· ${d.systems.filter((s) => s.status === "ok").length} of ${d.systems.length} healthy`} />
          <ul className="divide-y divide-line-soft">
            {d.systems.map((s) => {
              const expanded = s.status === "warn" || open === s.key;
              return (
                <li key={s.key} id={s.key} className="scroll-mt-20 px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={cn("size-2 shrink-0 rounded-full", DOT[s.status])} aria-hidden />
                    <button type="button" className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-action" onClick={() => setOpen(open === s.key ? null : s.key)} aria-expanded={expanded}>
                      <span className="text-[14px] leading-5 font-semibold text-ink">{s.name}</span>
                      <span className="t-meta">{s.role}</span>
                    </button>
                    <span className="num t-meta">{s.when}</span>
                    <span className={cn("rounded-full px-2.5 py-0.5 text-[12px] font-semibold", CHIP[s.status][0])}>{CHIP[s.status][1]}</span>
                    {s.key === "reviewers" ? (
                      <Button size="sm" variant="outline" asChild>
                        <Link href="/people#repos" className="no-underline">{s.action}</Link>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => test.mutate(s.key)} disabled={test.isPending}>{s.action}</Button>
                    )}
                  </div>
                  {expanded ? (
                    <ul className="mt-2 ml-5 space-y-1 text-[13px]">
                      {s.lines.map((l) => (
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
          <Panel>
            <PanelHeader help="connections.bot" title="Claude reviewer, last 20 MRs" />
            <dl className="divide-y divide-line-soft">
              {d.bot.map((k) => (
                <div key={k.key} className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-[13px]">
                  <dt className="text-muted-ink">{k.label}</dt>
                  <dd className={cn("num font-semibold", k.tone === "warn" ? "text-warn" : k.tone === "good" ? "text-good" : "text-ink")}>{k.value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel>
            <PanelHeader help="connections.jobs" title="Scheduled runs" />
            <ul className="divide-y divide-line-soft">
              {d.jobs.map((j) => (
                <li key={j.name} className="px-5 py-2.5 text-[13px]">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">{j.name}</span>
                    <span className={cn("num font-semibold", j.ok ? "text-good" : "text-warn")}>{j.last}</span>
                  </div>
                  <div className="text-[12px] text-muted-ink">{j.note}</div>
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
