"use client";

import { Check } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { Progress } from "@/components/animate-ui/components/radix/progress";
import { Button } from "@/components/ui/button";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** SU-1: the first-run checklist. Each step is judged from the live state; nothing is ticked by hand. */
export default function SetupPage() {
  const q = useApiQuery(["setup"], () => unwrap(api.GET("/api/setup")));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Loading rows={3} />;
  const complete = d.done === d.total;
  // Stepper: the first step not done is the current one; a line joins the steps and fills as they complete.
  const current = d.steps.findIndex((s) => !s.done);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Set up MergeDuty"
        sub={`${d.total} steps, about 20 minutes. Nothing is posted to GitLab or Slack until you switch off shadow mode in the last step.`}
      />
      <Panel>
      <PanelHeader help="setup.steps" title="Steps" meta={`${d.done} of ${d.total} done`} />
      <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <ol className="flex flex-col">
          {d.steps.map((s, i) => (
            <li key={s.title} className="relative flex items-start gap-3 pb-5 last:pb-0" aria-current={i === current ? "step" : undefined}>
              {i < d.steps.length - 1 ? (
                <span aria-hidden className="absolute top-8 bottom-0 left-[13px] w-0.5 overflow-hidden rounded-full bg-line-soft">
                  <motion.span
                    className="block w-full bg-good"
                    initial={false}
                    animate={{ height: s.done ? "100%" : "0%" }}
                    transition={{ duration: dur.panel(), ease: EASE_OUT }}
                  />
                </span>
              ) : null}
              <span
                className={cn(
                  "relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold transition-colors duration-[var(--md-dur-base)]",
                  s.done
                    ? "bg-good-soft text-good"
                    : i === current
                      ? "bg-action text-white ring-4 ring-tint"
                      : "bg-tint text-navy dark:text-blue-4",
                )}
                aria-label={s.done ? "Done" : `Step ${i + 1}`}
              >
                <AnimatePresence initial={false} mode="popLayout">
                  {s.done ? (
                    <motion.span
                      key="done"
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: dur.base(), ease: EASE_OUT }}
                    >
                      <Check className="size-4" strokeWidth={3} />
                    </motion.span>
                  ) : (
                    <motion.span key="n" exit={{ opacity: 0 }} transition={{ duration: dur.fast() }}>
                      {i + 1}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className={cn("text-[14px] font-semibold", s.done && "text-muted-ink")}>{s.title}</div>
                <div className="text-[13px] text-muted-ink">{s.note}</div>
              </div>
              {!s.done ? (
                <Button size="sm" variant={i === current ? "default" : "outline"} asChild>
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
          {!complete ? (
            <Progress
              value={(d.done / d.total) * 100}
              aria-label="Setup progress"
              className="h-1.5 max-w-[240px] bg-line-soft [&>*]:bg-good"
            />
          ) : null}
        </div>
      </div>
      </Panel>
    </div>
  );
}
