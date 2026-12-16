"use client";

import { DemoControls } from "@/components/demo/demo-controls";
import { PageHeader, Panel, PanelHeader } from "@/components/md/bits";

const SCRIPT = [
  ["Today", "Check who is on duty, who can cover and which reviews need attention."],
  ["Chat as Dee", "Compare the morning DM with the team announcement and email."],
  ["Open !919", "Find the queue deletion in the plan and compare it with the author’s checklist."],
  ["Request information", "Ask Pia about the deletion from Dee’s DM. Check the MR comment and Pia’s inbox."],
  ["Add a burst of MRs", "See which reviews go to the backup and how the notifications are grouped."],
  ["Mark Dee out", "Check who takes over today and who receives a message."],
  ["Manager view", "Check coverage for Fay’s holiday, then compare review times before and after launch in Insights."],
];

export default function DemoPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Demo controls" sub="All integrations are simulated. Changes affect only this demo workspace." />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Panel>
          <PanelHeader help="demo.controls" title="Clock and scenarios" />
          <div className="p-5"><DemoControls /></div>
        </Panel>
        <Panel className="p-5">
          <h2 className="mb-3 text-[15px] font-semibold">Demo walkthrough</h2>
          <ol className="space-y-2.5">
            {SCRIPT.map(([t, body], i) => (
              <li key={t} className="flex gap-3 text-[13px] leading-snug">
                <span className="num w-5 shrink-0 font-semibold text-muted-ink">{i + 1}</span>
                <span><strong className="font-semibold">{t}.</strong> {body}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}
