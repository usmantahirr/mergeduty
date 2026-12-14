"use client";

import { DemoControls } from "@/components/demo/demo-controls";
import { PageHeader, Panel, PanelHeader } from "@/components/md/bits";

const SCRIPT = [
  ["Today", "Dee is on duty, Eli is backup, Gus out (calendar). 8 open MRs: 5 on taken-over repos, 3 where the older bot picked reviewers."],
  ["Chat as Dee", "The 08:45 DM with \"Needs attention first\"; the channel post; the same email."],
  ["Open !919", "The 5-line summary, \"Undeclared destroy: request information\", the checklist, the plan table."],
  ["Request info", "Press it in Dee's DM: the MR gets a comment, Pia gets the coaching DM."],
  ["Burst of 9", "Inject a burst of 9: Dee holds 8, the rest go to Eli in one batched DM."],
  ["I'm out today", "Dee presses it: Eli goes on duty, Fay is backup, everyone is told."],
  ["Manager view", "Rotation with Fay's holiday, Insights 5.6 h to 1.2 h, Insights › Team, Manage (Owners, Audit log)."],
];

export default function DemoPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Demo controls" sub="Only in demo mode. Integrations are fakes reading sample-data; nothing leaves this laptop." />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <Panel>
          <PanelHeader help="demo.controls" title="Controls" />
          <div className="p-5"><DemoControls /></div>
        </Panel>
        <Panel className="p-5">
          <h2 className="mb-3 text-[15px] font-semibold">The 7-minute script</h2>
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
