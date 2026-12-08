"use client";

/**
 * Message templates (T-1..T-4; redesign approved 8 Dec 2026, design canvas "Templates").
 *
 * A message is a stack of parts: "Always" lines and fixed conditions with their "Otherwise". Managers change the
 * words; fields are pills with readable names; the conditions, the field list, the buttons catalogue and every check
 * come from the API. The body string stays the single source: parts are joined back exactly as the API split them.
 */
import { DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, GripVertical, Lock, MoreHorizontal, Plus, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, Why } from "@/components/md/bits";
import { HelpButton } from "@/components/md/help";
import { can, useMe } from "@/components/shell/providers";
import { type FieldDescriber, PillEditor, type PillEditorHandle } from "@/components/templates/pill-editor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { reducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Detail = Schemas["TemplateDetail"];
type Part = Schemas["TemplatePart"];
const CHANNEL_LABEL: Record<string, string> = { slack_dm: "Slack DM", email: "Email", slack_channel: "Team channel" };

const join = (ps: Part[]) => ps.map((p) => p.head + p.text + p.mid + (p.else_text ?? "") + p.tail).join("");

/* ------------------------------------------------------------------ insert a field */

function FieldPicker({
  d,
  open,
  onOpenChange,
  onPick,
  used,
  children,
}: {
  d: Detail;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onPick: (name: string) => void;
  used: Set<string>;
  children: React.ReactNode;
}) {
  const [q, setQ] = useState("");
  const match = (f: Schemas["FieldInfo"]) =>
    !q || `${f.label} ${f.name} ${f.source} ${f.group}`.toLowerCase().includes(q.toLowerCase());
  const mine = d.fields.filter((f) => used.has(f.name) && match(f));
  const rest = d.fields.filter((f) => !used.has(f.name) && match(f));
  const row = (f: Schemas["FieldInfo"]) => (
    <button
      key={f.name}
      type="button"
      onClick={() => {
        onPick(f.name);
        onOpenChange(false);
        setQ("");
      }}
      className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md px-2 py-1.5 text-left hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none"
    >
      <span className="inline-flex h-[22px] items-center rounded-md border border-tint-2 bg-tint px-1.5 text-[12.5px] font-semibold text-navy dark:text-ink">
        {f.label}
      </span>
      <span className="num text-[13px] text-ink">{f.value ?? f.example}</span>
      <span className="ml-auto text-[12px] text-muted-ink">from {f.source}</span>
    </button>
  );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-[min(460px,calc(100vw-32px))] p-2">
        <Input
          type="search"
          autoFocus
          aria-label="Search fields"
          placeholder={`Search ${d.fields.length} fields: name, count, MR…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="mb-2"
        />
        <div className="max-h-[320px] overflow-y-auto">
          {mine.length ? (
            <>
              <div className="px-2 pt-1 pb-0.5 text-[11px] font-bold tracking-[0.06em] text-muted-ink uppercase">Used in this message</div>
              {mine.map(row)}
            </>
          ) : null}
          {rest.length ? (
            <>
              <div className="px-2 pt-2 pb-0.5 text-[11px] font-bold tracking-[0.06em] text-muted-ink uppercase">All fields</div>
              {rest.map(row)}
            </>
          ) : null}
          {!mine.length && !rest.length ? <p className="px-2 py-3 text-[13px] text-muted-ink">No field matches.</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ------------------------------------------------------------------ a part of the message */

function PartCard({
  p,
  active,
  onActivate,
  onChange,
  describe,
  readOnly,
  editorRef,
  elseRef,
  onBrace,
}: {
  p: Part;
  active: boolean;
  onActivate: (slot: "text" | "else") => void;
  onChange: (next: Part) => void;
  describe: FieldDescriber;
  readOnly: boolean;
  editorRef: (h: PillEditorHandle | null) => void;
  elseRef: (h: PillEditorHandle | null) => void;
  onBrace: () => void;
}) {
  const tagCls = (always: boolean) =>
    cn("inline-flex rounded px-1.5 py-0.5 text-[11px] font-bold", always ? "bg-subtle text-ink" : "bg-duty/25 text-ink");
  const always = p.kind === "always";
  return (
    <div
      role="group"
      aria-label={p.tag}
      onClick={() => onActivate("text")}
      className={cn(
        "flex cursor-text flex-col gap-1.5 rounded-[10px] border px-3.5 py-3 transition-colors duration-[var(--md-dur-fast)]",
        active ? "border-action bg-tint/40 shadow-[0_0_0_3px_color-mix(in_oklab,var(--md-blue)_14%,transparent)]" : "border-line bg-panel hover:border-muted-ink/40",
      )}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        <span className={tagCls(always)}>{p.tag}</span>
        {p.repeat ? <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink">One line per MR</span> : null}
        {p.locked ? (
          <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-ink">
            <Lock className="size-2.5" aria-hidden />
            Required fields can&apos;t be removed
          </span>
        ) : null}
      </span>
      <PillEditor
        ref={editorRef}
        label={`${p.tag}: words`}
        value={p.text}
        describe={describe}
        disabled={readOnly}
        onFocus={() => onActivate("text")}
        onBrace={onBrace}
        onChange={(text) => onChange({ ...p, text })}
      />
      {p.else_text != null ? (
        <div className="mt-1 border-t border-dashed border-line pt-2" onClick={(e) => { e.stopPropagation(); onActivate("else"); }}>
          <span className={tagCls(false)}>Otherwise</span>
          <PillEditor
            ref={elseRef}
            label={`${p.tag}, otherwise: words`}
            value={p.else_text}
            describe={describe}
            disabled={readOnly}
            onFocus={() => onActivate("else")}
            onBrace={onBrace}
            onChange={(else_text) => onChange({ ...p, else_text })}
          />
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ buttons */

function ButtonChip({ id, label, onRemove, readOnly }: { id: string; label: string; onRemove: () => void; readOnly: boolean }) {
  const s = useSortable({ id, disabled: readOnly });
  return (
    <span
      ref={s.setNodeRef}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      className={cn(
        "inline-flex min-h-9 items-center gap-0.5 rounded-lg border border-muted-ink/40 bg-panel pr-0.5 pl-1 text-[13px] font-semibold",
        s.isDragging && "z-10 shadow-lg",
      )}
    >
      {!readOnly ? (
        <button type="button" aria-label={`Drag ${label} to reorder`} className="md-hit inline-flex h-8 w-6 cursor-grab items-center justify-center text-muted-ink" {...s.attributes} {...s.listeners}>
          <GripVertical className="size-3.5" aria-hidden />
        </button>
      ) : null}
      <span className="px-1">{label}</span>
      {!readOnly ? (
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="inline-flex size-8 items-center justify-center rounded-md text-muted-ink hover:bg-subtle hover:text-ink">
          <X className="size-3" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}

function ButtonsRow({ d, buttons, setButtons, readOnly }: { d: Detail; buttons: string[]; setButtons: (b: string[]) => void; readOnly: boolean }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor));
  const label = (id: string) => {
    const i = d.buttons.indexOf(id);
    return (i >= 0 ? d.preview_buttons[i] : null) ?? d.actions.find((a) => a.id === id)?.label.replace(/, hand to \{secondary\}/, "") ?? id;
  };
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) {
      setButtons(arrayMove(buttons, buttons.indexOf(String(e.active.id)), buttons.indexOf(String(e.over.id))));
    }
  };
  const free = d.actions.filter((a) => !buttons.includes(a.id));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-[14px] font-bold">Buttons</h3>
      <div className="flex flex-wrap items-center gap-2">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={buttons} strategy={horizontalListSortingStrategy}>
            {buttons.map((b) => (
              <ButtonChip key={b} id={b} label={label(b)} readOnly={readOnly} onRemove={() => setButtons(buttons.filter((x) => x !== b))} />
            ))}
          </SortableContext>
        </DndContext>
        {!readOnly && free.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-dashed border-muted-ink/40 px-3 text-[13px] font-semibold text-ink hover:bg-subtle">
                <Plus className="size-3.5" aria-hidden />
                Add a button
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {free.map((a) => (
                <DropdownMenuItem key={a.id} onSelect={() => setButtons([...buttons, a.id])}>
                  <span className="font-semibold">{a.label.replace(/, hand to \{secondary\}/, "")}</span>
                  <span className="ml-auto pl-4 text-[12px] text-muted-ink">{a.who}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {!buttons.length && readOnly ? <span className="text-[13px] text-muted-ink">No buttons.</span> : null}
      </div>
      <span className="text-[12px] text-muted-ink">Buttons come from a fixed list, so each one does exactly what it says.</span>
    </div>
  );
}

/* ------------------------------------------------------------------ the editor */

function Editor({ d, readOnly }: { d: Detail; readOnly: boolean }) {
  const [parts, setParts] = useState<Part[]>(d.parts);
  const [code, setCode] = useState<string | null>(null); // "Edit as code": the raw body while open
  const [buttons, setButtons] = useState(d.buttons);
  const [channels, setChannels] = useState(d.channels);
  const [note, setNote] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [slot, setSlot] = useState<"text" | "else">("text");
  const [view, setView] = useState<"slack" | "email">("slack");
  const [scenario, setScenario] = useState(0);
  const [picker, setPicker] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [resync, setResync] = useState(false);
  const editors = useRef<Record<string, PillEditorHandle | null>>({});

  const body = code ?? join(parts);
  const key = JSON.stringify({ body, buttons, channels });
  const [debounced, setDebounced] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(key), 250);
    return () => clearTimeout(t);
  }, [key]);
  const checked = useApiQuery(["template-check", d.id, debounced], () =>
    unwrap(api.POST("/api/templates/{tid}/check", { params: { path: { tid: d.id } }, body: { ...JSON.parse(debounced), note: "" } })),
  );
  const live = checked.data && JSON.parse(debounced).body === body ? checked.data : checked.data ?? d;
  // Back from "Edit as code": take the API's split of the new body once it has answered for it.
  useEffect(() => {
    if (resync && checked.data && checked.data.body === body) {
      setParts(checked.data.parts);
      setCode(null);
      setResync(false);
    }
  }, [resync, checked.data, body]);

  const dirty = body !== d.body || JSON.stringify(buttons) !== JSON.stringify(d.buttons) || JSON.stringify(channels) !== JSON.stringify(d.channels);
  const path = { params: { path: { tid: d.id } } };
  const edit = { body, buttons, channels, note };
  const save = useAction(() => unwrap(api.PUT("/api/templates/{tid}", { ...path, body: edit })));
  const test = useAction(() => unwrap(api.POST("/api/templates/{tid}/test", { ...path, body: edit })));
  const reset = useAction(() => unwrap(api.POST("/api/templates/{tid}/reset", path)));
  const discard = () => {
    setParts(d.parts);
    setCode(null);
    setButtons(d.buttons);
    setChannels(d.channels);
    setNote("");
  };

  const byName = useMemo(() => new Map(d.fields.map((f) => [f.name, f])), [d.fields]);
  const describe = useCallback<FieldDescriber>(
    (name) => {
      const f = byName.get(name);
      if (f) return { label: f.label, source: f.source };
      const loop = d.loop_labels[name];
      if (loop) return { label: loop, source: "the list of MRs that need attention" };
      return { label: name, source: "MergeDuty" };
    },
    [byName, d.loop_labels],
  );
  const used = useMemo(() => new Set(Array.from(body.matchAll(/\{\{\s*([\w.]+)/g)).map((m) => m[1])), [body]);
  const visible = parts.filter((p) => p.kind !== "fixed");
  const insertField = (name: string) => {
    if (code != null) {
      setCode(code + `{{ ${name} }}`);
      return;
    }
    const target = active ?? visible.find((p) => !p.locked)?.id ?? visible[0]?.id;
    if (!target) return;
    editors.current[`${target}:${slot}`]?.insertField(name);
  };

  const sc = live.scenarios[Math.min(scenario, live.scenarios.length - 1)];
  const lines = sc ? (view === "slack" ? sc.slack : sc.email) : [];
  const failed = live.checks.filter((c) => !c.ok);
  const limit = live.max_lines ?? 8;
  const toggleChannel = (c: string) => {
    const next = channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c];
    if (next.length) setChannels(next);
  };

  return (
    <section aria-label={d.title} className="flex min-w-0 flex-col rounded-xl border border-line bg-panel">
      {/* Header: what, when, to whom, how */}
      <div className="flex flex-col gap-3 border-b border-line px-6 pt-5 pb-4">
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto flex min-w-0 flex-col gap-1">
            <h2 className="text-[19px] font-bold text-ink">{d.title}</h2>
            <span className="text-[12px] text-muted-ink">{d.meta}</span>
          </div>
          {!readOnly ? (
            <Button variant="outline" size="lg" onClick={() => test.mutate(undefined)} disabled={test.isPending || !live.ok}>
              Send me a test
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="lg" className="w-10 px-0" aria-label="More: history, reset to default">
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!d.versions.length} onSelect={() => setHistory(true)}>
                History{!d.versions.length ? <span className="ml-auto pl-3 text-[12px] text-muted-ink">no saved versions yet</span> : null}
              </DropdownMenuItem>
              {!readOnly ? (
                <DropdownMenuItem disabled={!d.edited || reset.isPending} onSelect={() => reset.mutate(undefined)}>
                  Reset to default{!d.edited ? <span className="ml-auto pl-3 text-[12px] text-muted-ink">already the default</span> : null}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
          <HelpButton id="templates.editor" />
        </div>
        <p className="text-[15px] leading-[2] text-ink">
          Sent{" "}
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="border-b border-dashed border-muted-ink font-semibold text-ink">
                {d.when}
              </span>
            </TooltipTrigger>
            <TooltipContent>{d.when_note}</TooltipContent>
          </Tooltip>{" "}
          to <span className="font-semibold text-ink">{d.who}</span> by{" "}
          {d.allowed_channels.map((c) => {
            const on = channels.includes(c);
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                disabled={readOnly || (on && channels.length === 1)}
                title={on && channels.length === 1 ? "A message needs at least one channel" : undefined}
                onClick={() => toggleChannel(c)}
                className={cn(
                  "mx-0.5 inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 align-middle text-[13px] font-semibold",
                  on ? "border-tint-2 bg-tint text-navy dark:text-ink" : "border-dashed border-muted-ink/40 bg-panel text-muted-ink",
                )}
              >
                {on ? <Check className="size-3" aria-hidden /> : null}
                {CHANNEL_LABEL[c] ?? c}
              </button>
            );
          })}
        </p>
      </div>

      <div className="grid min-w-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Message */}
        <div className="flex min-w-0 flex-col gap-3.5 border-line p-6 lg:border-r">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="mr-auto text-[14px] font-bold">Message</h3>
            {!readOnly ? (
              <>
                <span className="text-[12px] text-muted-ink">
                  Type <kbd className="rounded bg-subtle px-1.5 font-mono">{"{"}</kbd> or
                </span>
                <FieldPicker d={d} open={picker} onOpenChange={setPicker} onPick={insertField} used={used}>
                  <Button variant="outline" aria-expanded={picker}>
                    <Plus className="size-3.5" aria-hidden />
                    Insert a field
                  </Button>
                </FieldPicker>
              </>
            ) : null}
          </div>

          {code != null ? (
            <Textarea
              aria-label="Template code"
              rows={10}
              className="font-mono text-[12.5px] leading-relaxed"
              value={code}
              disabled={readOnly}
              onChange={(e) => setCode(e.target.value)}
            />
          ) : (
            <div className="flex flex-col gap-2">
              {visible.map((p) => (
                <PartCard
                  key={p.id}
                  p={p}
                  active={active === p.id}
                  readOnly={readOnly}
                  describe={describe}
                  onActivate={(s) => {
                    setActive(p.id);
                    setSlot(s);
                  }}
                  onBrace={() => {
                    setActive(p.id);
                    setPicker(true);
                  }}
                  editorRef={(h) => {
                    editors.current[`${p.id}:text`] = h;
                  }}
                  elseRef={(h) => {
                    editors.current[`${p.id}:else`] = h;
                  }}
                  onChange={(next) => setParts(parts.map((x) => (x.id === p.id ? next : x)))}
                />
              ))}
              <span className="text-[12px] leading-normal text-muted-ink">
                Click a part to see it in the preview. The conditions are fixed for each message; you change the words inside them.
              </span>
            </div>
          )}

          <div className="pt-1.5">
            <ButtonsRow d={d} buttons={buttons} setButtons={setButtons} readOnly={readOnly} />
          </div>

          <button
            type="button"
            className="md-hit self-start text-[13px] font-semibold text-action hover:underline"
            onClick={() => {
              if (code == null) setCode(join(parts));
              else setResync(true);
            }}
          >
            {code == null ? "Edit as code (advanced)" : resync ? "Reading the code…" : "Back to the plain view"}
          </button>
        </div>

        {/* Preview */}
        <div className="flex min-w-0 flex-col gap-3 bg-ground/50 p-6">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-[14px] font-bold">Preview</h3>
            <div role="tablist" aria-label="Preview as" className="inline-flex gap-0.5 rounded-lg bg-subtle p-[3px]">
              {(["slack", "email"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={cn("min-h-[30px] rounded-md px-3 text-[12px] font-semibold", view === v ? "bg-panel text-ink shadow-xs" : "text-muted-ink")}
                >
                  {v === "slack" ? "Slack" : "Email"}
                </button>
              ))}
            </div>
            <HelpButton id="templates.preview" />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] font-semibold text-muted-ink">Example day</span>
            <div className="flex flex-wrap gap-1.5">
              {live.scenarios.map((s, i) => (
                <button
                  key={s.label}
                  type="button"
                  aria-pressed={i === scenario}
                  onClick={() => setScenario(i)}
                  className={cn(
                    "min-h-8 rounded-full border px-3 text-[12px] font-semibold",
                    i === scenario ? "border-navy bg-navy text-white dark:border-action dark:bg-action dark:text-on-blue" : "border-muted-ink/40 bg-panel text-ink",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {view === "slack" ? (
            <div className="flex gap-3 rounded-xl border border-line bg-panel p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mergeduty-icon.svg" alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg bg-white p-0.5 ring-1 ring-line" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex items-baseline gap-2">
                  <span className="text-[14px] font-bold">MergeDuty</span>
                  <span className="rounded border border-line px-1 text-[11px] text-muted-ink">APP</span>
                </div>
                <PreviewLines lines={lines} active={active} />
                {live.preview_buttons.length ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {buttons.map((b) => (
                      <span key={b} className="inline-block rounded-md border border-muted-ink/40 px-2.5 py-1 text-[13px] font-semibold">
                        {d.actions.find((a) => a.id === b)?.label.replace(/\{secondary\}/, live.preview_buttons.find((x) => x.startsWith("I'm out"))?.split(" ").pop() ?? "the secondary") ?? b}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-line bg-panel">
              <div className="flex flex-col gap-0.5 border-b border-line px-4 py-3 text-[12px] text-muted-ink">
                <span>
                  <span className="font-semibold text-ink">From</span> MergeDuty
                </span>
                <span>
                  <span className="font-semibold text-ink">Subject</span> {d.subject}
                </span>
              </div>
              <div className="flex flex-col gap-0.5 p-4">
                <PreviewLines lines={lines} active={active} />
                {buttons.length ? (
                  <div className="mt-2.5 flex flex-wrap gap-3.5">
                    {buttons.map((b) => (
                      <span key={b} className="text-[14px] font-semibold text-action underline">
                        {d.actions.find((a) => a.id === b)?.label.replace(/, hand to \{secondary\}/, "") ?? b}
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {sc?.hidden ? <span className="text-[12px] leading-normal text-muted-ink">{sc.hidden}</span> : null}

          {/* The checks, folded into one line */}
          <div
            className={cn(
              "flex flex-col gap-2 rounded-[10px] border px-3 py-2.5",
              failed.length ? "border-bad-line bg-bad-soft text-bad" : "border-good/30 bg-good-soft text-good",
            )}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className={cn("inline-flex size-4 items-center justify-center rounded-full text-white", failed.length ? "bg-bad" : "bg-good")}>
                {failed.length ? <X className="size-2.5" /> : <Check className="size-2.5" />}
              </span>
              <span className="mr-auto text-[13px] font-semibold">
                {failed.length ? `Not ready: ${failed[0].label.toLowerCase()}${failed[0].detail ? ` (${failed[0].detail})` : ""}` : "Ready to send"}
              </span>
              <span className="num text-[12px]">
                {sc ? sc.slack.filter((l) => l.text).length : live.lines_used} of {limit} lines ·{" "}
                {(sc ? sc.chars : live.chars_used).toLocaleString("en-GB")} characters
              </span>
            </div>
            <button type="button" aria-expanded={checksOpen} onClick={() => setChecksOpen(!checksOpen)} className="md-hit self-start text-[12px] font-semibold">
              {checksOpen
                ? "Hide the checks"
                : failed.length
                  ? `${failed.length} of ${live.checks.length} checks fail · show them`
                  : `All ${live.checks.length} checks pass · show them`}
            </button>
            {checksOpen ? (
              <ul className="flex flex-col gap-0.5 text-[12px] leading-normal">
                {live.checks.map((c) => (
                  <li key={c.key} className={cn(!c.ok && "font-semibold")}>
                    {c.ok ? "✓" : "✕"} {c.label}
                    {c.detail ? ` · ${c.detail}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <span className="text-[12px] leading-normal text-muted-ink">
            Example data from today. Names become real Slack mentions; in email the buttons become links.
          </span>
        </div>
      </div>

      {/* The save bar appears only after a change. */}
      {dirty && !readOnly ? (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2.5 rounded-b-xl border-t border-line bg-panel px-6 py-3">
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-duty" />
          <span className="text-[13px] font-semibold">You changed the message</span>
          <Input
            aria-label="What changed"
            placeholder="What changed? (optional, shown in history)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-w-[200px] flex-1"
          />
          <Button variant="ghost" size="lg" onClick={discard}>
            Discard
          </Button>
          <Button size="lg" disabled={!live.ok || save.isPending} onClick={() => save.mutate(undefined)}>
            Save
          </Button>
          {!live.ok ? <Why>Save turns on when every check passes</Why> : null}
        </div>
      ) : null}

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
                  <span>
                    Version {v.n} · {v.author}
                    {v.note ? ` · ${v.note}` : ""}
                  </span>
                  <span>{v.at.slice(0, 16).replace("T", " ")}</span>
                </div>
                <pre className="font-mono text-[11.5px] whitespace-pre-wrap">{v.body}</pre>
                {!readOnly ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="mt-1"
                    onClick={() => {
                      setCode(v.body);
                      setResync(true);
                      setHistory(false);
                    }}
                  >
                    Load into the editor
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function PreviewLines({ lines, active }: { lines: Schemas["TemplateScenarioLine"][]; active: string | null }) {
  if (!lines.length) return <span className="text-[14px] text-bad">Nothing renders on this day. See the checks.</span>;
  return (
    <>
      {lines.map((l, i) => (
        <span
          key={i}
          className={cn(
            "-mx-1 block rounded px-1 text-[14px] leading-relaxed break-words transition-colors duration-[var(--md-dur-fast)]",
            l.text.startsWith("  ") && "pl-5",
            active && l.part === active && "bg-duty/40",
            !l.text && "h-3",
          )}
        >
          {l.text.split(/(`[^`]+`)/g).map((p, j) =>
            p.startsWith("`") ? (
              <code key={j} className="rounded bg-subtle px-1 font-mono text-[12.5px]">
                {p.slice(1, -1)}
              </code>
            ) : (
              <span key={j}>{p}</span>
            ),
          )}
        </span>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ page */

export default function TemplatesPage() {
  const me = useMe();
  const list = useApiQuery(["templates"], () => unwrap(api.GET("/api/templates")));
  const [sel, setSel] = useState("morning_dm_master");
  const editorTop = useRef<HTMLDivElement>(null);
  const pick = (id: string) => {
    setSel(id);
    // Interaction QA: picking from low in the list must show the template's header, not the middle of the page.
    const el = editorTop.current;
    if (el && el.getBoundingClientRect().top < 64) {
      el.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
    }
  };
  const detail = useApiQuery(["template", sel], () => unwrap(api.GET("/api/templates/{tid}", { params: { path: { tid: sel } } })));
  if (list.error) return <ErrorState error={list.error} />;
  const items = list.data ?? [];
  const groups = Array.from(new Set(items.map((t) => t.group)));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Message templates" sub="What MergeDuty sends, when, and to whom. You change the words; MergeDuty fills in the names and numbers." />
      <div className="flex flex-wrap items-start gap-4">
        <Panel className="max-w-[300px] min-w-0 flex-[1_1_250px] p-2">
          <nav aria-label="Templates" className="flex flex-col gap-0.5">
            {groups.map((g) => (
              <div key={g} className="flex flex-col gap-0.5">
                <span className="px-2.5 pt-3 pb-1 text-[11px] font-bold tracking-[0.06em] text-muted-ink uppercase">{g}</span>
                {items
                  .filter((t) => t.group === g)
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-current={sel === t.id ? "page" : undefined}
                      onClick={() => pick(t.id)}
                      className={cn(
                        "flex min-h-12 w-full flex-col justify-center gap-0.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-semibold",
                        sel === t.id ? "bg-tint text-navy dark:text-ink" : "text-ink hover:bg-subtle",
                      )}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span>{t.title}</span>
                        {t.edited ? <span className="rounded bg-duty/25 px-1.5 text-[11px] font-semibold text-ink">Edited</span> : null}
                      </span>
                      <span className="text-[12px] font-medium text-muted-ink">{t.when}</span>
                    </button>
                  ))}
              </div>
            ))}
          </nav>
        </Panel>
        <div ref={editorTop} className="min-w-0 flex-[999_1_720px] scroll-mt-20">
          {detail.error ? (
            <ErrorState error={detail.error} />
          ) : !detail.data ? (
            <Loading rows={3} />
          ) : (
            <Editor key={`${detail.data.id}-${detail.data.versions.length}`} d={detail.data} readOnly={!can(me, "templates.edit")} />
          )}
        </div>
      </div>
    </div>
  );
}
