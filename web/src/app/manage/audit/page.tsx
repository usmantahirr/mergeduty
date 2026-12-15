"use client";

import { Fragment, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader } from "@/components/md/bits";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, unwrap, useApiQuery } from "@/lib/api";

function when(iso: string) {
  const m = iso.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })} ${m[4]}`;
}

function show(v: unknown, names: Record<string, string>, field: string): string {
  if (Array.isArray(v)) return v.map(item => show(item, names, field)).join(", ") || "none";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "string" && /^(master|secondary|owner|assignee|person|reviewers|owners|order|pool|updated_by|[0-9]{4}-)/.test(field))
    return names[v] ?? v;
  if (v === null || v === undefined) return "none";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

/** D-6: who changed what and when, with before and after. */
export default function AuditPage() {
  const [actor, setActor] = useState("all");
  const [action, setAction] = useState("all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = useApiQuery(["audit", actor, action, search], () =>
    unwrap(
      api.GET("/api/audit", {
        params: { query: { actor: actor === "all" ? undefined : actor, action: action === "all" ? undefined : action, q: search || undefined } },
      }),
    ),
    { keepPrevious: true },
  );
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Audit log" sub="A read-only history of changes, with previous and new values.">
        <Input className="h-9 w-full bg-panel sm:w-[240px]" placeholder="Search changes" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the audit log" />
        <Select value={actor} onValueChange={setActor}>
          <SelectTrigger className="h-9 w-full bg-panel sm:w-[160px]" aria-label="Who"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Anyone</SelectItem>
            {(d?.actors ?? []).map((a) => <SelectItem key={a} value={a}>{d?.names[a] ?? a}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="h-9 w-full bg-panel sm:w-[200px]" aria-label="What"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every change</SelectItem>
            {(d?.actions ?? []).map((a) => <SelectItem key={a} value={a}>{d?.names[a] ?? a}</SelectItem>)}
          </SelectContent>
        </Select>
      </PageHeader>
      {!d ? (
        <Loading rows={3} />
      ) : (
        <Panel className="overflow-hidden">
          <PanelHeader help="audit.log" title="Changes" meta={`${d.rows.length}`} />
          {d.rows.length ? (
            <div className="overflow-x-auto">
              <table className="md-cards w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted-ink">
                    <th className="px-5 py-2 font-semibold">When</th>
                    <th className="px-2 py-2 font-semibold">Who</th>
                    <th className="px-2 py-2 font-semibold">What</th>
                    <th className="px-2 py-2 font-semibold">Change</th>
                    <th className="px-5 py-2" aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <Fragment key={r.id}>
                      <tr className="border-t border-line-soft align-top">
                        <td className="num px-5 py-2.5 whitespace-nowrap text-muted-ink">{when(r.at)}</td>
                        <td className="px-2 py-2.5 whitespace-nowrap">
                          <span className="font-semibold">{d.names[r.actor] ?? r.actor}</span>
                          {(d.names[r.actor] ?? r.actor) !== r.role && (
                            <span className="ml-1 text-[12px] text-muted-ink">{r.role.replaceAll("_", " ")}</span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[12px] whitespace-nowrap">{r.action}</td>
                        <td className="md-card-full px-2 py-2.5">{r.summary}</td>
                        <td className="px-5 py-2.5 text-right">
                          {r.before || r.after ? (
                            <button type="button" className="text-[12px] font-semibold text-action" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
                              {open === r.id ? "Hide" : "Before and after"}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {open === r.id ? (
                        <tr className="bg-subtle/60">
                          <td colSpan={5} className="md-card-full min-w-0 px-5 py-3 [overflow-wrap:anywhere]">
                            <dl className="grid gap-3">
                              {Array.from(new Set([...Object.keys(r.before ?? {}), ...Object.keys(r.after ?? {})]))
                                .filter(k => JSON.stringify(r.before?.[k]) !== JSON.stringify(r.after?.[k])).map(k => (
                                  <div key={k} className="grid gap-1 sm:grid-cols-[140px_1fr_1fr] sm:gap-3">
                                    <dt className="font-semibold capitalize">{k === "master" ? "On duty" : k === "secondary" ? "Backup" : k.replaceAll("_", " ")}</dt>
                                    <dd><span className="text-muted-ink">Before · </span>{show(r.before?.[k], d.names, k)}</dd>
                                    <dd><span className="text-muted-ink">After · </span>{show(r.after?.[k], d.names, k)}</dd>
                                  </div>
                                ))}
                            </dl>
                            <details className="mt-2 text-xs">
                              <summary className="cursor-pointer text-muted-ink">Raw fields</summary>
                              <pre className="mt-2 whitespace-pre-wrap">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
                            </details>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-8 text-center text-[13px] text-muted-ink">No changes match. Clear the filters to see everything.</p>
          )}
        </Panel>
      )}
    </div>
  );
}
