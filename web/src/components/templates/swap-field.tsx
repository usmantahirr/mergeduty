"use client";

/**
 * "Swap for" (Research 8 Dec): a click on a field pill opens this popover, anchored to the pill. It shows the field,
 * today's value and its source; lists same-kind fields first, then all fields; edits the "If empty, show" fallback;
 * and offers Remove and "What fills this?". Required fields swap only within their kind (or not at all). Esc closes
 * it and focus goes back to the pill; every change is announced.
 */
import { useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { Schemas } from "@/lib/api";

import { type PillTarget, fallbackOf, fieldTag } from "./pill-editor";

type Field = Schemas["FieldInfo"];

export function SwapField({
  target,
  fields,
  required,
  onClose,
  announce,
}: {
  target: PillTarget;
  fields: Field[];
  required: string[];
  onClose: () => void;
  announce: (msg: string) => void;
}) {
  const current = fields.find((f) => f.name === target.name);
  const [q, setQ] = useState("");
  const [why, setWhy] = useState(false);
  const [fallback, setFallback] = useState(fallbackOf(target.raw) ?? "");
  const savedFallback = useRef(fallbackOf(target.raw) ?? "");
  const pill = useRef<HTMLElement | null>(target.el);
  const rect = useMemo(() => target.el.getBoundingClientRect(), [target.el]);
  const isRequired = required.includes(target.name);
  const kind = current?.kind ?? "text";
  const match = (f: Field) => f.name !== target.name && (!q || `${f.label} ${f.name} ${f.source}`.toLowerCase().includes(q.toLowerCase()));
  const same = fields.filter((f) => f.kind === kind && match(f));
  const others = isRequired ? [] : fields.filter((f) => f.kind !== kind && match(f));
  const label = current?.label ?? target.name;

  const close = () => {
    onClose();
    // Focus goes back to the pill (or the one that replaced it).
    requestAnimationFrame(() => pill.current?.focus());
  };
  const swap = (f: Field) => {
    pill.current = target.replace(fieldTag(f.name, f.nullable ? fallback || null : null));
    announce(`${label} swapped for ${f.label}.`);
    close();
  };
  const applyFallback = () => {
    if (savedFallback.current === fallback) return;
    savedFallback.current = fallback;
    pill.current = target.replace(fieldTag(target.name, fallback || null));
    announce(fallback ? `${label} shows “${fallback}” when empty.` : `${label} has no text for when it's empty.`);
  };
  const row = (f: Field) => (
    <button
      key={f.name}
      type="button"
      role="option"
      aria-selected={false}
      onClick={() => swap(f)}
      className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-none"
    >
      <span className="inline-flex h-[22px] shrink-0 items-center rounded-md border border-tint-2 bg-tint px-1.5 text-[12.5px] font-semibold whitespace-nowrap text-pill-ink">
        {f.label}
      </span>
      <span className="num min-w-0 flex-1 truncate text-[13px] text-ink">{f.value ?? f.example}</span>
      <span className="t-meta max-w-[110px] shrink-0 truncate" title={f.source}>
        {f.source}
      </span>
    </button>
  );

  return (
    <Popover open onOpenChange={(o) => !o && close()}>
      <PopoverAnchor asChild>
        <span aria-hidden style={{ position: "fixed", left: rect.left, top: rect.top, width: rect.width, height: rect.height, pointerEvents: "none" }} />
      </PopoverAnchor>
      <PopoverContent align="start" sideOffset={6} className="flex w-[340px] flex-col gap-2 p-2" onEscapeKeyDown={close}>
        <div className="px-2 pt-1">
          <div className="text-[14px] font-semibold text-ink">{label}</div>
          <div className="t-meta">
            {current?.value ?? current?.example ?? ""} · from {current?.source ?? "MergeDuty"}
          </div>
        </div>
        {isRequired && !same.length && !q ? (
          <p className="px-2 py-1 text-[13px] text-muted-ink">Required by this template.</p>
        ) : (
          <>
            <Input type="search" autoFocus aria-label="Search fields" placeholder="Swap for…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div role="listbox" aria-label={`Swap ${label} for`} className="max-h-[260px] overflow-y-auto">
              {same.length ? (
                <>
                  <div className="t-group px-2 pt-1 pb-0.5">{isRequired ? "Same kind (required field)" : "Same kind"}</div>
                  {same.map(row)}
                </>
              ) : null}
              {others.length ? (
                <>
                  <div className="t-group mt-1 border-t border-line-soft px-2 pt-2 pb-0.5">All fields</div>
                  {others.map(row)}
                </>
              ) : null}
              {!same.length && !others.length ? <p className="px-2 py-2 text-[13px] text-muted-ink">No field matches.</p> : null}
            </div>
          </>
        )}
        {current?.nullable || fallbackOf(target.raw) !== null ? (
          <label className="flex items-center gap-2 border-t border-line-soft px-2 pt-2 text-[13px]">
            <span className="shrink-0 font-medium">If empty, show:</span>
            <Input
              value={fallback}
              onChange={(e) => setFallback(e.target.value)}
              onBlur={applyFallback}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), applyFallback())}
              placeholder="nothing"
              className="h-8"
            />
          </label>
        ) : null}
        {why && current ? (
          <div className="mx-2 space-y-1 rounded-md bg-inset p-2.5 text-[12.5px] leading-snug">
            <p>
              <strong className="font-semibold">Where it comes from.</strong> {current.source}.
            </p>
            {current.note ? <p>{current.note}.</p> : null}
            <p className="text-muted-ink">
              Example: <span className="num">{current.example}</span>
            </p>
          </div>
        ) : null}
        <div className="flex items-center gap-2 border-t border-line-soft px-1 pt-2">
          {!isRequired ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                target.replace(null);
                pill.current = null;
                announce(`${label} removed.`);
                onClose();
              }}
            >
              Remove field
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" className="ml-auto" aria-expanded={why} onClick={() => setWhy(!why)}>
            What fills this?
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
