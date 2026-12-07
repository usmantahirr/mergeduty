"use client";

/**
 * Template editor for people, not for template authors (audit C1): the message reads as text, fields are pills
 * that can't be broken by typing, and conditions are plain switches. The raw template code stays available
 * behind "Advanced" for whoever maintains the templates. This is presentation only: the body string is still the
 * single source, validated by the API before any save.
 */
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";

import { Switch } from "@/components/ui/switch";
import type { Schemas } from "@/lib/api";

type Field = Schemas["FieldInfo"];

const TOKEN = /(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})/g;

function nice(name: string) {
  return name.replace(/\./g, " ").replace(/_/g, " ");
}

type PillKind = "field" | "list" | "hidden" | "otherwise";

/** What a token looks like in the plain view (audit 8 Dec follow-up 1: no logic markers in the text). */
export function pillLabel(raw: string): { text: string; kind: PillKind } {
  const v = raw.match(/^\{\{\s*([\w.]+)\s*(?:\|\s*default\(\s*["']?([^"')]*)["']?\s*\))?[^}]*\}\}$/);
  if (v) return { text: nice(v[1]) + (v[2] !== undefined ? ` · or "${v[2]}"` : ""), kind: "field" };
  const loop = raw.match(/^\{%\s*for\s+(\w+)\s+in\s+([\w.]+)\s*%\}/);
  if (loop) {
    // A repeated list is one pill: "each attention item: ref, reason".
    const [, item, coll] = loop;
    const names = Array.from(raw.matchAll(new RegExp(`\\{\\{\\s*${item}\\.(\\w+)`, "g"))).map((m) => nice(m[1]));
    const uniq = Array.from(new Set(names));
    const what = nice(coll.split(".").pop() ?? coll);
    return { text: `each ${what} item${uniq.length ? `: ${uniq.join(", ")}` : ""}`, kind: "list" };
  }
  const b = raw.match(/^\{%\s*(\w+)/);
  // if / endif live only in the "Show only when" switches; the alternative branch gets a quiet "otherwise".
  if (b && (b[1] === "else" || b[1] === "elif")) return { text: "otherwise", kind: "otherwise" };
  return { text: "", kind: "hidden" };
}

const PILL = "inline-flex items-center rounded-md px-1.5 mx-0.5 text-[12px] font-semibold align-baseline select-none";
const PILL_CLASS: Record<PillKind, string> = {
  field: `${PILL} bg-tint-2 text-navy dark:text-ink`,
  list: `${PILL} bg-tint-2 text-navy dark:text-ink`,
  otherwise: `${PILL} bg-subtle text-muted-ink`,
  hidden: "hidden",
};

function pillEl(raw: string): HTMLSpanElement {
  const { text, kind } = pillLabel(raw);
  const s = document.createElement("span");
  s.contentEditable = "false";
  s.dataset.raw = raw;
  s.className = PILL_CLASS[kind];
  s.textContent = text;
  if (kind === "list") s.title = "Repeated for each item. Change the list in Advanced.";
  return s;
}

