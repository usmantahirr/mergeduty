"use client";

/**
 * Message templates (T-1..T-4; redesign approved 8 Dec 2026, design canvas "Templates", second round the same day).
 *
 * Three columns: the list (272 px), the editor, and a sticky preview (about 480 px) that looks like Slack or like an
 * email. A message is a stack of parts: "Always" lines and fixed conditions with their "Otherwise". Managers change
 * the words, drag fields in, and reorder parts and buttons by their handles (keyboard too). The conditions, the
 * fields, the buttons catalogue and every check come from the API; the body string is joined back exactly as the
 * API split it.
 */
import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  Eye,
  GripVertical,
  Hash,
  History,
  Layers,
  Lock,
  Mail,
  MessageSquare,
  MoreHorizontal,
  MousePointerClick,
  Plus,
  RotateCcw,
  User,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ErrorState, Loading, PageHeader, Panel, Why } from "@/components/md/bits";
import { ListGroup, ListItem } from "@/components/md/list";
import { ScrollColumn, useFillHeight, useWorkspace } from "@/components/md/scroll-column";
import { HelpButton } from "@/components/md/help";
import { can, useMe } from "@/components/shell/providers";
import { FIELD_DRAG, type FieldDescriber, PillEditor, type PillEditorHandle, type PillTarget } from "@/components/templates/pill-editor";
import { SwapField } from "@/components/templates/swap-field";
import dynamic from "next/dynamic";

