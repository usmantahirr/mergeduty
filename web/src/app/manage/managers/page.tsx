"use client";

import { useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader, PersonChip, Why } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";

/** Admins add and remove managers (decided 8 Dec). That is all an admin does. */
export default function ManagersPage() {
  const me = useMe();
  const q = useApiQuery(["managers"], () => unwrap(api.GET("/api/managers")));
  const [pick, setPick] = useState("");
  const set = useAction(({ pid, on }: { pid: string; on: boolean }) => unwrap(api.PUT("/api/managers/{pid}", { params: { path: { pid } }, body: { active: on } })));
  const edit = can(me, "managers.edit");
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data) return <Loading rows={2} />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Managers and access"
        sub={edit
          ? "Grant manager access to let someone change the rotation, repositories and rules."
          : "Managers control the rotation, repositories and rules. Create accounts in People and pool."}
      />
      <Panel className="max-w-[720px]">
        <PanelHeader help="managers.list" title="Managers" meta={`· ${q.data.managers.length}`} />
        <ul className="divide-y divide-line-soft">
          {q.data.managers.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
              <PersonChip person={m} variant="master" />
              {q.data.admins.some((a) => a.id === m.id) ? <span className="text-[12px] text-muted-ink">also admin</span> : null}
              {edit ? (
                <Button className="sm:ml-auto" size="sm" variant="outline" disabled={q.data.managers.length === 1} onClick={() => set.mutate({ pid: m.id, on: false })}>
                  Remove as manager
                </Button>
              ) : null}
              {edit && q.data.managers.length === 1 ? (
                <Why>The last manager can&apos;t be removed</Why>
              ) : null}
            </li>
          ))}
        </ul>
        {edit ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            <Select value={pick} onValueChange={setPick}>
              <SelectTrigger className="h-9 w-full sm:w-[240px]" aria-label="Engineer to promote"><SelectValue placeholder="Pick an engineer" /></SelectTrigger>
              <SelectContent>{q.data.candidates.map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}</SelectContent>
            </Select>
            <Button disabled={!pick || set.isPending} onClick={() => set.mutate({ pid: pick, on: true }, { onSuccess: () => setPick("") })}>
              Make manager
            </Button>
            <span className="w-full text-[13px] text-muted-ink">
              MergeDuty sends the new manager a DM and records the change in the audit log.
            </span>
          </div>
        ) : (
          <p className="border-t border-line px-5 py-3 text-[12px] text-muted-ink">Only an admin adds or removes managers.</p>
        )}
      </Panel>
    </div>
  );
}
