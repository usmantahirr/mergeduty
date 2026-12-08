"use client";

/**
 * The words of one template part, edited as text with field pills (Templates redesign, 8 Dec 2026).
 *
 * Fields show readable names ("Oldest MR wait") with their source as a tooltip; the dotted paths only appear in
 * "Edit as code". List tags (`{% for %}`) and any inline condition tags are kept as non-editable spans, so typing
 * can't break them. Presentation only: the raw text round-trips unchanged and the API validates every save.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export type FieldDescriber = (name: string) => { label: string; source: string };

const TOKEN = /(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})/g;
const PILL =
  "inline-flex items-center rounded-md border px-1.5 mx-0.5 h-[22px] text-[12.5px] font-semibold align-baseline select-none";

type Kind = "field" | "hidden" | "cond";

function describeToken(token: string, describe: FieldDescriber): { text: string; kind: Kind; title: string } {
  const raw = token.trim(); // a hidden tag may carry the line break it absorbed
  const v = raw.match(/^\{\{\s*([\w.]+)\s*(?:\|\s*default\(\s*["']?([^"')]*)["']?\s*\))?[^}]*\}\}$/);
  if (v) {
    const d = describe(v[1]);
    // Text audit: the pill shows the field; its fallback is on hover with the source.
    const fallback = v[2] !== undefined ? `. If empty: “${v[2]}”` : "";
    return { text: d.label, kind: "field", title: `From ${d.source}${fallback}` };
  }
  const b = raw.match(/^\{%-?\s*(\w+)\s*(.*?)\s*-?%\}$/);
  const tag = b?.[1] ?? "";
  // Lists repeat their line per item; their tags are invisible (the part says "One line per MR").
  if (tag === "for" || tag === "endfor") return { text: "", kind: "hidden", title: "" };
  // A condition in the middle of a line (only possible through code): shown small, not editable.
  if (tag === "if") {
    const name = (b?.[2] ?? "").split(/\s/)[0];
    return { text: `only if ${describe(name).label.toLowerCase()}`, kind: "cond", title: raw };
  }
  if (tag === "elif") return { text: "or if", kind: "cond", title: raw };
  if (tag === "else") return { text: "otherwise", kind: "cond", title: raw };
  if (tag === "endif") return { text: "end", kind: "cond", title: raw };
  return { text: raw, kind: "cond", title: raw };
}

function pillEl(raw: string, describe: FieldDescriber): HTMLSpanElement {
  const { text, kind, title } = describeToken(raw, describe);
  const s = document.createElement("span");
  s.contentEditable = "false";
  s.dataset.raw = raw;
  if (kind === "hidden") {
    s.className = "hidden";
    return s;
  }
  s.className =
    kind === "field"
      ? `${PILL} border-tint-2 bg-tint text-pill-ink`
      : `${PILL} border-line bg-subtle font-medium text-muted-ink`;
  s.textContent = text;
  s.title = title;
  if (kind === "field") {
    // Research 8 Dec: a field pill is a button that opens "Swap for" (click, Enter or Space).
    s.tabIndex = 0;
    s.setAttribute("role", "button");
    s.setAttribute("aria-haspopup", "listbox");
    s.setAttribute("aria-label", `${text}: swap or change this field`);
    s.dataset.field = raw.match(/\{\{\s*([\w.]+)/)?.[1] ?? "";
    s.className += " cursor-pointer hover:border-action focus-visible:outline-2 focus-visible:outline-action";
  }
  return s;
}

/** What a click on a field pill hands to the editor: the pill, its tag, and a way to swap or remove it. */
export type PillTarget = { el: HTMLElement; raw: string; name: string; replace: (raw: string | null) => HTMLElement | null };

