"use client";

import { useEffect, useState } from "react";

import { ErrorState, Loading, Panel, PanelHeader, Tag } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmAction } from "@/components/md/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

type Rule = Schemas["OwnerRuleRow"];

function RuleDialog({ repo, rule, onClose }: { repo: string; rule: Rule | "new" | null; onClose: () => void }) {
  const me = useMe();
  const editing = rule && rule !== "new" ? rule : null;
  const [pattern, setPattern] = useState(editing?.pattern ?? "");
  const [owners, setOwners] = useState<string[]>(editing?.owners.map((o) => o.id) ?? []);
  const [override, setOverride] = useState(editing?.override ?? false);
  if (!rule) return null;
  const people = me?.personas?.engineer ?? [];
  const isOverride = editing?.source === "codeowners";
  return (
    <ConfirmAction open onOpenChange={onClose} confirmLabel="Save rule"
      title={isOverride ? "Override " + editing?.pattern : editing ? "Edit owner rule" : "Add owner rule"}
      body="Only MergeDuty rules change. The preview compares paths seen in sample MRs."
      ready={!!pattern.trim() && !!owners.length} inputsKey={JSON.stringify([repo, pattern, owners, override])}
      run={(preview, version) => {
        const body = { repo, pattern, owners, override: isOverride || override, preview, version };
        return editing?.source === "portal"
          ? unwrap(api.PUT("/api/owners/{rule_id}", { params: { path: { rule_id: editing.id } }, body }))
          : unwrap(api.POST("/api/owners", { body }));
      }}>
        <div className="space-y-1.5">
          <Label htmlFor="o-pattern">Path pattern</Label>
          <Input id="o-pattern" className="font-mono" placeholder="modules/billing/**" value={pattern} onChange={(e) => setPattern(e.target.value)} disabled={isOverride} />
          <p className="text-[12px] text-muted-ink">** matches any folders, * one name. Later rules win, as in CODEOWNERS.</p>
        </div>
        <div className="space-y-1.5">
          <span className="font-medium">Owners</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            {people.map((p) => (
              <label key={p.id} className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5 text-[13px]">
                <Checkbox checked={owners.includes(p.id)} onCheckedChange={(v) => setOwners(v ? [...owners, p.id] : owners.filter((x) => x !== p.id))} />
                {p.name}
              </label>
            ))}
          </div>
        </div>
        {!isOverride && !editing ? (
          <label className="flex items-center gap-2 text-[13px]">
            <Checkbox checked={override} onCheckedChange={(v) => setOverride(v === true)} />
            Replace the CODEOWNERS rule with the same pattern
          </label>
        ) : null}
    </ConfirmAction>
  );
}

