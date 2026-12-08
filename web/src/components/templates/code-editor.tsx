"use client";

/**
 * Templates › "Edit as code" (Research 8 Dec): CodeMirror 6, loaded with next/dynamic only when the code view opens.
 *
 * - Highlighting: a small stream language for our Jinja subset ({{ field }}, {% if/for %}, {# #}, `| filters`, strings,
 *   plus YAML front matter if a body has one). The legacy jinja2 mode can't tell {{ }} from {% %} or filters, which the
 *   colour rules need, so this is ours (about 60 lines).
 * - Theme from our tokens: fields in the pill blue, conditions in the condition amber (bold), filters text-2, strings
 *   green, comments text-3 italic, JetBrains Mono 13/20, line numbers text-3, active line on the inset surface.
 * - Autocomplete: `{{` suggests catalogue fields (name, today's value, source); `{%` the tags; `|` the allowed filters.
 * - Lint: the template check runs (debounced by the editor) and its failures are pushed in as squiggles
 *   (setDiagnostics) with the plain message on hover.
 * - Tab moves focus out (Esc, then Tab: CodeMirror's default), and the editor carries a label.
 */
import { autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { bracketMatching, HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { type Diagnostic, lintGutter, setDiagnostics } from "@codemirror/lint";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";

import type { Schemas } from "@/lib/api";

type Field = Schemas["FieldInfo"];
type Check = Schemas["CheckView"];

const KEYWORDS = /^(if|elif|else|endif|for|endfor|in|not|and|or|is|set|endset)\b/;
const FILTERS = ["default", "length", "join", "upper", "lower"]; // the sandbox's allowed filters (render/engine.py)

type S = { mode: "text" | "var" | "block" | "comment"; afterPipe: boolean; front: 0 | 1 | 2; str: string | null };

const jinja = StreamLanguage.define<S>({
  name: "mergeduty-jinja",
  startState: () => ({ mode: "text", afterPipe: false, front: 0, str: null }),
  token(stream, s) {
    // YAML front matter: only if the very first line is ---.
    if (s.front === 0) {
      if (stream.sol() && stream.match(/^---\s*$/)) {
        s.front = 1;
        return "meta";
      }
      s.front = 2;
    }
    if (s.front === 1) {
      if (stream.sol() && stream.match(/^---\s*$/)) {
        s.front = 2;
        return "meta";
      }
      if (stream.sol() && stream.match(/^[\w-]+(?=:)/)) return "propertyName";
      stream.skipToEnd();
      return "string";
    }
    if (s.mode === "comment") {
      if (stream.skipTo("#}")) {
        stream.match("#}");
        s.mode = "text";
      } else stream.skipToEnd();
      return "comment";
    }
    if (s.mode === "text") {
      if (stream.match("{#")) {
        s.mode = "comment";
        return "comment";
      }
      if (stream.match(/^\{\{-?/)) {
        s.mode = "var";
        s.afterPipe = false;
        return "variableName.special";
      }
      if (stream.match(/^\{%-?/)) {
        s.mode = "block";
        return "keyword";
      }
      stream.next();
      while (!stream.eol() && stream.peek() !== "{") stream.next();
      return null;
    }
    // inside {{ }} or {% %}
    if (s.str) {
      if (stream.skipTo(s.str)) {
        stream.next();
        s.str = null;
      } else stream.skipToEnd();
      return "string";
    }
    if (stream.eatSpace()) return null;
    if (s.mode === "var" && stream.match(/^-?\}\}/)) {
      s.mode = "text";
      return "variableName.special";
    }
    if (s.mode === "block" && stream.match(/^-?%\}/)) {
      s.mode = "text";
      return "keyword";
    }
    const ch = stream.peek();
    if (ch === '"' || ch === "'") {
      s.str = ch;
      stream.next();
      return "string";
    }
    if (stream.match("|")) {
      s.afterPipe = true;
      return "operator";
    }
    if (s.afterPipe && stream.match(/^\w+/)) {
      s.afterPipe = false;
      return "meta";
    }
    if (s.mode === "block" && stream.match(KEYWORDS)) return "keyword";
    if (stream.match(/^[\w.]+/)) return "variableName";
    stream.next();
    return "punctuation";
  },
});

const highlight = HighlightStyle.define([
  { tag: [t.variableName, t.special(t.variableName)], color: "var(--md-pill-ink)", fontWeight: "600" },
  { tag: t.keyword, color: "var(--md-cond-ink)", fontWeight: "700" },
  { tag: [t.meta, t.operator, t.punctuation], color: "var(--md-muted)" },
  { tag: t.string, color: "var(--md-good)" },
  { tag: t.comment, color: "var(--md-faint)", fontStyle: "italic" },
  { tag: t.propertyName, color: "var(--md-pill-ink)" },
]);

const theme = EditorView.theme({
  "&": { color: "var(--md-ink)", backgroundColor: "var(--md-panel)", fontSize: "13px", border: "1px solid var(--md-line)", borderRadius: "8px" },
  "&.cm-focused": { outline: "2px solid var(--md-action)", outlineOffset: "1px" },
  ".cm-scroller": { fontFamily: "var(--font-jetbrains), ui-monospace, monospace", lineHeight: "20px" },
  ".cm-content": { padding: "8px 0", caretColor: "var(--md-ink)" },
  ".cm-gutters": { backgroundColor: "var(--md-panel)", color: "var(--md-faint)", border: "none", borderRadius: "8px 0 0 8px" },
  ".cm-activeLine": { backgroundColor: "var(--md-inset)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--md-inset)", color: "var(--md-muted)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--md-tint)", outline: "1px solid var(--md-tint-2)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--md-tint) !important" },
  ".cm-tooltip": { backgroundColor: "var(--md-raised)", color: "var(--md-ink)", border: "1px solid var(--md-line)", borderRadius: "8px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--md-tint)", color: "var(--md-ink)" },
  ".cm-completionDetail": { color: "var(--md-muted)", fontStyle: "normal", marginLeft: "8px" },
  ".cm-diagnostic-error": { borderLeft: "3px solid var(--md-bad)" },
});

function completions(fields: Field[]) {
  return (ctx: CompletionContext): CompletionResult | null => {
    const v = ctx.matchBefore(/\{\{-?\s*[\w.]*$/);
    if (v) {
      const word = ctx.matchBefore(/[\w.]*$/);
      return {
        from: word ? word.from : ctx.pos,
        options: fields.map((f) => ({ label: f.name, detail: f.value ?? f.example, info: `${f.label} · from ${f.source}`, type: "variable" })),
      };
    }
    const b = ctx.matchBefore(/\{%-?\s*\w*$/);
    if (b) {
      const word = ctx.matchBefore(/\w*$/);
      return {
        from: word ? word.from : ctx.pos,
        options: ["if", "elif", "else", "endif", "for", "endfor"].map((k) => ({ label: k, type: "keyword" })),
      };
    }
    const f = ctx.matchBefore(/\|\s*\w*$/);
    if (f) {
      const word = ctx.matchBefore(/\w*$/);
      return { from: word ? word.from : ctx.pos, options: FILTERS.map((k) => ({ label: k, type: "function" })) };
    }
    return null;
  };
}

/** Map the API's failed checks to places in the code, each place once; a check we can't place marks line 1. */
function diagnostics(doc: string, failed: Check[], fields: Set<string>): Diagnostic[] {
  if (!failed.length) return [];
  const out: Diagnostic[] = [];
  const used = new Set<Check>();
  // A { on its own, or a {{ / {% that never closes: one mark each, with the brace check's message.
  const brace = failed.find((c) => (c.detail || c.label).includes("{")) ?? failed[0];
  for (const m of doc.matchAll(/(?<!\{)\{(?![{%#])|\{\{(?![^}]*\}\})|\{%(?![^%]*%\})/g)) {
    out.push({ from: m.index, to: m.index + m[0].length, severity: "error", message: brace.detail || brace.label });
    used.add(brace);
  }
  // Fields the catalogue doesn't know, with the check that names them.
  for (const m of doc.matchAll(/\{\{-?\s*([\w.]+)/g)) {
    const name = m[1];
    const c = failed.find((x) => (x.detail || "").includes(name));
    if (!fields.has(name) && !name.startsWith("item.") && c) {
      const from = m.index + m[0].indexOf(name);
      out.push({ from, to: from + name.length, severity: "error", message: c.detail });
      used.add(c);
    }
  }
  const end = doc.indexOf("\n");
  for (const c of failed.filter((x) => !used.has(x))) out.push({ from: 0, to: end < 0 ? doc.length : end, severity: "error", message: c.detail || c.label });
  return out;
}

export default function CodeEditor({
  value,
  onChange,
  fields,
  failed,
  readOnly,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  fields: Field[];
  failed: Check[];
  readOnly: boolean;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const failedRef = useRef(failed);
  const change = useRef(onChange);
  const ro = useRef(new Compartment());
  change.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          history(),
          bracketMatching({ brackets: "{}()[]" }),
          jinja,
          syntaxHighlighting(highlight),
          theme,
          autocompletion({ override: [completions(fields)], activateOnTyping: true }),
          lintGutter(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ "aria-label": label }),
          ro.current.of(EditorState.readOnly.of(readOnly)),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) change.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is created once; value, failures and read-only are pushed in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Outside changes (Discard, history restore, field inserted from the picker) replace the document.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  // The editor debounces the check call (the page's 250 ms plus the request); its answer is pushed in as squiggles.
  const failedKey = JSON.stringify(failed);
  useEffect(() => {
    failedRef.current = failed;
    const v = view.current;
    if (!v) return;
    const names = new Set(fields.map((f) => f.name));
    v.dispatch(setDiagnostics(v.state, diagnostics(v.state.doc.toString(), failed, names)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedKey]);

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  return <div ref={host} className="min-h-[220px] [&_.cm-editor]:min-h-[220px]" />;
}