/** Split the body into text and tokens, keeping each for-loop (with everything inside) as one token. */
function tokens(body: string): string[] {
  const parts = body.split(TOKEN).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (/^\{%\s*for\b/.test(parts[i])) {
      let depth = 0;
      let j = i;
      for (; j < parts.length; j++) {
        if (/^\{%\s*for\b/.test(parts[j])) depth++;
        else if (/^\{%\s*endfor\b/.test(parts[j]) && --depth === 0) break;
      }
      out.push(parts.slice(i, j + 1).join(""));
      i = j;
    } else out.push(parts[i]);
  }
  return out;
}

/** A hidden tag alone on its line takes its line break with it, so the plain view has no empty lines. */
function absorbLines(parts: string[]): string[] {
  const out = [...parts];
  for (let i = 0; i < out.length; i++) {
    if (!/^\{%/.test(out[i]) || pillLabel(out[i]).kind !== "hidden") continue;
    const prev = i === 0 ? "\n" : out[i - 1];
    const next = out[i + 1] ?? "";
    if (/^\{[{%]/.test(prev) || /^\{[{%]/.test(next)) continue;
    const lineStart = i === 0 || /\n[ \t]*$/.test(prev);
    const m = next.match(/^[ \t]*\n/);
    if (lineStart && m) {
      out[i] += m[0];
      out[i + 1] = next.slice(m[0].length);
    }
  }
  return out.filter(Boolean);
}

function build(root: HTMLElement, body: string) {
  root.replaceChildren();
  for (const part of absorbLines(tokens(body))) {
    if (/^\{[{%]/.test(part)) root.appendChild(pillEl(part));
    else root.appendChild(document.createTextNode(part));
  }
}

function serialize(node: Node): string {
  let out = "";
  node.childNodes.forEach((c) => {
    if (c.nodeType === Node.TEXT_NODE) out += c.textContent ?? "";
    else if (c instanceof HTMLElement && c.dataset.raw) out += c.dataset.raw;
    else if (c instanceof HTMLBRElement) out += "\n";
    else if (c instanceof HTMLElement) out += (out && !out.endsWith("\n") ? "\n" : "") + serialize(c);
  });
  return out;
}

export type PillEditorHandle = { insertField: (name: string) => void };

export const PillEditor = forwardRef<PillEditorHandle, { value: string; onChange: (v: string) => void; disabled?: boolean }>(
  function PillEditor({ value, onChange, disabled }, ref) {
    const el = useRef<HTMLDivElement>(null);
    const last = useRef<string | null>(null);

    useEffect(() => {
      if (el.current && value !== last.current) {
        build(el.current, value);
        last.current = value;
      }
    }, [value]);

    const emit = () => {
      if (!el.current) return;
      const v = serialize(el.current);
      last.current = v;
      onChange(v);
    };

    useImperativeHandle(ref, () => ({
      insertField(name: string) {
        const root = el.current;
        if (!root) return;
        const pill = pillEl(`{{ ${name} }}`);
        const sel = window.getSelection();
        if (sel && sel.rangeCount && root.contains(sel.anchorNode)) {
          const r = sel.getRangeAt(0);
          r.deleteContents();
          r.insertNode(pill);
          r.setStartAfter(pill);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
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
        aria-label="Message"
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={emit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            document.execCommand("insertText", false, "\n");
          }
        }}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
        }}
        className="min-h-[160px] rounded-md border border-line bg-panel px-3 py-2.5 text-[14px] leading-[1.9] whitespace-pre-wrap text-ink outline-none focus-visible:border-action focus-visible:ring-2 focus-visible:ring-action/30"
      />
    );
  },
);

/* ------------------------------------------------------------------ "show only when" switches */

type Block = { cond: string; open: [number, number]; close: [number, number]; hasElse: boolean };

function blocks(body: string): Block[] {
  const out: Block[] = [];
  const stack: Block[] = [];
  const re = /\{%\s*(if|elif|else|endif)\b\s*(.*?)\s*%\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const span: [number, number] = [m.index, m.index + m[0].length];
    if (m[1] === "if") stack.push({ cond: m[2], open: span, close: span, hasElse: false });
    else if (m[1] === "else" || m[1] === "elif") {
      if (stack.length) stack[stack.length - 1].hasElse = true;
    } else {
      const b = stack.pop();
      if (b) out.push({ ...b, close: span });
    }
  }
  return out.sort((a, b) => a.open[0] - b.open[0]);
}

/** Remove a tag; if it was alone on its line, remove the line too. */
function cut(body: string, [a, b]: [number, number]): string {
  const lineStart = body.lastIndexOf("\n", a - 1) + 1;
  const lineEnd = body.indexOf("\n", b);
  const alone = body.slice(lineStart, a).trim() === "" && body.slice(b, lineEnd === -1 ? undefined : lineEnd).trim() === "";
  if (alone) return body.slice(0, lineStart) + body.slice(lineEnd === -1 ? body.length : lineEnd + 1);
  return body.slice(0, a) + body.slice(b);
}

export function ConditionSwitches({ body, fields, onChange, disabled }: { body: string; fields: Field[]; onChange: (v: string) => void; disabled?: boolean }) {
  const nullable = useMemo(() => new Set(fields.filter((f) => f.nullable).map((f) => f.name)), [fields]);
  const bs = blocks(body);
  const insideBlock = (pos: number) => bs.some((b) => pos > b.open[1] && pos < b.close[0]);
  // Lines outside any condition that use a field which can be empty: offer "only when it's set".
  const lines: { idx: number; text: string; field: string; start: number }[] = [];
  let offset = 0;
  body.split("\n").forEach((text, idx) => {
    const f = Array.from(text.matchAll(/\{\{\s*([\w.]+)/g)).map((m) => m[1]).find((n) => nullable.has(n) && !text.includes(`| default`));
    if (f && !text.includes("{%") && !insideBlock(offset)) lines.push({ idx, text, field: f, start: offset });
    offset += text.length + 1;
  });
  if (!bs.length && !lines.length) return null;

  const unwrap = (b: Block) => onChange(cut(cut(body, b.close), b.open));
  const wrap = (l: (typeof lines)[number]) => {
    const parts = body.split("\n");
    parts[l.idx] = `{% if ${l.field} %}${parts[l.idx]}{% endif %}`;
    onChange(parts.join("\n"));
  };
  return (
    <div className="space-y-1.5">
      <span className="text-[13px] font-semibold">Show only when</span>
      <ul className="space-y-1.5 text-[13px]">
        {bs.map((b) => (
          <li key={`b${b.open[0]}`} className="flex items-center gap-2.5">
            <Switch checked disabled={disabled || b.hasElse} onCheckedChange={(v) => !v && unwrap(b)} aria-label={`Only when ${nice(b.cond)} is set`} />
            <span>
              Only when <strong className="font-semibold">{nice(b.cond)}</strong> is set
              {b.hasElse ? <span className="text-muted-ink"> · shows other words otherwise (Advanced to change)</span> : null}
            </span>
          </li>
        ))}
        {lines.map((l) => (
          <li key={`l${l.start}`} className="flex items-center gap-2.5">
            <Switch checked={false} disabled={disabled} onCheckedChange={(v) => v && wrap(l)} aria-label={`Only when ${nice(l.field)} is set`} />
            <span>
              Line {l.idx + 1} only when <strong className="font-semibold">{nice(l.field)}</strong> is set
              <span className="text-muted-ink"> · it can be empty</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
