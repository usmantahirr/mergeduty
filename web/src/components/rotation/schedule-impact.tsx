import { ArrowRight } from "lucide-react";
import type { Schemas } from "@/lib/api";

const label = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export function shortDay(day: string) {
  return label.format(new Date(day + "T12:00:00Z"));
}

function DateRows({ rows }: { rows: Schemas["PlanDate"][] }) {
  return <div className="divide-y divide-line-soft">
    {rows.map(d => <div key={d.day} className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr_1fr] sm:gap-x-4">
      <div className="font-semibold">{shortDay(d.day)}
        {d.pinned && <span className="ml-2 text-xs font-normal text-muted-ink sm:ml-0 sm:block">Pinned</span>}
      </div>
      {["On duty", "Backup"].map((role, i) => <div key={role} className="flex flex-wrap items-center gap-x-2">
        <span className="w-16 text-xs text-muted-ink sm:w-full">{role}</span>
        {d.before[i] === d.after[i] ? <span>{d.after[i]} · unchanged</span> : <>
          <span className="text-muted-ink">{d.before[i]}</span><ArrowRight size={14} aria-label="changes to" />
          <strong className="font-semibold">{d.after[i]}</strong>
        </>}
      </div>)}
      {!!d.checks.length && <div className="text-warn sm:col-span-3">Check availability · {d.checks.join(", ")}</div>}
    </div>)}
  </div>;
}

export function ScheduleImpact({ plan, message }: { plan: Schemas["PlanImpact"]; message?: string }) {
  const direct = plan.dates.filter(d => d.selected);
  const extra = plan.dates.filter(d => !d.selected);
  const checks = plan.dates.reduce((n, d) => n + d.checks.length, 0);
  const urgent = plan.work.filter(m => m.followup || ["High", "Critical"].includes(m.risk ?? ""));
  const moved = plan.work.filter(m => m.before !== m.after);
  const personCount = plan.people.length;
  return <div className="space-y-4" aria-live="polite">
    {message && <p className="font-medium">{message.split(". ")[0]}</p>}
    {!extra.length && direct.length > 4 && <p className="font-medium">{direct.length} scheduled dates change. {checks > 0 && checks + " shifts need availability checks."}</p>}
    {!!extra.length && <div className="rounded-lg border-l-4 border-warn-strong bg-warn-soft p-3 text-warn">
      <strong>{plan.dates.length} dates change, including {extra.length} outside your selection.</strong>
      <p>Changes run through {shortDay(plan.dates.at(-1)!.day)}. {checks > 0 && checks + " shifts need availability checks."}</p>
    </div>}
    {!!plan.dates.length && <div className="border-y border-line">
      <DateRows rows={direct.slice(0, 4)} />
      {direct.length > 4 && <details><summary className="py-2 font-medium">All other selected dates · {direct.length - 4}</summary><DateRows rows={direct.slice(4)} /></details>}
      {!!extra.length && <details><summary className="py-2 font-medium">Review additional dates · {extra.length}</summary><DateRows rows={extra} /></details>}
    </div>}
    {!!plan.loads.length && <div>
      <h3 className="mb-2 font-semibold">Open reviews today</h3>
      {plan.loads.map(row => <div key={row.person.id} className="flex flex-wrap items-center gap-2 py-1">
        <span className="mr-auto">{row.person.full_name}</span>
        <span className="num text-muted-ink">{row.before}</span><ArrowRight size={14} aria-label="changes to" />
        <span className={row.after >= plan.limit ? "font-semibold text-warn" : "num font-medium"}>{row.after} of {plan.limit}</span>
      </div>)}
      <p className="mt-1 text-xs text-muted-ink">New reviews overflow at {plan.limit} open MRs.</p>
    </div>}
    {!!plan.retained.length && <details open className="border-t border-line pt-3">
      <summary className="font-medium">Reviews staying with {plan.retained[0].before} · {plan.retained.length}</summary>
      <ul className="divide-y divide-line-soft">{plan.retained.map(m => <li key={m.id} className="py-2">
        {m.ref} · {m.title}<div className="text-muted-ink">{m.reason}</div>
      </li>)}</ul>
    </details>}
    {!!plan.work.length && <div className="space-y-2 border-t border-line pt-3">
      {urgent.map(m => <div key={m.id} className="border-l-2 border-warn-strong pl-3">
        <div className="font-medium">{m.ref} · {m.title}</div>
        <span className="text-warn">{m.risk && m.risk + " risk · "}{m.reason}</span>
        {m.before !== m.after && <div>Review · {m.before} → {m.after}</div>}
        {m.followup && <div>Escalation follow-up → {m.followup}</div>}
      </div>)}
      {!!moved.length && <details open={moved.length <= 3}><summary className="py-1 font-medium">Reviews moving · {moved.length}</summary>
        <ul className="divide-y divide-line-soft">{moved.map(m => <li className="py-2" key={m.id}>
          {m.ref} · {m.title}<div className="text-muted-ink">{m.before} → {m.after} · {m.reason}</div>
        </li>)}</ul>
      </details>}
    </div>}
    <div className="space-y-1 rounded-lg bg-subtle p-3">
      <h3 className="font-semibold">Notifications on confirmation</h3>
      {personCount > 0 && <p>{personCount} {personCount === 1 ? "person" : "people"} · {plan.people.join(", ")}</p>}
      {!!plan.channels.length && <p>Channel · {plan.channels.join(", ")}</p>}
      {!personCount && !plan.channels.length && <p>No notifications will be sent.</p>}
      {!!plan.late && <p className="font-medium text-warn">{plan.late} {plan.late === 1 ? "date falls" : "dates fall"} after {shortDay(plan.cutoff)}. No later notices are scheduled.</p>}
    </div>
  </div>;
}
