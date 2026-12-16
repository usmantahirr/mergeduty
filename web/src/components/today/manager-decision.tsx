"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Avatar, type PersonRef } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { useMe } from "@/components/shell/providers";
import { Checkbox } from "@/components/ui/checkbox";
import { api, type Schemas, unwrap } from "@/lib/api";

type Decision = {
  issue: Schemas["Intervention"];
  version: number;
  onClose: () => void;
};

function Person({ person }: { person: PersonRef }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 font-medium">
      <Avatar person={person} size={24} />
      <span>{person.full_name}</span>
    </span>
  );
}

function Ownership({ risk }: { risk: Schemas["WatchedRisk"] }) {
  const me = useMe();
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[13px] text-muted-ink">{risk.repo} / {risk.ref} · {risk.env === "prod" ? "Production" : risk.env}</p>
        <h3 className="mt-1 text-base leading-snug font-semibold">{risk.title}</h3>
      </div>
      <div className={risk.plan_exact ? "border-l-2 border-bad pl-3" : "border-l-2 border-warn-strong pl-3"}>
        <p className="font-medium">{risk.plan_exact ? "The latest plan confirms a destructive change." : "Possible deletion based on the diff alone."}</p>
        {risk.resource && <code className="mt-1 block text-[13px] text-muted-ink">{risk.resource}</code>}
      </div>
      <dl className="grid gap-3 border-t border-line pt-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-center">
        <dt className="text-[13px] text-muted-ink">GitLab reviewers</dt>
        <dd className="flex flex-wrap gap-x-4 gap-y-2">
          {risk.reviewers.length ? risk.reviewers.map(p => <Person key={p.id} person={p} />) : "None assigned"}
        </dd>
        <dt className="text-[13px] text-muted-ink">Follow-up owner</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {me?.person ? <><Person person={me.person} /><span className="text-muted-ink">(you)</span></> : "You"}
        </dd>
      </dl>
    </div>
  );
}

const dayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function ShiftChecks({ checks, selected, onSelect }: {
  checks: Schemas["AvailabilityCheck"][];
  selected: string[];
  onSelect: (keys: string[]) => void;
}) {
  return (
    <ul className="divide-y divide-line border-y border-line">
      {checks.map(({ key, day, role, person }) => {
        const date = dayLabel.format(new Date(day + "T12:00:00Z"));
        const duty = role === "primary" ? "On duty" : "Backup";
        return (
          <li key={key} className="flex items-center gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-3 hover:bg-hover">
              <Checkbox checked={selected.includes(key)} aria-label={[person.full_name, date, duty].join(", ")}
                onCheckedChange={checked => onSelect(checked === true ? [...selected, key] : selected.filter(k => k !== key))} />
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3">
                <Person person={person} />
                <span className="text-[13px] text-muted-ink max-sm:pl-8 sm:ml-auto">
                  <time dateTime={day}>{date}</time> · {duty}
                </span>
              </span>
            </label>
            <Link href={"/rotation?date=" + day} className="inline-flex size-9 shrink-0 items-center justify-center rounded-md hover:bg-tint"
              aria-label={["View rotation", date, person.full_name].join(", ")} title="View rotation">
              <ArrowRight size={16} aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// DW-20. Keep the issue and version together until dismissal, even if Today refreshes.
export function ManagerDecision({ issue, version, onClose }: Decision) {
  const [selected, setSelected] = useState<string[]>([]);
  const checks = issue.checks ?? [];
  const common = {
    open: true,
    onOpenChange: (open: boolean) => { if (!open) onClose(); },
    run: (preview: boolean) => unwrap(api.POST("/api/today/confirm", {
      body: { key: issue.key, version, preview, shift_keys: issue.kind === "calendar" ? selected : undefined },
    })),
  };
  if (issue.kind === "calendar") {
    const remaining = checks.length - selected.length;
    return (
      <ConfirmAction {...common} title="Confirm availability"
        body="MergeDuty can’t read these calendars. Select only shifts you’ve verified directly with each person."
        ready={selected.length > 0} inputsKey={JSON.stringify(selected)}
        readyHint="Unchecked shifts stay pending. The rotation won’t change."
        confirmLabel={selected.length === 0 ? "Confirm shifts" : selected.length === 1 ? "Confirm 1 shift" : "Confirm " + selected.length + " shifts"}
        renderImpact={() => <p>{remaining ? remaining + (remaining === 1 ? " shift stays pending." : " shifts stay pending.") : "All listed shifts will be confirmed."} The rotation won’t change.</p>}>
        <ShiftChecks checks={checks} selected={selected} onSelect={setSelected} />
      </ConfirmAction>
    );
  }
  const evidence = issue.mr_id && (
    <Link href={"?mr=" + issue.mr_id} scroll={false} onClick={onClose} className="inline-flex w-fit items-center gap-2 font-medium">
      Inspect request and evidence <ArrowRight size={16} aria-hidden />
    </Link>
  );
  if (issue.kind === "risk" && issue.risk) {
    return (
      <ConfirmAction {...common} title="Take follow-up?"
        body={issue.risk.reviewers.length ? "You’ll check the current plan with the GitLab reviewers." : "You’ll check the current plan and find a reviewer."}
        confirmLabel={issue.confirm || "Take follow-up"}
        renderImpact={() => <p>The warning stays on the MR. GitLab reviewers won’t change.</p>}>
        <Ownership risk={issue.risk} />
        {evidence}
      </ConfirmAction>
    );
  }
  return (
    <ConfirmAction {...common} title={issue.title} confirmLabel={issue.confirm || "Confirm"}>
      {evidence}
    </ConfirmAction>
  );
}
