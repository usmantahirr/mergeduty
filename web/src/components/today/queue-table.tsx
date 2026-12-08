"use client";

/**
 * The Today queue (design round 8 Dec, board "Queue"): grouped rows (Needs attention, To review, Ready to merge),
 * oldest first inside each group, one 56 px grid row per MR, and one verb button for the next step. The group,
 * the status flag, the order of the rest and the next step come from the API (domain/queue.py); this only lays out.
 * Under 960 px the rows become cards (audit M2).
 */
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Avatar, Empty, FlagChip } from "@/components/md/bits";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schemas } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Item = Schemas["QueueItem"];

export const GROUPS = [
  { key: "attention", name: "Needs attention", dot: "bg-bad", sub: "something is blocking or risky" },
  { key: "review", name: "To review", dot: "bg-action", sub: "nothing flagged, waiting for a first review" },
  { key: "merge", name: "Ready to merge", dot: "bg-good", sub: "approved; the author merges in GitLab" },
] as const;

const COLS =
  "grid grid-cols-[minmax(150px,200px)_minmax(180px,1fr)_64px_76px_80px_40px_96px_minmax(104px,140px)_156px] items-center gap-x-3";

/** Rows slide to their new place when the queue re-sorts (motion layout); nothing moves on first load. */
const rowMove = () => ({ layout: { duration: dur.panel(), ease: EASE_OUT } });

/** Remember each row's last action so a row that changed while you watch glows once (motion only on cause). */
function useChanged(items: Item[]) {
  const prev = useRef<Map<string, string> | null>(null);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  useEffect(() => {
    const now = new Map(items.map((i) => [i.id, i.last_action_at + i.flags.map((f) => f.kind).join()]));
    if (prev.current) {
      const c = new Set<string>();
      now.forEach((v, k) => {
        if (prev.current!.get(k) !== v) c.add(k);
      });
      setChanged(c);
    }
    prev.current = now;
  }, [items]);
  return changed;
}

function Status({ r }: { r: Item }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <FlagChip flag={r.status} />
      {r.more.length ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0} className="num rounded-full bg-subtle px-1.5 py-0.5 text-[12px] font-semibold text-muted-ink">
              +{r.more.length}
            </span>
          </TooltipTrigger>
          <TooltipContent>{r.more.join(" · ")}</TooltipContent>
        </Tooltip>
      ) : null}
    </span>
  );
}

function Env({ env }: { env: string }) {
  if (env === "prod") return <span className="rounded border border-bad-line px-1.5 text-[12px] font-bold text-bad">prod</span>;
  return <span className="text-[13px] text-muted-ink">{env || "none"}</span>;
}

function Approvals({ r }: { r: Item }) {
  return (
    <span className="inline-flex items-center gap-1.5" title="Approvals given / required (GitLab)">
      <span className="inline-flex gap-0.5" aria-hidden>
        {Array.from({ length: r.approvals_required }, (_, i) => (
          <span key={i} className={cn("size-2.5 rounded-full", i < r.approvals_given ? "bg-good" : "border-[1.5px] border-muted-ink/60")} />
        ))}
      </span>
      <span className={cn("num text-[13px]", r.approvals_met && "font-semibold text-good")}>
        {r.approvals_given} / {r.approvals_required}
      </span>
    </span>
  );
}

function Bots({ r }: { r: Item }) {
  return (
    <span className="flex flex-col leading-tight">
      {r.cm_score != null ? (
        // Advisory only, never a gate: 3 or lower is amber so a low score isn't missed next to a green flag.
        <span className={cn("num text-[13px]", r.cm_score <= 3 ? "font-semibold text-warn" : "text-ink")}>CM {r.cm_score}/5</span>
      ) : (
        <span className="text-[13px] text-muted-ink">CM unknown</span>
      )}
      <span className="text-[12px] text-muted-ink">effort {r.effort ?? "n/a"}</span>
    </span>
  );
}

/** Who reviews: MergeDuty's owner and second reviewer, or the older bot's picks on watched repos. */
function Who({ r }: { r: Item }) {
  const names = r.repo_mode === "watching" ? r.reviewers.map((p) => p.name) : [r.assignee?.name, ...r.reviewers.filter((p) => p.id !== r.assignee?.id).map((p) => p.name)].filter(Boolean);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar person={(r.repo_mode === "watching" ? r.reviewers[0] : r.assignee) ?? null} size={22} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-[13px]">{names.join(", ") || <span className="text-muted-ink">waiting for 08:45</span>}</span>
        {r.repo_mode === "watching" ? <span className="truncate text-[11px] text-muted-ink">picked by the older bot</span> : null}
      </span>
    </span>
  );
}

function NextStep({ r, onOpen }: { r: Item; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className={cn(
        "inline-flex min-h-[30px] items-center rounded-md px-2.5 text-[12px] font-semibold whitespace-nowrap",
        r.next_urgent ? "bg-action text-on-action hover:bg-action/90" : "border border-line bg-panel text-ink hover:bg-subtle",
      )}
    >
      {r.next_step}
    </button>
  );
}