/** A hidden tag alone on its line takes its line break with it, so the editor has no empty lines. */
function absorbLines(parts: string[], describe: FieldDescriber): string[] {
  const out = [...parts];
  for (let i = 0; i < out.length; i++) {
    if (!/^\{%/.test(out[i]) || describeToken(out[i], describe).kind !== "hidden") continue;
    const prev = i === 0 ? "\n" : out[i - 1];
    const next = out[i + 1] ?? "";
    if (/^\{[{%]/.test(prev) || /^\{[{%]/.test(next)) continue;
    const m = next.match(/^[ \t]*\n/);
    if ((i === 0 || /\n[ \t]*$/.test(prev)) && m) {
      out[i] += m[0];
      out[i + 1] = next.slice(m[0].length);
    } else if (!next && i > 0 && prev.endsWith("\n")) {
      // The last tag of the words (e.g. the end of a list) takes the line break before it instead.
      out[i - 1] = prev.slice(0, -1);
      out[i] = "\n" + out[i];
    }
  }
  return out.filter(Boolean);
}

function build(root: HTMLElement, text: string, describe: FieldDescriber) {
  root.replaceChildren();
  let glue: HTMLSpanElement | null = null;
  for (const part of absorbLines(text.split(TOKEN).filter(Boolean), describe)) {
    if (/^\s*\{[{%]/.test(part)) {
      // Research 8 Dec: a field pill and the punctuation right after it never wrap apart (no orphan ")." line).
      glue = document.createElement("span");
      glue.dataset.glue = "1";
      glue.className = "whitespace-nowrap";
      glue.appendChild(pillEl(part, describe));
      root.appendChild(glue);
      continue;
    }
    const punct = glue ? part.match(/^[).,;:!?”'"]+/)?.[0] : undefined;
    if (glue && punct) {
      glue.appendChild(document.createTextNode(punct));
      if (part.length > punct.length) root.appendChild(document.createTextNode(part.slice(punct.length)));
    } else root.appendChild(document.createTextNode(part));
    glue = null;
  }
}

function serialize(node: Node): string {
  let out = "";
  node.childNodes.forEach((c) => {
    if (c.nodeType === Node.TEXT_NODE) out += c.textContent ?? "";
    else if (c instanceof HTMLElement && c.dataset.raw) out += c.dataset.raw;
    else if (c instanceof HTMLBRElement) out += "\n";
    else if (c instanceof HTMLElement && c.dataset.glue) out += serialize(c);
    else if (c instanceof HTMLElement) out += (out && !out.endsWith("\n") ? "\n" : "") + serialize(c);
  });
  return out;
}

export type PillEditorHandle = { insertField: (name: string) => void; focus: () => void };

export function fallbackOf(raw: string): string | null {
  const m = raw.match(/\|\s*default\(\s*["']?([^"')]*)["']?\s*\)/);
  return m ? m[1] : null;
}

/** `{{ name }}` or `{{ name | default("x") }}` */
export function fieldTag(name: string, fallback: string | null): string {
  return fallback ? `{{ ${name} | default("${fallback.replace(/"/g, "'")}") }}` : `{{ ${name} }}`;
}

/** The drag type for a field dragged from "Insert a field" (design round 8 Dec). */
export const FIELD_DRAG = "application/x-mergeduty-field";

function rangeAt(x: number, y: number): Range | null {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y);
    if (!p) return null;
    const r = document.createRange();
    r.setStart(p.offsetNode, p.offset);
    return r;
  }
  return document.caretRangeFromPoint?.(x, y) ?? null;
}

export const PillEditor = forwardRef<
  PillEditorHandle,
  {
    value: string;
    onChange: (v: string) => void;
    describe: FieldDescriber;
    disabled?: boolean;
    label: string;
    onBrace?: () => void;
    onFocus?: () => void;
    onPill?: (t: PillTarget) => void;
  }
>(function PillEditor({ value, onChange, describe, disabled, label, onBrace, onFocus, onPill }, ref) {
  const el = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const caret = useRef<Range | null>(null);

  useEffect(() => {
    if (el.current && value !== last.current) {
      build(el.current, value, describe);
      last.current = value;
    }
  }, [value, describe]);

  const emit = () => {
    if (!el.current) return;
    const v = serialize(el.current);
    last.current = v;
    onChange(v);
  };
  const remember = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && el.current?.contains(sel.anchorNode)) caret.current = sel.getRangeAt(0).cloneRange();
  };

  const openPill = (target: EventTarget | null): boolean => {
    const pill = target instanceof HTMLElement ? target.closest<HTMLElement>("[data-field]") : null;
    if (!pill || !onPill || disabled || !el.current?.contains(pill)) return false;
    let cur: HTMLElement | null = pill; // follows the pill through successive swaps
    onPill({
      el: pill,
      raw: pill.dataset.raw ?? "",
      name: pill.dataset.field ?? "",
      replace: (raw) => {
        if (!cur) return null;
        if (raw === null) {
          cur.remove();
          cur = null;
          emit();
          return null;
        }
        const next = pillEl(raw, describe);
        cur.replaceWith(next);
        cur = next;
        emit();
        return next;
      },
    });
    return true;
  };

  const insertAt = (name: string, r: Range | null) => {
    const root = el.current;
    if (!root) return;
    const pill = pillEl(`{{ ${name} }}`, describe);
    if (r && root.contains(r.startContainer)) {
      r.deleteContents();
      r.insertNode(pill);
      r.setStartAfter(pill);
      r.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      caret.current = r.cloneRange();
    } else {
      root.appendChild(pill);
    }
    emit();
  };

  useImperativeHandle(ref, () => ({
    focus() {
      el.current?.focus();
    },
    insertField(name: string) {
      const root = el.current;
      if (!root) return;
      const pill = pillEl(`{{ ${name} }}`, describe);
      const r = caret.current && root.contains(caret.current.startContainer) ? caret.current : null;
      if (r) {
        r.deleteContents();
        r.insertNode(pill);
        r.setStartAfter(pill);
        r.collapse(true);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
        caret.current = r.cloneRange();
      } else {
        root.appendChild(pill);
      }
      emit();
    },
  }));

  return (
    <div
      ref={el}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      contentEditable={!disabled}
      suppressContentEditableWarning
      onInput={emit}
      onFocus={onFocus}
      onKeyUp={remember}
      onMouseUp={remember}
      onBlur={remember}
      onClick={(e) => {
        if (openPill(e.target)) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && e.target !== e.currentTarget && openPill(e.target)) {
          e.preventDefault();
          return;
        }
        if (e.key === "Enter") {
          e.preventDefault();
          document.execCommand("insertText", false, "\n");
        } else if (e.key === "{" && onBrace) {
          // Typing { opens the field list, like "Insert a field".
          e.preventDefault();
          remember();
          onBrace();
        }
      }}
      onBeforeInput={(e) => {
        // Some keyboards and input methods skip keydown: catch the { as it is about to be inserted.
        const data = (e as unknown as { data?: string }).data;
        if (data === "{" && onBrace) {
          e.preventDefault();
          remember();
          onBrace();
        }
      }}
      onDragOver={(e) => {
        if (!disabled && e.dataTransfer.types.includes(FIELD_DRAG)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        const name = e.dataTransfer.getData(FIELD_DRAG);
        if (!name || disabled) return;
        e.preventDefault();
        insertAt(name, rangeAt(e.clientX, e.clientY));
        onFocus?.();
      }}
      onPaste={(e) => {
        e.preventDefault();
        document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
      }}
      className="t-message min-h-[28px] rounded-md px-1 py-0.5 whitespace-pre-wrap text-ink outline-none focus-visible:ring-2 focus-visible:ring-action/30"
    />
  );
});
