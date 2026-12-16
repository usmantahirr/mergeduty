"use client";

import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { Progress } from "@/components/animate-ui/components/radix/progress";
import { Button } from "@/components/ui/button";
import { api, unwrap, useApiQuery } from "@/lib/api";

/** SU-1. The server checks actual state on every visit. Never persist a second set of ticks. */
export default function SetupPage() {
  const q = useApiQuery(["setup"], () => unwrap(api.GET("/api/setup")));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={3} />;
  const [next, ...pending] = d.steps.filter(step => !step.done);
  const completed = d.steps.filter(step => step.done);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Set up MergeDuty" sub="Local workspace · Connection checks and message delivery are simulated.">
        <Button variant="outline" asChild><Link href="/manage/hours">Name and working hours</Link></Button>
      </PageHeader>
      <section className="dawn-brief" aria-labelledby="setup-current">
        <div className="flex flex-wrap items-center gap-3">
          <span className="dawn-date">{d.done} of {d.total} complete</span>
          <Progress value={100 * d.done / d.total} aria-label="Setup progress"
            className="h-1.5 max-w-[190px] bg-line [&>*]:bg-good" />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="mr-auto min-w-0">
            <h2 id="setup-current" className="text-lg font-semibold">{next?.title ?? "Your workspace is ready to preview"}</h2>
            <p className="text-sm text-muted-ink">{next?.note ?? "Check today’s assignments and try a handover."}</p>
          </div>
          <Button asChild><Link href={next?.href ?? "/"}>{next?.action ?? "Open Today"} <ArrowRight aria-hidden /></Link></Button>
        </div>
      </section>
      <Panel>
        <PanelHeader help="setup.steps" title={pending.length ? "Remaining steps" : "Setup checklist"} />
        {pending.length > 0 && <ol className="divide-y divide-line">
          {pending.map(s => <li key={s.title}>
            <Link href={s.href} className="flex flex-wrap items-center gap-2 px-5 py-4 hover:bg-hover">
              <span className="mr-auto min-w-0 text-sm font-semibold">{s.title}
                <span className="block font-normal text-muted-ink">{s.note}</span>
              </span>
              <span className="text-sm font-semibold text-action">{s.action} →</span>
            </Link>
          </li>)}
        </ol>}
        {!!completed.length && <details open={!pending.length} className="border-t border-line">
          <summary className="cursor-pointer px-5 py-3 text-sm font-semibold">Completed · {completed.length}</summary>
          <ul className="divide-y divide-line-soft">
            {completed.map(s => <li key={s.title}>
              <Link href={s.href} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-hover">
                <Check className="size-4 shrink-0 text-good" aria-hidden />
                <span className="mr-auto min-w-0 font-medium">{s.title}
                  <span className="block text-[13px] font-normal text-muted-ink">{s.note}</span>
                </span>
                <span className="text-action">Review</span>
              </Link>
            </li>)}
          </ul>
        </details>}
      </Panel>
    </div>
  );
}