export function QueueTable({ items, emptyText }: { items: Item[]; emptyText: string }) {
  const router = useRouter();
  const [cursor, setCursor] = useState(-1);
  const changed = useChanged(items);
  const open = (id: string) => router.push(`?mr=${encodeURIComponent(id)}`, { scroll: false });

  // j / k / Enter on the queue (DASHBOARD keyboard shortcuts).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.closest("[role=dialog]"))) return;
      if (e.key === "j") setCursor((c) => Math.min(items.length - 1, c + 1));
      else if (e.key === "k") setCursor((c) => Math.max(0, c - 1));
      else if (e.key === "Enter" && cursor >= 0 && items[cursor]) open(items[cursor].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, cursor]);

  if (!items.length) return <Empty>{emptyText}</Empty>;
  const groups = GROUPS.map((g) => ({ ...g, rows: items.filter((i) => i.group === g.key) })).filter((g) => g.rows.length);
  return (
    <div className="@container">
      {/* Phone and narrow panels (audit M2): each MR is a card. */}
      <ul className="divide-y divide-line-soft @[960px]:hidden">
        {items.map((r) => (
          <motion.li layout="position" transition={rowMove()} key={r.id} className={cn(changed.has(r.id) && "md-changed")}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => open(r.id)}
              onKeyDown={(e) => e.key === "Enter" && open(r.id)}
              className="flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left hover:bg-tint hover:shadow-[inset_2px_0_0_var(--md-blue)]"
            >
              <span className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 font-semibold text-ink">{r.title}</span>
                <span className={cn("num shrink-0 text-[13px] font-semibold", r.past_target ? "text-bad" : "text-ink")}>{r.age_label}</span>
              </span>
              <span className="num text-[12px] text-muted-ink">
                <span className="font-mono">{r.ref}</span> · {r.area} · {r.author.name}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <Status r={r} />
                <Env env={r.env} />
                <span className="ml-auto">
                  <NextStep r={r} onOpen={() => open(r.id)} />
                </span>
              </span>
            </div>
          </motion.li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto @[960px]:block" role="table" aria-label="Open merge requests">
        <div role="rowgroup">
          <div role="row" className={cn(COLS, "min-h-9 border-b border-line px-[18px] text-[12px] font-semibold text-muted-ink")}>
            {["Status", "Merge request", "Env", "Waiting", "Approvals", "Size", "Bots", "Reviewers", "Next step"].map((h, i) => (
              <span key={h} role="columnheader" className={cn(i === 3 && "text-right")}>
                {h}
              </span>
            ))}
          </div>
        </div>
        {groups.map((g) => (
          <div key={g.key} role="rowgroup" aria-label={g.name}>
            <div className="flex items-baseline gap-2 border-b border-line-soft bg-subtle/60 px-[18px] py-2">
              <span aria-hidden className={cn("size-2 self-center rounded-full", g.dot)} />
              <span className="text-[13px] font-bold text-ink">{g.name}</span>
              <span className="num text-[13px] font-semibold text-muted-ink">{g.rows.length}</span>
              <span className="text-[12px] text-muted-ink">· {g.sub}</span>
            </div>
            {g.rows.map((r) => {
              const i = items.indexOf(r);
              return (
                <motion.div
                  layout="position"
                  transition={rowMove()}
                  key={r.id}
                  role="row"
                  tabIndex={0}
                  onClick={() => open(r.id)}
                  onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && open(r.id)}
                  className={cn(
                    COLS,
                    "min-h-14 cursor-pointer border-b border-line-soft px-[18px] py-1.5 transition-colors duration-[var(--md-dur-fast)] outline-none hover:bg-tint hover:shadow-[inset_2px_0_0_var(--md-blue)] focus-visible:bg-tint focus-visible:shadow-[inset_2px_0_0_var(--md-blue)]",
                    i === cursor && "bg-tint shadow-[inset_2px_0_0_var(--md-blue)]",
                    changed.has(r.id) && "md-changed",
                  )}
                >
                  <span role="cell" className="min-w-0">
                    <Status r={r} />
                  </span>
                  <span role="cell" className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-[14px] font-semibold text-ink" title={r.title}>
                      {r.title}
                    </span>
                    <span className="num truncate text-[12px] text-muted-ink">
                      <span className="font-mono">{r.ref}</span> · {r.area} · {r.author.name}
                    </span>
                  </span>
                  <span role="cell">
                    <Env env={r.env} />
                  </span>
                  <span
                    role="cell"
                    className={cn("num text-right text-[13px] font-semibold", r.past_target ? "text-bad" : r.age_label === "New" ? "text-muted-ink" : "text-ink")}
                    title={r.past_target ? "Past the target" : undefined}
                  >
                    {r.age_label}
                  </span>
                  <span role="cell">
                    <Approvals r={r} />
                  </span>
                  <span role="cell">
                    {r.size ? (
                      <span title={r.size_text} className="rounded bg-subtle px-1.5 py-0.5 text-[12px] font-semibold text-ink">
                        {r.size}
                      </span>
                    ) : null}
                  </span>
                  <span role="cell">
                    <Bots r={r} />
                  </span>
                  <span role="cell" className="min-w-0">
                    <Who r={r} />
                  </span>
                  <span role="cell">
                    <NextStep r={r} onOpen={() => open(r.id)} />
                  </span>
                </motion.div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
