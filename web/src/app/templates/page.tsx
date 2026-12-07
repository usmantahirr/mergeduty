"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, PanelHeader, Why } from "@/components/md/bits";
import { can, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConditionSwitches, PillEditor, type PillEditorHandle } from "@/components/templates/pill-editor";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";
import { HelpButton } from "@/components/md/help";

type Detail = Schemas["TemplateDetail"];
const CHANNEL_LABEL: Record<string, string> = { slack_dm: "Slack DM", slack_channel: "Team channel", email: "Email" };

function Editor({ d, readOnly }: { d: Detail; readOnly: boolean }) {
  const [body, setBody] = useState(d.body);
  const [buttons, setButtons] = useState(d.buttons);
  const [channels, setChannels] = useState(d.channels);
  const [note, setNote] = useState("");
  const [history, setHistory] = useState(false);
  const [mode, setMode] = useState<"slack" | "email">("slack");
  const [allFields, setAllFields] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const pills = useRef<PillEditorHandle>(null);
  const [advanced, setAdvanced] = useState(false);
  const edit = { body, buttons, channels, note };
  const key = JSON.stringify({ body, buttons, channels });
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 250);
    return () => clearTimeout(t);
  }, [key]);
  const checked = useApiQuery(["template-check", d.id, debounced], () =>
    unwrap(api.POST("/api/templates/{tid}/check", { params: { path: { tid: d.id } }, body: { ...JSON.parse(debounced), note: "" } })),
  );
  const live = checked.data ?? d;
  const dirty = body !== d.body || JSON.stringify(buttons) !== JSON.stringify(d.buttons) || JSON.stringify(channels) !== JSON.stringify(d.channels);
  const path = { params: { path: { tid: d.id } } };
  const save = useAction(() => unwrap(api.PUT("/api/templates/{tid}", { ...path, body: edit })));
  const test = useAction(() => unwrap(api.POST("/api/templates/{tid}/test", { ...path, body: edit })));
  const reset = useAction(() => unwrap(api.POST("/api/templates/{tid}/reset", path)));

  const used = useMemo(() => new Set(Array.from(d.default_body.matchAll(/\{\{\s*([\w.]+)/g)).map((m) => m[1])), [d.default_body]);
  const fields = allFields ? d.fields : d.fields.filter((f) => [...used].some((u) => f.name === u || f.name.startsWith(u + ".") || u.startsWith(f.name)));
  const insert = (name: string) => {
    if (!advanced) return pills.current?.insertField(name);
    const el = ta.current;
    const tag = `{{ ${name} }}`;
    if (!el) return setBody(body + tag);
    const [a, b] = [el.selectionStart, el.selectionEnd];
    setBody(body.slice(0, a) + tag + body.slice(b));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + tag.length, a + tag.length);
    });
  };
  const preview = mode === "slack" ? live.preview_slack : live.preview_email;
  return (
    <>
      <Panel className="min-w-0">
        <PanelHeader help="templates.editor" title={d.title} meta={`${d.edited ? `edited, version ${d.versions.length}` : "default"}${d.locked ? " · locked fields" : ""}`} />
        <div className="flex flex-col gap-4 p-5">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="tpl-body" className="text-[13px] font-semibold">Message</label>
            <label className="flex items-center gap-2 text-[12px] text-muted-ink">
              Advanced: edit code
              <Switch checked={advanced} onCheckedChange={setAdvanced} aria-label="Edit the template code" />
            </label>
          </div>
          {advanced ? (
            <Textarea id="tpl-body" ref={ta} rows={8} className="font-mono text-[12.5px] leading-relaxed" value={body} disabled={readOnly} onChange={(e) => setBody(e.target.value)} />
          ) : (
            <PillEditor ref={pills} value={body} onChange={setBody} disabled={readOnly} />
          )}
        </div>
        {!advanced ? <ConditionSwitches body={body} fields={d.fields} onChange={setBody} disabled={readOnly} /> : null}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] font-semibold">Insert a field <span className="font-normal text-muted-ink">· where its data comes from</span></span>
            <button type="button" className="text-[12px] font-semibold text-action" onClick={() => setAllFields((v) => !v)}>
              {allFields ? "Fields for this message" : `All ${d.fields.length} fields`}
            </button>
          </div>
          <div className="flex max-h-[180px] flex-wrap gap-1.5 overflow-y-auto">
            {fields.map((f) => (
              <Tooltip key={f.name}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => insert(f.name)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-subtle px-2 text-[12px] hover:border-action disabled:opacity-60"
                  >
                    <span className="font-mono">{f.name}</span>
                    <span className="text-muted-ink">{f.source}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-[260px]">
                  {f.nullable ? "Can be empty: wrap it in {% if %} or | default. " : "Always set. "}
                  Example: {f.example}. {f.note}
                </TooltipContent>
              </Tooltip>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="text-[13px] font-semibold">Buttons under the message</span>
          <div className="flex flex-wrap gap-1.5">
            {d.actions.map((a) => (
              <label key={a.id} className="inline-flex h-8 items-center gap-2 rounded-md border border-line px-2.5 text-[13px]" title={`Who may press: ${a.who}`}>
                <Checkbox disabled={readOnly} checked={buttons.includes(a.id)} onCheckedChange={(v) => setButtons(v ? [...buttons, a.id] : buttons.filter((b) => b !== a.id))} />
                {a.label.replace("{secondary}", "…")}
              </label>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[13px]">
          <span className="font-semibold">Send as</span>
          {Object.entries(CHANNEL_LABEL).map(([k, label]) => (
            <label key={k} className="inline-flex items-center gap-2">
              <Checkbox disabled={readOnly} checked={channels.includes(k)} onCheckedChange={(v) => setChannels(v ? [...channels, k] : channels.filter((c) => c !== k))} />
              {label}
            </label>
          ))}
        </div>
        <div className="rounded-md bg-subtle px-3 py-2.5 text-[12.5px] leading-relaxed" aria-live="polite">
          <div className="mb-1 font-semibold">Check before saving</div>
          {live.checks.map((c) => (
            <div key={c.key} className="flex gap-2">
              <span className={cn("w-4 font-bold", c.ok ? "text-good" : "text-bad")}>{c.ok ? "✓" : "✕"}</span>
              <span>
                {c.label}
                {c.detail ? <span className={c.ok ? "text-muted-ink" : "text-bad"}> · {c.detail}</span> : null}
              </span>
            </div>
          ))}
        </div>
        {!readOnly ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-9 w-[220px]" placeholder="What changed (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button disabled={!dirty || !live.ok || save.isPending} onClick={() => save.mutate(undefined)}>Save</Button>
            <Button variant="outline" disabled={!live.ok || test.isPending} onClick={() => test.mutate(undefined)}>Send a test to me</Button>
            <Button variant="outline" disabled={!d.versions.length} onClick={() => setHistory(true)}>History</Button>
            <Button variant="ghost" disabled={!d.edited || reset.isPending} onClick={() => reset.mutate(undefined)}>Reset to default</Button>
            <Why>
              {[
                !live.ok ? "Save is off until every check passes" : !dirty ? "Save turns on after a change" : null,
                !d.versions.length ? "no saved versions yet" : null,
                !d.edited ? "already the default text" : null,
              ]
                .filter(Boolean)
                .join("; ")
                .replace(/^./, (c) => c.toUpperCase()) || null}
            </Why>
          </div>
        ) : (
          <p className="text-[12px] text-muted-ink">Managers edit templates.</p>
        )}
        </div>
      </Panel>

      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold text-muted-ink">Preview with today&apos;s data</span>
          <div className="ml-auto mr-2 flex rounded-md border border-line p-0.5 text-[12px] font-semibold">
            {(["slack", "email"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={cn("rounded px-2.5 py-1", mode === m ? "bg-tint text-navy dark:text-ink" : "text-muted-ink")}>
                {m === "slack" ? "Chat" : "Email"}
              </button>
            ))}
          </div>
          <HelpButton id="templates.preview" />
        </div>
        <Panel className="flex gap-3 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mergeduty-icon.svg" alt="" width={36} height={36} className="size-9 shrink-0 rounded-md bg-white p-0.5 ring-1 ring-line" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-[14px] font-bold">MergeDuty</span>
              <span className="rounded-sm border border-line px-1 text-[10px] font-semibold text-muted-ink">APP</span>
            </div>
            <div className="mt-1 space-y-0.5 text-[14px] leading-relaxed">
              {preview.length ? (
                preview.map((l, i) => (
                  <div key={i} className={cn("break-words", l.startsWith("  ") && "pl-4")}>
                    {l.split(/(`[^`]+`)/g).map((p, j) => (p.startsWith("`") ? <code key={j} className="rounded bg-subtle px-1 font-mono text-[12.5px]">{p.slice(1, -1)}</code> : <span key={j}>{p}</span>))}
                  </div>
                ))
              ) : (
                <span className="text-bad">Nothing renders yet. See the checks.</span>
              )}
            </div>
            {mode === "slack" && live.preview_buttons.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {live.preview_buttons.map((b) => (
                  <span key={b} className="inline-flex h-8 items-center rounded-md border border-line px-3 text-[13px] font-semibold">{b}</span>
                ))}
              </div>
            ) : null}
          </div>
        </Panel>
        <p className="text-[12px] leading-relaxed text-muted-ink">
          Shown as the recipient would see it today. In email, mentions become names and buttons become links.
        </p>
      </div>

      <Dialog open={history} onOpenChange={setHistory}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>History · {d.title}</DialogTitle>
            <DialogDescription>Every save is a version. Reset to default returns to the text in the repo.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[380px] space-y-3 overflow-y-auto">
            {d.versions.map((v) => (
              <li key={v.n} className="rounded-md border border-line p-3">
                <div className="num mb-1 flex justify-between text-[12px] text-muted-ink">
                  <span>Version {v.n} · {v.author}{v.note ? ` · ${v.note}` : ""}</span>
                  <span>{v.at.slice(0, 16).replace("T", " ")}</span>
                </div>
                <pre className="font-mono text-[11.5px] whitespace-pre-wrap">{v.body}</pre>
                {!readOnly ? <Button size="sm" variant="ghost" className="mt-1" onClick={() => { setBody(v.body); setHistory(false); }}>Load into the editor</Button> : null}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function TemplatesPage() {
  const me = useMe();
  const list = useApiQuery(["templates"], () => unwrap(api.GET("/api/templates")));
  const [sel, setSel] = useState("morning_dm_master");
  const detail = useApiQuery(["template", sel], () => unwrap(api.GET("/api/templates/{tid}", { params: { path: { tid: sel } } })));
  if (list.error) return <ErrorState error={list.error} />;
  const groups = Array.from(new Set((list.data ?? []).map((t) => t.group)));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Message templates" sub="What MergeDuty says in Slack and email. Managers edit the words; fields and buttons come from fixed lists, every save is versioned, and nothing saves until all checks pass." />
      <div className="grid items-start gap-5 xl:grid-cols-[240px_minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel>
          <PanelHeader help="templates.list" title="Templates" meta={`${(list.data ?? []).length}`} />
          <nav aria-label="Templates" className="flex flex-col gap-0.5 p-2">
            {groups.map((g) => (
              <div key={g}>
                <div className="px-2.5 pt-2.5 pb-1 text-[11px] font-bold tracking-[0.06em] text-muted-ink uppercase">{g}</div>
                {(list.data ?? []).filter((t) => t.group === g).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSel(t.id)}
                    className={cn("flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left", sel === t.id ? "bg-tint" : "hover:bg-subtle")}
                  >
                    <span className={cn("text-[13px]", sel === t.id ? "font-semibold text-navy dark:text-ink" : "text-ink")}>{t.title}</span>
                    <span className="text-[11px] text-muted-ink">
                      {t.channels.map((c) => CHANNEL_LABEL[c]).join(" · ")}
                      {t.edited ? " · edited" : ""}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </Panel>
        {detail.error ? <ErrorState error={detail.error} /> : !detail.data ? <Loading rows={2} /> : <Editor key={`${detail.data.id}-${detail.data.versions.length}`} d={detail.data} readOnly={!can(me, "templates.edit")} />}
      </div>
    </div>
  );
}
