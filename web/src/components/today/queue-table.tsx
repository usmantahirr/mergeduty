"use client";

/**
 * The Today queue (design round 8 Dec, board "Queue"): grouped rows (Needs attention, To review, Ready to merge),
 * oldest first inside each group, one 56 px grid row per MR, and one verb button for the next step. The group,
 * the status flag, the order of the rest and the next step come from the API (domain/queue.py); this only lays out.
 * Under 960 px the rows become cards (audit M2).
 */
import { Bot } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Avatar, Empty, FlagChip } from "@/components/md/bits";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Schemas } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";
import { cn, compactDuration } from "@/lib/utils";

type Item = Schemas["QueueItem"];

export const GROUPS = [
  { key: "attention", name: "Needs attention", dot: "bg-bad", sub: "something is blocking or risky" },
  { key: "review", name: "To review", dot: "bg-action", sub: "nothing flagged, waiting for a first review" },
  { key: "merge", name: "Ready to merge", dot: "bg-good", sub: "approved; the author merges in GitLab" },
] as const;

const COLS =
  "grid grid-cols-[minmax(150px,200px)_minmax(220px,1fr)_56px_76px_64px_40px_64px_88px_156px] items-center gap-x-3";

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

/** Text audit: approvals are dots; "0 / 1" is the tooltip and the accessible name. */
function Approvals({ r }: { r: Item }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} role="img" aria-label={`${r.approvals_given} of ${r.approvals_required} approvals`} className="inline-flex gap-1 rounded outline-none focus-visible:ring-2 focus-visible:ring-action">
          {Array.from({ length: r.approvals_required }, (_, i) => (
            <span key={i} className={cn("size-2.5 rounded-full", i < r.approvals_given ? "bg-good" : "border-[1.5px] border-muted-ink/60")} />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {r.approvals_given} / {r.approvals_required} approvals (GitLab)
      </TooltipContent>
    </Tooltip>
  );
}

/** Text audit: "CM 2/5" only; review effort is in the tooltip. CM is advisory: 3 or lower is amber, never a gate. */
function Bots({ r }: { r: Item }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className={cn("num rounded text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-action", r.cm_score == null ? "text-faint-ink" : r.cm_score <= 3 ? "font-semibold text-warn" : "text-ink")}>
          {r.cm_score != null ? `${r.cm_score}/5` : "?"}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Change management {r.cm_score != null ? `${r.cm_score}/5` : "unknown"} · review effort {r.effort ?? "unknown"}
      </TooltipContent>
    </Tooltip>
  );
}

/** Text audit: reviewers as avatars, names on hover; a small bot icon marks the older bot's picks. */
function Who({ r }: { r: Item }) {
  const people = r.repo_mode === "watching" ? r.reviewers : [r.assignee, ...r.reviewers.filter((p) => p.id !== r.assignee?.id)].filter((p): p is NonNullable<typeof p> => !!p);
  const names = people.map((p, i) => (i === 0 && r.repo_mode !== "watching" && people.length > 1 ? `${p.name} (owner)` : p.name)).join(", ");
  const tip = people.length ? `${names}${r.repo_mode === "watching" ? " · picked by the older bot" : ""}` : "Assigned at the next 08:45 run";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} aria-label={tip} className="inline-flex items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-action">
          {people.length ? (
            <span className="flex -space-x-1.5">
              {people.map((p) => (
                <span key={p.id} className="rounded-full ring-2 ring-panel">
                  <Avatar person={p} size={24} />
                </span>
              ))}
            </span>
          ) : (
            <span className="t-meta">at 08:45</span>
          )}
          {r.repo_mode === "watching" ? <Bot className="ml-1.5 size-3.5 text-faint-ink" aria-hidden /> : null}
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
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

const LIMIT = 5;

export function QueueTable({ items, emptyText }: { items: Item[]; emptyText: string }) {
  const router = useRouter();
  const [all, setAll] = useState(false);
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
  // Text audit rule 7: five rows, then "Show all". The rows hidden are the least urgent (the list is in order).
  const shown = all ? items : items.slice(0, LIMIT);
  const groups = GROUPS.map((g) => ({ ...g, rows: shown.filter((i) => i.group === g.key) })).filter((g) => g.rows.length);
  return (
    <div className="@container">
      {/* Phone and narrow panels (audit M2): each MR is a card. */}
      <ul className="divide-y divide-line-soft @[960px]:hidden">
        {shown.map((r) => (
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
                <span className={cn("num shrink-0 text-[13px] font-semibold", r.past_target ? "text-bad" : "text-ink")}>{compactDuration(r.age_label)}</span>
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
            {/* Status, MR and Next speak for themselves: their headers are labels for screen readers only. */}
            {[
              ["Status", false],
              ["Merge request", false],
              ["Env", true],
              ["Waiting", true],
              ["Approvals", true],
              ["Size", true],
              ["CM", true],
              ["Reviewers", true],
              ["Next step", false],
            ].map(([h, visible], i) => (
              <span key={String(h)} role="columnheader" aria-label={String(h)} className={cn(i === 3 && "text-right")}>
                {visible ? String(h) : null}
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
                    {compactDuration(r.age_label)}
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
      {items.length > LIMIT ? (
        <div className="border-t border-line-soft px-[18px] py-2">
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show 5" : `All ${items.length}`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