// CodeMirror loads only when "Edit as code" opens, so it stays out of the page chunk.
const CodeEditor = dynamic(() => import("@/components/templates/code-editor"), {
  ssr: false,
  loading: () => <div className="min-h-[220px] rounded-lg border border-line bg-inset" />,
});
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { reducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Detail = Schemas["TemplateDetail"];
type Part = Schemas["TemplatePart"];
const CHANNEL_LABEL: Record<string, string> = { slack_dm: "Slack DM", slack_channel: "Team channel", email: "Email", dashboard: "Dashboard" };
const CHANNEL_ORDER = ["slack_dm", "slack_channel", "email"];

/** The list's anchor icon: by the channel a template is sent on, stacked when it goes out on several. */
function channelIcon(channels: string[]) {
  if (channels.length > 1) return <Layers aria-hidden />;
  if (channels[0] === "slack_channel") return <Hash aria-hidden />;
  if (channels[0] === "email") return <Mail aria-hidden />;
  return <MessageSquare aria-hidden />;
}

const join = (ps: Part[]) => ps.map((p) => p.head + p.text + p.mid + (p.else_text ?? "") + p.tail).join("");

/** A visible part with the blank-line parts after it, so a reorder moves them together. */
type Block = { id: string; parts: Part[]; locked: boolean };

function toBlocks(ps: Part[]): Block[] {
  const out: Block[] = [];
  for (const p of ps) {
    if (p.kind === "fixed" && out.length) out[out.length - 1].parts.push(p);
    else out.push({ id: p.id, parts: [p], locked: p.locked });
  }
  return out;
}

function fromBlocks(bs: Block[]): Part[] {
  // Every block must end on a line break before another block follows it, or two parts would merge.
  return bs.flatMap((b, i) => {
    const ps = [...b.parts];
    const last = ps[ps.length - 1];
    if (i < bs.length - 1 && !(last.head + last.text + last.mid + (last.else_text ?? "") + last.tail).endsWith("\n")) {
      ps[ps.length - 1] = { ...last, tail: last.tail + "\n" };
    }
    return ps;
  });
}

/** Pointer (after 4 px) and keyboard (space to pick up, arrows to move) for every reorder on this page. */
function useReorderSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
}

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
      draggable
      title="Click to insert at the cursor, or drag into the text"
      onDragStart={(e) => {
        e.dataTransfer.setData(FIELD_DRAG, f.name);
        e.dataTransfer.setData("text/plain", `{{ ${f.name} }}`);
        e.dataTransfer.effectAllowed = "copy";
      }}
      onClick={() => {
        onPick(f.name);
        onOpenChange(false);
        setQ("");
      }}
      className="flex w-full cursor-grab items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none active:cursor-grabbing"
    >
      <span className="inline-flex h-[22px] shrink-0 items-center rounded-md border border-tint-2 bg-tint px-1.5 text-[12.5px] font-semibold whitespace-nowrap text-pill-ink">
        {f.label}
      </span>
      <span className="num min-w-0 flex-1 truncate text-[13px] text-ink">{f.value ?? f.example}</span>
      <span className="shrink-0 text-[12px] whitespace-nowrap text-muted-ink">{f.source}</span>
    </button>
  );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" sideOffset={8} className="w-[min(520px,calc(100vw-32px))] p-2">
        <Input
          type="search"
          autoFocus
          aria-label="Search fields"
          placeholder={`Search ${d.fields.length} fields: name, count, MR…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="mb-2"
        />
        <div className="max-h-[340px] overflow-y-auto">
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
  block,
  active,
  onActivate,
  onChange,
  describe,
  readOnly,
  editorRef,
  elseRef,
  onBrace,
  onPill,
}: {
  block: Block;
  active: boolean;
  onActivate: (slot: "text" | "else") => void;
  onChange: (next: Part) => void;
  describe: FieldDescriber;
  readOnly: boolean;
  editorRef: (h: PillEditorHandle | null) => void;
  elseRef: (h: PillEditorHandle | null) => void;
  onBrace: () => void;
  onPill: (t: PillTarget) => void;
}) {
  const p = block.parts[0];
  const sortable = useSortable({ id: block.id, disabled: readOnly || block.locked });
  const tagCls = (always: boolean) =>
    cn("inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold", always ? "bg-subtle text-muted-ink" : "bg-cond text-cond-ink");
  const always = p.kind === "always";
  return (
    <div
      ref={sortable.setNodeRef}
      style={{ transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      role="group"
      aria-label={p.tag}
      onClick={() => onActivate("text")}
      className={cn(
        "t-message relative flex cursor-text flex-col gap-1.5 rounded-[10px] border bg-inset px-3.5 py-3 text-ink transition-colors duration-[var(--md-dur-fast)]",
        active ? "border-action shadow-[0_0_0_3px_color-mix(in_oklab,var(--md-blue)_18%,transparent)]" : "border-line hover:border-muted-ink/40",
        sortable.isDragging && "z-10 shadow-lg",
      )}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        {!readOnly && !block.locked ? (
          <button
            type="button"
            aria-label={`Move the part "${p.tag}"`}
            title="Drag to reorder this part (or press space, then the arrow keys)"
            className="md-hit -ml-1 inline-flex h-[22px] w-[18px] cursor-grab items-center justify-center text-muted-ink active:cursor-grabbing"
            {...sortable.attributes}
            {...sortable.listeners}
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical className="size-3.5" aria-hidden />
          </button>
        ) : null}
        <span className={tagCls(always)}>{p.tag}</span>
        {p.repeat ? <span className="rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-muted-ink">One line per MR</span> : null}
        {p.locked ? (
          <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-[11px] font-semibold text-muted-ink">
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
        onPill={onPill}
        onChange={(text) => onChange({ ...p, text })}
      />
      {p.else_text != null ? (
        <div
          className="mt-1 border-t border-dashed border-line pt-2"
          onClick={(e) => {
            e.stopPropagation();
            onActivate("else");
          }}
        >
          <span className={tagCls(false)}>Otherwise</span>
          <PillEditor
            ref={elseRef}
            label={`${p.tag}, otherwise: words`}
            value={p.else_text}
            describe={describe}
            disabled={readOnly}
            onFocus={() => onActivate("else")}
            onBrace={onBrace}
            onPill={onPill}
            onChange={(else_text) => onChange({ ...p, else_text })}
          />
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ buttons */

function buttonLabel(d: Detail, id: string) {
  const i = d.buttons.indexOf(id);
  return (i >= 0 ? d.preview_buttons[i] : null) ?? d.actions.find((a) => a.id === id)?.label.replace(/, hand to \{secondary\}/, "") ?? id;
}

function ButtonChip({ id, label, onRemove, readOnly }: { id: string; label: string; onRemove: () => void; readOnly: boolean }) {
  const s = useSortable({ id, disabled: readOnly });
  return (
    <span
      ref={s.setNodeRef}
      style={{ transform: CSS.Translate.toString(s.transform), transition: s.transition }}
      className={cn("inline-flex min-h-9 items-center gap-0.5 rounded-lg border border-muted-ink/40 bg-panel pr-0.5 pl-1 text-[13px] font-semibold", s.isDragging && "z-10 shadow-lg")}
    >
      {!readOnly ? (
        <button
          type="button"
          aria-label={`Move the button "${label}"`}
          className="md-hit inline-flex h-8 w-6 cursor-grab items-center justify-center text-muted-ink"
          {...s.attributes}
          {...s.listeners}
        >
          <GripVertical className="size-3.5" aria-hidden />
        </button>
      ) : null}
      <span className="px-1 whitespace-nowrap">{label}</span>
      {!readOnly ? (
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="inline-flex size-8 items-center justify-center rounded-md text-muted-ink hover:bg-subtle hover:text-ink">
          <X className="size-3" aria-hidden />
        </button>
      ) : null}
    </span>
  );
}

function ButtonsRow({ d, buttons, setButtons, readOnly }: { d: Detail; buttons: string[]; setButtons: (b: string[]) => void; readOnly: boolean }) {
  const sensors = useReorderSensors();
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) {
      setButtons(arrayMove(buttons, buttons.indexOf(String(e.active.id)), buttons.indexOf(String(e.over.id))));
    }
  };
  const free = d.actions.filter((a) => !buttons.includes(a.id));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="t-card flex items-center gap-2">
        <MousePointerClick className="size-4 text-muted-ink" aria-hidden />
        Buttons
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements: {
              onDragStart: ({ active }) => `Picked up the button ${buttonLabel(d, String(active.id))}.`,
              onDragOver: ({ over }) => (over ? `Over the position of ${buttonLabel(d, String(over.id))}.` : "Not over a button."),
              onDragEnd: ({ active, over }) => (over ? `Moved ${buttonLabel(d, String(active.id))}. Save to keep it.` : "Dropped where it was."),
              onDragCancel: () => "Move cancelled.",
            },
          }}
        >
          <SortableContext items={buttons} strategy={horizontalListSortingStrategy}>
            {buttons.map((b) => (
              <ButtonChip key={b} id={b} label={buttonLabel(d, b)} readOnly={readOnly} onRemove={() => setButtons(buttons.filter((x) => x !== b))} />
            ))}
          </SortableContext>
        </DndContext>
        {!readOnly && free.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-dashed border-muted-ink/40 px-3 text-[13px] font-semibold text-ink hover:bg-subtle">
                <Plus className="size-3.5" aria-hidden />
                Add button
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {free.map((a) => (
                <MenuItem key={a.id} label={a.label.replace(/, hand to \{secondary\}/, "")} reason={`Who can press it: ${a.who}`} onSelect={() => setButtons([...buttons, a.id])} />
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {!buttons.length && readOnly ? <span className="text-[13px] text-muted-ink">No buttons.</span> : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ preview */

/** A preview line as Slack shows it: mentions on a light blue tint, MR refs as links, `code` as code. */
function Line({ text, slack }: { text: string; slack: boolean }) {
  const parts = text.split(/(`[^`]+`|@[A-Z][\w-]*|![0-9]+)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, j) =>
        p.startsWith("`") ? (
          <code key={j} className="rounded bg-[#F7F7F9] px-1 font-mono text-[12.5px] text-[#E01E5A] dark:bg-white/10">
            {p.slice(1, -1)}
          </code>
        ) : slack && p.startsWith("@") ? (
          <span key={j} className="rounded-[3px] bg-[rgba(29,155,209,.1)] px-0.5 text-[#1264A3] dark:bg-[rgba(29,155,209,.18)] dark:text-[#1D9BD1]">
            {p}
          </span>
        ) : slack && /^![0-9]+$/.test(p) ? (
          <span key={j} className="text-[#1264A3] dark:text-[#1D9BD1]">
            {p}
          </span>
        ) : (
          <span key={j}>{p}</span>
        ),
      )}
    </>
  );
}

