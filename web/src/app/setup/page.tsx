"use client";

import Link from "next/link";

import { ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import { Button } from "@/components/ui/button";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

/** SU-1: the first-run checklist. Each step is judged from the live state; nothing is ticked by hand. */
export default function SetupPage() {
  const q = useApiQuery(["setup"], () => unwrap(api.GET("/api/setup")));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={3} />;
  const complete = d.done === d.total;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Set up MergeDuty"
        sub={`${d.total} steps, about 20 minutes. Nothing is posted to GitLab or Slack until you switch off shadow mode in the last step.`}
      />
      <Panel className="relative grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="absolute top-3 right-3"><HelpButton id="setup.steps" /></div>
        <ol className="flex flex-col">
          {d.steps.map((s, i) => (
            <li key={s.title} className="flex items-start gap-3 border-t border-line-soft py-3.5 first:border-0">
              <span
                className={cn(
                  "inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold",
                  s.done ? "bg-good-soft text-good" : "bg-tint text-navy dark:text-blue-4",
                )}
                aria-label={s.done ? "Done" : `Step ${i + 1}`}
              >
                {s.done ? "✓" : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold">{s.title}</div>
                <div className="text-[13px] text-muted-ink">{s.note}</div>
              </div>
              {!s.done ? (
                <Button size="sm" asChild>
                  <Link href={s.href} className="no-underline">{s.action}</Link>
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
        <div className="flex flex-col items-center justify-center gap-3 text-center">
          {complete ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/setup-complete.svg" alt="" className="w-full max-w-[240px]" />
          ) : null}
          <span className="num text-[15px] font-semibold">
            {complete ? "Setup complete. MergeDuty is live." : `${d.done} of ${d.total} done`}
          </span>
        </div>
      </Panel>
    </div>
  );
}
