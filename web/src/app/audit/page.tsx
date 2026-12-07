"use client";

import { HelpButton } from "@/components/md/help";
import { Fragment, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, unwrap, useApiQuery } from "@/lib/api";

function when(iso: string) {
  const m = iso.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/);
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })} ${m[4]}`;
}

function show(v: unknown): string {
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
  );
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Audit log" sub="Every change with who, what, when, before and after. Kept with the data; nothing here can be edited.">
        <Input className="h-9 w-[200px] bg-panel" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the audit log" />
        <Select value={actor} onValueChange={setActor}>
          <SelectTrigger className="h-9 w-[140px] bg-panel" aria-label="Who"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Anyone</SelectItem>
            {(d?.actors ?? []).map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="h-9 w-[190px] bg-panel" aria-label="What"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every change</SelectItem>
            {(d?.actions ?? []).map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
          </SelectContent>
        </Select>
      </PageHeader>
      {!d ? (
        <Loading rows={3} />
      ) : (
        <Panel className="relative overflow-hidden">
          <div className="absolute top-1.5 right-3 z-10"><HelpButton id="audit.log" /></div>
          {d.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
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
                          <span className="font-semibold">{r.actor}</span> <span className="text-[12px] text-muted-ink">{r.role.replace("_", " ")}</span>
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[12px] whitespace-nowrap">{r.action}</td>
                        <td className="px-2 py-2.5">{r.summary}</td>
                        <td className="px-5 py-2.5 text-right">
                          {r.before || r.after ? (
                            <button type="button" className="text-[12px] font-semibold text-action" onClick={() => setOpen(open === r.id ? null : r.id)}>
                              {open === r.id ? "Hide" : "Before and after"}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {open === r.id ? (
                        <tr className="bg-subtle/60">
                          <td colSpan={5} className="px-5 py-3">
                            <dl className="grid gap-1 font-mono text-[12px]">
                              {Array.from(new Set([...Object.keys(r.before ?? {}), ...Object.keys(r.after ?? {})])).map((k) => (
                                <div key={k} className="grid grid-cols-[160px_1fr] gap-3">
                                  <dt className="text-muted-ink">{k}</dt>
                                  <dd className="break-all">
                                    <span className="text-bad line-through">{show(r.before?.[k])}</span> → <span className="text-good">{show(r.after?.[k])}</span>
                                  </dd>
                                </div>
                              ))}
                            </dl>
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