function PreviewLines({ lines, active, slack }: { lines: Schemas["TemplateScenarioLine"][]; active: string | null; slack: boolean }) {
  if (!lines.length) return <span className="text-[14px] text-bad">Nothing renders on this day. See the checks.</span>;
  return (
    <>
      {lines.map((l, i) => (
        <span
          key={i}
          className={cn(
            "-mx-1 block rounded px-1 leading-relaxed break-words transition-colors duration-[var(--md-dur-fast)]",
            "t-message",
            l.text.startsWith("  ") && "pl-5",
            active && l.part === active && "bg-[#FFE8A3] dark:bg-duty/30",
            !l.text && "h-3",
          )}
        >
          <Line text={l.text} slack={slack} />
        </span>
      ))}
    </>
  );
}

function SlackPreview({
  d,
  lines,
  active,
  buttons,
  channel,
}: {
  d: Detail;
  lines: Schemas["TemplateScenarioLine"][];
  active: string | null;
  buttons: string[];
  channel: boolean;
}) {
  const time = d.when.match(/\d\d:\d\d/)?.[0] ?? "9:12";
  const webhook = d.slack_mode === "webhook";
  const badge = webhook ? "WORKFLOW" : "APP";
  return (
    <div data-words-skip className="overflow-hidden rounded-[10px] border border-[#DDDDDD] bg-white text-[#1D1C1D] shadow-[0_1px_3px_rgba(0,0,0,.06)] dark:border-[#35373B] dark:bg-[#1A1D21] dark:text-[#D1D2D3]" style={{ fontFamily: "var(--font-lato), 'Helvetica Neue', Arial, sans-serif" }}>
      <div className="flex min-h-12 items-center gap-2 border-b border-[#E8E8E8] px-4 dark:border-white/10">
        {channel ? (
          <>
            <span className="text-[17px] font-black">{d.channel_name.replace(/^#/, "#\u200a")}</span>
            <span className="ml-auto inline-flex items-center gap-1 text-[13px] text-[#616061] dark:text-[#ABABAD]">
              <User className="size-3.5" aria-hidden />
              {d.channel_members}
              <span className="sr-only">members</span>
            </span>
          </>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mergeduty-icon.svg" alt="" className="size-6 rounded-[5px] bg-white p-0.5 ring-1 ring-[#E8E8E8]" />
            <span className="text-[17px] font-black">MergeDuty</span>
            <span className="rounded-[3px] bg-[#E8E8E8] px-1 text-[10px] font-bold text-[#616061] dark:bg-white/15 dark:text-[#ABABAD]">{badge}</span>
          </>
        )}
      </div>
      <div className="flex flex-col pt-3 pb-1.5">
        <div className="mb-1.5 flex items-center px-4">
          <span className="h-px flex-1 bg-[#E8E8E8] dark:bg-white/10" />
          <span className="rounded-3xl border border-[#DDDDDD] bg-white px-3.5 py-0.5 text-[13px] font-bold dark:border-white/15 dark:bg-[#1A1D21]">Today</span>
          <span className="h-px flex-1 bg-[#E8E8E8] dark:bg-white/10" />
        </div>
        <div className="flex gap-2.5 px-5 py-2 hover:bg-[#F8F8F8] dark:hover:bg-white/5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mergeduty-icon.svg" alt="" className="size-9 shrink-0 rounded-md bg-white p-0.5 ring-1 ring-[#E8E8E8]" />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[15px] font-black">MergeDuty</span>
              <span className="rounded-[3px] bg-[#E8E8E8] px-1 text-[10px] font-bold text-[#616061] dark:bg-white/15 dark:text-[#ABABAD]">{badge}</span>
              <span className="text-[12px] text-[#616061] dark:text-[#ABABAD]">{time}</span>
            </div>
            <PreviewLines lines={lines} active={active} slack />
            {buttons.length && webhook ? (
              /* N-13: a workflow can't send buttons, so they go as links that open MergeDuty to confirm. */
              <div className="text-[15px] leading-[22px]">
                {buttons.map((b, i) => (
                  <span key={b}>
                    {i ? " · " : ""}
                    <span className="text-[#1264A3] dark:text-[#1D9BD1]">{buttonLabel(d, b)}</span>
                  </span>
                ))}
              </div>
            ) : buttons.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {buttons.map((b, i) => (
                  <span
                    key={b}
                    className={cn(
                      "inline-block rounded px-3 py-[5px] text-[13px] font-bold",
                      i === 0 ? "border border-[#007A5A] bg-[#007A5A] text-white" : "border border-[rgba(29,28,29,.3)] bg-white text-[#1D1C1D] dark:border-white/30 dark:bg-transparent dark:text-[#D1D2D3]",
                    )}
                  >
                    {buttonLabel(d, b)}
                  </span>
                ))}
              </div>
            ) : null}
            {d.id === "mr_post" && !webhook ? (
              <div className="mt-2 flex items-center gap-2 text-[13px]">
                <span className="inline-flex size-5 items-center justify-center rounded bg-[#E7EEF9] text-[9px] font-bold text-[#003580]">DT</span>
                <span className="font-bold text-[#1264A3] dark:text-[#1D9BD1]">3 replies</span>
                <span className="text-[#616061] dark:text-[#ABABAD]">Last reply today at 9:12</span>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <div aria-hidden className="mx-4 mt-1.5 mb-4 rounded-lg border border-[#BBBBBB] px-3 py-2.5 text-[15px] text-[#696969] dark:border-white/20 dark:text-[#ABABAD]">
        {/* Decorative composer: the placeholder is drawn from data so it adds no words to the page. */}
        <span data-ph={channel ? `Message ${d.channel_name}` : "Message MergeDuty"} className="before:content-[attr(data-ph)]" />
      </div>
    </div>
  );
}

function EmailPreview({ d, lines, active, buttons }: { d: Detail; lines: Schemas["TemplateScenarioLine"][]; active: string | null; buttons: string[] }) {
  return (
    <div data-words-skip className="overflow-hidden rounded-[10px] border border-line bg-panel">
      <div className="flex flex-col gap-1 border-b border-line px-[18px] py-3.5 text-[13px] text-muted-ink">
        <span className="text-[17px] font-bold text-ink">{d.subject}</span>
        <span>
          <span className="font-semibold text-ink">MergeDuty</span> · to {d.recipient}
        </span>
      </div>
      <div className="flex flex-col gap-0.5 p-[18px]">
        <PreviewLines lines={lines} active={active} slack={false} />
        {buttons.length ? (
          <div className="mt-3 flex flex-wrap gap-4">
            {buttons.map((b) => (
              <span key={b} className="text-[14px] font-semibold text-action underline">
                {buttonLabel(d, b)}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Slack off: a team post shows on the dashboard only, as plain text with links. */
function DashboardPreview({ d, lines, active, buttons }: { d: Detail; lines: Schemas["TemplateScenarioLine"][]; active: string | null; buttons: string[] }) {
  return (
    <div data-words-skip className="overflow-hidden rounded-[10px] border border-line bg-panel">
      <div className="flex items-center gap-2 border-b border-line px-[18px] py-3 text-[13px] text-muted-ink">
        <span className="font-semibold text-ink">Team posts</span> · on the dashboard, not sent
      </div>
      <div className="flex flex-col gap-0.5 p-[18px]">
        <PreviewLines lines={lines} active={active} slack={false} />
        {buttons.length ? (
          <div className="mt-3 flex flex-wrap gap-4">
            {buttons.map((b) => (
              <span key={b} className="text-[14px] font-semibold text-action underline">{buttonLabel(d, b)}</span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ the editor */

function Editor({ d, readOnly, ws }: { d: Detail; readOnly: boolean; ws: boolean }) {
  const [parts, setParts] = useState<Part[]>(d.parts);
  const [code, setCode] = useState<string | null>(null); // "Edit as code": the raw body while open
  const [buttons, setButtons] = useState(d.buttons);
  const [channels, setChannels] = useState(d.channels);
  const [note, setNote] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [slot, setSlot] = useState<"text" | "else">("text");
  const [view, setView] = useState<string>(CHANNEL_ORDER.find((c) => d.channels.includes(c)) ?? "slack_dm");
  const [scenario, setScenario] = useState(0);
  const [picker, setPicker] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [history, setHistory] = useState(false);
  const [swap, setSwap] = useState<PillTarget | null>(null);
  const [said, setSaid] = useState("");
  const [resync, setResync] = useState(false);
  const [codeWhy, setCodeWhy] = useState("");
  const [announce, setAnnounce] = useState("");
  const editors = useRef<Record<string, PillEditorHandle | null>>({});
  const sensors = useReorderSensors();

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
  const live = checked.data ?? d;
  // Back from "Edit as code": take the API's split of the new body once it has answered for it.
  useEffect(() => {
    if (resync && checked.data && checked.data.body === body) {
      // Can't be shown as parts while a check fails: say why and stay in code.
      if (!checked.data.ok) {
        setResync(false);
        setCodeWhy(`Fix this first: ${checked.data.checks.find((c) => !c.ok)?.detail || "a check fails"}.`);
        return;
      }
      setCodeWhy("");
      setParts(checked.data.parts);
      setCode(null);
      setResync(false);
    }
  }, [resync, checked.data, body]);
  // The preview tab follows the channels the message is sent on. Slack off (N-15): a DM is previewed as the email it
  // becomes, and a team post as the dashboard card it stays.
  const off = d.slack_mode === "off";
  const tabs = useMemo(() => [...new Set(CHANNEL_ORDER.filter((c) => channels.includes(c)).map((c) => (!off ? c : c === "slack_dm" ? "email" : c === "slack_channel" ? "dashboard" : c)))], [channels, off]);
  useEffect(() => {
    if (!tabs.includes(view)) setView(tabs[0] ?? "slack_dm");
  }, [view, tabs]);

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
  const blocks = toBlocks(parts);
  const tagOf = (id: string) => blocks.find((b) => b.id === id)?.parts[0].tag ?? "part";
  const insertField = (name: string) => {
    if (code != null) {
      setCode(code + `{{ ${name} }}`);
      return;
    }
    const target = active ?? blocks.find((b) => !b.locked)?.id ?? blocks[0]?.id;
    if (target) editors.current[`${target}:${slot}`]?.insertField(name);
  };
  const onPartsDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = blocks.findIndex((b) => b.id === e.active.id);
    const to = blocks.findIndex((b) => b.id === e.over!.id);
    const next = arrayMove(blocks, from, to);
    // Required parts stay where they are: a move that shifts one is refused.
    if (next.some((b, i) => b.locked && blocks[i].id !== b.id)) {
      setAnnounce("Required parts stay in place. The order didn't change.");
      return;
    }
    setParts(fromBlocks(next));
  };

  const sc = live.scenarios[Math.min(scenario, live.scenarios.length - 1)];
  const lines = sc ? (view === "email" || view === "dashboard" ? sc.email : sc.slack) : [];
  const failed = live.checks.filter((c) => !c.ok);
  const limit = live.max_lines ?? 8;
  const toggleChannel = (c: string) => {
    const next = channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c];
    if (next.length) setChannels(next);
  };

  return (
    <>
      {swap ? <SwapField target={swap} fields={d.fields} required={d.required_fields} onClose={() => setSwap(null)} announce={setSaid} /> : null}
      <span role="status" aria-live="polite" className="sr-only">
        {said}
      </span>
      {/* Research 8 Dec: at 1360 px and up the editor is a fixed-height column; its title block and save bar stay
          pinned and only the parts scroll between them. */}
      <section aria-label={d.title} className={cn("flex min-w-0 flex-col rounded-xl border border-line bg-panel", ws ? "min-h-0" : "flex-[2_1_400px]")}>
        {/* Header: what, when, to whom, how */}
        <div className="flex shrink-0 flex-col gap-3 border-b border-line px-6 pt-5 pb-4">
          <div className="flex items-start gap-3">
            <div className="mr-auto flex min-w-0 flex-1 flex-col gap-1">
              <h2 className="text-[19px] font-bold text-ink">{d.title}</h2>
              {/* Text audit rule 2: show the exception only; a never-edited default says nothing. */}
              {d.edited ? <span className="text-[12px] text-muted-ink">{d.meta}</span> : null}
            </div>
            {!readOnly ? (
              <Button variant="outline" size="lg" onClick={() => test.mutate(undefined)} disabled={test.isPending || !live.ok}>
                Send a test
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="lg" className="w-10 px-0" aria-label="More: history, reset to default">
                  <MoreHorizontal className="size-4" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <MenuItem
                  icon={<History className="size-4" />}
                  label="History"
                  reason={d.versions.length ? `${d.versions.length} saved version${d.versions.length === 1 ? "" : "s"}` : "No saved versions yet"}
                  disabled={!d.versions.length}
                  onSelect={() => setHistory(true)}
                />
                {!readOnly ? (
                  <MenuItem
                    icon={<RotateCcw className="size-4" />}
                    label="Reset to default"
                    reason={d.edited ? "Back to the text in the repo; this is a new version" : "Already the default text"}
                    disabled={!d.edited || reset.isPending}
                    onSelect={() => reset.mutate(undefined)}
                  />
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            <HelpButton id="templates.editor" />
          </div>
          <p className="text-[15px] leading-[2] text-ink">
            Sent{" "}
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="border-b border-dashed border-muted-ink font-semibold">
                  {d.when}
                </span>
              </TooltipTrigger>
              <TooltipContent>{d.when_note}</TooltipContent>
            </Tooltip>{" "}
            to <span className="font-semibold">{d.who}</span> by{" "}
            {d.allowed_channels.map((c) => {
              const on = channels.includes(c);
              // Slack off (N-15): Slack channels can't send, so they read as off; the template keeps its choice.
              const slackOff = off && c.startsWith("slack_");
              // ...and a Slack DM goes by email, so Email reads as on even if the template doesn't pick it.
              const viaEmail = off && c === "email" && !on && channels.includes("slack_dm");
              if (viaEmail) {
                return (
                  <span key={c} title="Slack is off, so the DM goes by email" className="mx-0.5 inline-flex min-h-[30px] items-center gap-1 rounded-full border border-tint-2 bg-tint px-2.5 align-middle text-[13px] font-semibold whitespace-nowrap text-pill-ink">
                    <Check className="size-3" aria-hidden />
                    {CHANNEL_LABEL[c]}
                    <span className="sr-only"> (because Slack is off)</span>
                  </span>
                );
              }
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on && !slackOff}
                  disabled={readOnly || slackOff || (on && channels.length === 1)}
                  title={slackOff ? "Slack is off. Turn it on in Settings › Messages and modes" : on && channels.length === 1 ? "A message needs at least one channel" : undefined}
                  onClick={() => toggleChannel(c)}
                  className={cn(
                    "mx-0.5 inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 align-middle text-[13px] font-semibold whitespace-nowrap",
                    slackOff ? "border-dashed border-muted-ink/40 bg-panel text-muted-ink line-through" : on ? "border-tint-2 bg-tint text-pill-ink" : "border-dashed border-muted-ink/40 bg-panel text-muted-ink",
                  )}
                >
                  {on && !slackOff ? <Check className="size-3" aria-hidden /> : null}
                  {CHANNEL_LABEL[c] ?? c}
                  {slackOff ? <span className="sr-only"> (Slack is off)</span> : null}
                </button>
              );
            })}
          </p>
        </div>

        <ScrollColumn active={ws} label="Message parts">
        {/* Message */}
        <div className="flex min-w-0 flex-col gap-6 p-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="t-card mr-auto flex items-center gap-2">
              <MessageSquare className="size-4 text-muted-ink" aria-hidden />
              Message
            </h3>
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
            <CodeEditor label="Template code" value={code} onChange={setCode} fields={d.fields} failed={live.checks.filter((c) => !c.ok)} readOnly={readOnly} />
          ) : (
            <div className="flex flex-col gap-2">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={onPartsDragEnd}
                accessibility={{
                  announcements: {
                    onDragStart: ({ active: a }) => `Picked up the part "${tagOf(String(a.id))}". Use the arrow keys to move it, space to drop it.`,
                    onDragOver: ({ active: a, over }) => (over ? `"${tagOf(String(a.id))}" is over "${tagOf(String(over.id))}".` : "Not over a part."),
                    onDragEnd: ({ active: a, over }) => (over ? `Moved "${tagOf(String(a.id))}". It keeps its condition. Save to keep the new order.` : "Dropped where it was."),
                    onDragCancel: () => "Move cancelled.",
                  },
                }}
              >
                <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
                  {blocks.map((b) => (
                    <PartCard
                      key={b.id}
                      block={b}
                      active={active === b.id}
                      readOnly={readOnly}
                      describe={describe}
                      onActivate={(s) => {
                        setActive(b.id);
                        setSlot(s);
                      }}
                      onBrace={() => {
                        setActive(b.id);
                        setPicker(true);
                      }}
                      onPill={(t) => {
                        setActive(b.id);
                        setSwap(t);
                      }}
                      editorRef={(h) => {
                        editors.current[`${b.id}:text`] = h;
                      }}
                      elseRef={(h) => {
                        editors.current[`${b.id}:else`] = h;
                      }}
                      onChange={(next) => setParts(parts.map((x) => (x.id === b.id ? next : x)))}
                    />
                  ))}
                </SortableContext>
              </DndContext>
              <span aria-live="polite" className="sr-only">
                {announce}
              </span>
            </div>
          )}

          <div>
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
            {code == null ? "Edit as code" : resync ? "Reading the code…" : "Back to the plain view"}
          </button>
          {code != null && codeWhy ? <Why>{codeWhy}</Why> : null}
        </div>

        </ScrollColumn>

        {/* The save bar appears only after a change. */}
        {dirty && !readOnly ? (
          <div className={cn("bottom-0 mt-auto flex shrink-0 flex-wrap items-center gap-2.5 rounded-b-xl border-t border-line bg-panel px-6 py-3", !ws && "sticky")}>
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-duty" />
            <span className="text-[13px] font-semibold">You changed the message</span>
            <Input aria-label="What changed" placeholder="What changed? (optional, shown in history)" value={note} onChange={(e) => setNote(e.target.value)} className="min-w-[200px] flex-1" />
            <Button variant="ghost" size="lg" onClick={discard}>
              Discard
            </Button>
            <Button size="lg" disabled={!live.ok || save.isPending} onClick={() => save.mutate(undefined)}>
              Save
            </Button>
            {!live.ok ? <Why>Save turns on when every check passes</Why> : null}
          </div>
        ) : null}
      </section>

      {/* Preview: sticky beside the editor; wraps below it on narrow screens. */}
      <aside
        aria-label="Preview"
        className={cn("flex flex-col gap-2.5", ws ? "min-h-0 min-w-0" : "max-w-[480px] min-w-[340px] flex-[1_1_400px] self-start lg:sticky lg:top-[73px]")}
      >
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="t-card flex items-center gap-2">
            <Eye className="size-4 text-muted-ink" aria-hidden />
            Preview
          </h3>
          <div role="tablist" aria-label="Preview as" className="inline-flex gap-0.5 rounded-lg bg-subtle p-[3px]">
            {tabs.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={view === c}
                onClick={() => setView(c)}
                className={cn("min-h-[30px] rounded-md px-3 text-[12px] font-semibold whitespace-nowrap", view === c ? "bg-panel text-ink shadow-xs" : "text-muted-ink")}
              >
                {CHANNEL_LABEL[c]}
              </button>
            ))}
          </div>
          <span className="ml-auto" title={`As ${view === "slack_channel" ? d.channel_name : d.recipient} sees it`}>
            <HelpButton id="templates.preview" />
          </span>
        </div>
        <div role="group" aria-label="Example day" className="flex flex-wrap items-center gap-1.5">
          {live.scenarios.map((s, i) => (
            <button
              key={s.label}
              type="button"
              aria-pressed={i === scenario}
              onClick={() => setScenario(i)}
              className={cn(
                "min-h-8 rounded-full border px-3 text-[12px] font-semibold whitespace-nowrap",
                i === scenario ? "border-navy bg-navy text-white dark:border-action dark:bg-action dark:text-on-action" : "border-muted-ink/40 bg-panel text-ink",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>

        <ScrollColumn active={ws} label="Preview" className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-2.5">
        {view === "email" ? (
          <EmailPreview d={d} lines={lines} active={active} buttons={buttons} />
        ) : view === "dashboard" ? (
          <DashboardPreview d={d} lines={lines} active={active} buttons={buttons} />
        ) : (
          <SlackPreview d={d} lines={lines} active={active} buttons={buttons} channel={view === "slack_channel"} />
        )}

        {sc?.hidden ? <span className="px-0.5 text-[12px] leading-normal text-muted-ink">{sc.hidden}</span> : null}
        {d.mode_note && !off && view !== "email" ? <span className="px-0.5 text-[12px] leading-normal text-muted-ink">{d.mode_note}</span> : null}

        {/* The checks, folded into one line */}
        <div className={cn("flex flex-col gap-1.5 rounded-[10px] border px-3 py-2.5", failed.length ? "border-bad-line bg-bad-soft text-bad" : "border-good/30 bg-good-soft text-good")}>
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden className={cn("inline-flex size-4 items-center justify-center rounded-full text-white", failed.length ? "bg-bad" : "bg-good")}>
              {failed.length ? <X className="size-2.5" /> : <Check className="size-2.5" />}
            </span>
            <span className="mr-auto text-[13px] font-semibold">
              {failed.length ? `Not ready: ${failed[0].detail || failed[0].label.toLowerCase()}` : "Ready to send"}
            </span>
            <span className="num text-[12px]" title={`${(sc ? sc.chars : live.chars_used).toLocaleString("en-GB")} characters`}>
              {sc ? sc.slack.filter((l) => l.text).length : live.lines_used}/{limit} lines
            </span>
          </div>
          <button type="button" aria-expanded={checksOpen} onClick={() => setChecksOpen(!checksOpen)} className="md-hit self-start text-[12px] font-semibold">
            {checksOpen ? "Hide checks" : failed.length ? `${failed.length} of ${live.checks.length} checks fail` : `${live.checks.length} checks pass`}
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
        </div>
        </ScrollColumn>
      </aside>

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
    </>
  );
}

/* ------------------------------------------------------------------ page */

export default function TemplatesPage() {
  const me = useMe();
  const list = useApiQuery(["templates"], () => unwrap(api.GET("/api/templates")));
  const [sel, setSel] = useState("morning_dm_master");
  const editorTop = useRef<HTMLDivElement>(null);
  const ws = useWorkspace();
  const height = useFillHeight(editorTop, ws, 48); // 48: the shell's bottom padding
  const pick = (id: string) => {
    setSel(id);
    if (ws) return;
    // Picking from low in the list shows the template's header, not the middle of the page.
    const el = editorTop.current;
    if (el && el.getBoundingClientRect().top < 64) el.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  };
  const detail = useApiQuery(["template", sel], () => unwrap(api.GET("/api/templates/{tid}", { params: { path: { tid: sel } } })));
  const loaded = !!list.data;
  useEffect(() => {
    // Keep the selected template in view inside the list column, on load and when the selection changes.
    if (ws && loaded) document.querySelector('nav[aria-label="Templates"] [aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [ws, loaded, sel]);
  if (list.error) return <ErrorState error={list.error} />;
  const items = list.data ?? [];
  const groups = Array.from(new Set(items.map((t) => t.group)));
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Message templates" />
      {/* Research 8 Dec: at 1360 px and up an app-style workspace: list 248, editor the rest, preview 400; the page
          doesn't scroll, each column does. Below that, the normal stacked page. */}
      <div
        ref={editorTop}
        className={ws ? "grid grid-cols-[248px_minmax(0,1fr)_400px] gap-4" : "flex scroll-mt-20 flex-wrap items-start gap-4"}
        style={ws && height ? { height } : undefined}
      >
        <Panel className={ws ? "flex min-h-0 min-w-0 flex-col p-1.5" : "min-w-0 flex-[0_0_272px] p-1.5 max-md:flex-[1_1_100%]"}>
          <ScrollColumn active={ws} label="Template list">
          <nav aria-label="Templates" className="flex flex-col">
            {groups.map((g) => (
              <ListGroup key={g} label={<span title={g}>{g.replace(/ \(.*\)$/, "")}</span>}>
                {items
                  .filter((t) => t.group === g)
                  .map((t) => (
                    <ListItem
                      key={t.id}
                      icon={channelIcon(t.channels)}
                      title={t.title}
                      sub={t.when}
                      selected={sel === t.id}
                      onClick={() => pick(t.id)}
                      badge={t.edited ? <span className="rounded bg-cond px-1.5 py-0.5 text-[11px] font-semibold text-cond-ink">Edited</span> : null}
                    />
                  ))}
              </ListGroup>
            ))}
          </nav>
          </ScrollColumn>
        </Panel>
        {detail.error ? (
          <div className="min-w-0 flex-1">
            <ErrorState error={detail.error} />
          </div>
        ) : !detail.data ? (
          <div className="min-w-0 flex-1">
            <Loading rows={3} />
          </div>
        ) : (
          <Editor key={`${detail.data.id}-${detail.data.versions.length}`} d={detail.data} readOnly={!can(me, "templates.edit")} ws={ws} />
        )}
      </div>
    </div>
  );
}