function PathTester({ repo }: { repo: string }) {
  const [path, setPath] = useState("modules/queues/main.tf");
  const [debounced, setDebounced] = useState(path);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(path), 250);
    return () => clearTimeout(t);
  }, [path]);
  const q = useApiQuery(["owner-test", repo, debounced], () => unwrap(api.GET("/api/owners/test", { params: { query: { repo, path: debounced } } })), {
    enabled: !!debounced.trim(),
  });
  return (
    <Panel>
      <PanelHeader help="owners.test" title="Test a path" />
      <div className="space-y-3 px-5 py-4">
        <Input className="font-mono" value={path} onChange={(e) => setPath(e.target.value)} aria-label="Path to test" placeholder="lobs/billing/prod/queues.tf" />
        {q.data ? (
          q.data.rule ? (
            <div className="text-[13px]">
              <div>
                Owned by <strong>{q.data.owners.map((o) => o.name).join(", ")}</strong>
              </div>
              <div className="mt-1 text-muted-ink">
                Matched <span className="font-mono text-[12px] text-ink">{q.data.rule.pattern}</span> ({q.data.rule.source === "codeowners" ? `CODEOWNERS line ${q.data.rule.line}` : "set in the portal"})
              </div>
              {q.data.also_matched.length ? (
                <div className="mt-1 text-[12px] text-muted-ink">
                  Also matched, but a later rule wins: {q.data.also_matched.map((r) => r.pattern).join(", ")}
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[13px] text-warn">No rule matches this path. Escalations go to the team channel.</p>
          )
        ) : null}
      </div>
    </Panel>
  );
}

/** Owners rules and the path tester; also Manage › Owners. */
export function OwnersPanel() {
  const me = useMe();
  const [repo, setRepo] = useState("messaging");
  const [dialog, setDialog] = useState<Rule | "new" | null>(null);
  const [raw, setRaw] = useState(false);
  const q = useApiQuery(["owners", repo], () => unwrap(api.GET("/api/owners", { params: { query: { repo } } })));
  const [remove, setRemove] = useState<Rule>();
  const edit = can(me, "owners.edit");
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium text-muted-ink">Repository</span>
        <Select value={repo} onValueChange={setRepo}>
          <SelectTrigger className="h-9 w-full bg-panel sm:w-[260px]" aria-label="Repository"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(d?.repos ?? [{ id: "messaging", path: "infra/messaging-terraform" }]).map((r) => <SelectItem key={r.id} value={r.id}>{r.path}</SelectItem>)}
          </SelectContent>
        </Select>
        {edit ? <Button onClick={() => setDialog("new")}>Add rule</Button> : null}
      </div>
      {!d ? (
        <Loading />
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <Panel className="overflow-hidden">
            <PanelHeader help="owners.rules" title="Rules" meta={`· ${d.rules.filter((r) => r.source === "codeowners").length} from CODEOWNERS, ${d.rules.filter((r) => r.source === "portal").length} set here · later rules win`}>
              <Button variant="ghost" size="sm" onClick={() => setRaw((v) => !v)}>{raw ? "Show rules" : "Show the CODEOWNERS file"}</Button>
            </PanelHeader>
            {raw ? (
              <pre className="overflow-x-auto px-5 py-4 font-mono text-[12px] leading-relaxed">{d.codeowners_text}</pre>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] text-muted-ink">
                    <th className="px-5 py-2 font-semibold">Pattern</th>
                    <th className="px-2 py-2 font-semibold">Owners</th>
                    <th className="px-2 py-2 font-semibold">Source</th>
                    <th className="px-5 py-2" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {d.rules.map((r) => (
                    <tr key={r.id} className={cn("border-t border-line-soft", r.overridden && "text-muted-ink")}>
                      <td className={cn("px-5 py-2.5 font-mono text-[12px]", r.overridden && "line-through")}>{r.pattern}</td>
                      <td className="px-2 py-2.5">{r.owners.map((o) => o.name).join(", ")}</td>
                      <td className="px-2 py-2.5">
                        {r.source === "codeowners" ? (
                          <Tag>{r.overridden ? "CODEOWNERS, overridden" : `CODEOWNERS line ${r.line}`}</Tag>
                        ) : (
                          <Tag tone="blue">{r.override ? "Portal override" : "Portal"}{r.updated_by ? ` · ${r.updated_by}` : ""}</Tag>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        {edit && !r.overridden ? (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => setDialog(r)}>{r.source === "codeowners" ? "Override" : "Edit"}</Button>
                            {r.source === "portal" ? (
                              <Button variant="ghost" size="sm" onClick={() => setRemove(r)}>Remove</Button>
                            ) : null}
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          <PathTester repo={repo} />
        </div>
      )}
      {remove && <ConfirmAction open destructive onOpenChange={() => setRemove(undefined)} title={"Remove " + remove.pattern + "?"}
        confirmLabel="Remove rule" body="Compare affected paths from sample MRs before removing this rule."
        run={(preview, version) => unwrap(api.DELETE("/api/owners/{rule_id}", {
          params: { path: { rule_id: remove.id }, query: { preview, version } },
        }))} />}
      {dialog ? <RuleDialog key={dialog === "new" ? "new" : dialog.id} repo={repo} rule={dialog} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
