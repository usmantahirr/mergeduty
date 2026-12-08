"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Avatar, Empty, FlagChip } from "@/components/md/bits";
import type { Schemas } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Item = Schemas["QueueItem"];

/** Rows slide to their new place when the queue re-sorts (motion layout); nothing moves on first load. */
const rowMove = () => ({ layout: { duration: dur.panel(), ease: EASE_OUT } });

/** Size, approvals, review effort and CM score in one quiet line (EXISTING-BOTS §3: data, not bot prose). */
function Signals({ r }: { r: Item }) {
  return (
    <span className="num inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted-ink">
      {r.size ? (
        <span title={r.size_text} className="rounded bg-subtle px-1.5 font-semibold text-ink">
          {r.size}
        </span>
      ) : null}
      <span className={cn(r.approvals_met && "font-semibold text-good")} title="Approvals given / required (GitLab)">
        {r.approvals} approvals
      </span>
      {r.effort ? <span title="Review effort label from the code-review bot">effort {r.effort}</span> : null}
      {r.cm_score != null ? (
        // Advisory only (never a gate): 3 or lower is amber so a low score isn't missed next to a green flag.
        <span title="Change-management score" className={cn(r.cm_score <= 3 && "font-semibold text-warn")}>
          CM {r.cm_score}/5
        </span>
      ) : null}
    </span>
  );
}

/** Who reviews: MergeDuty's assignee on taken-over repos, the older bot's picks on watched ones. */
function Who({ r, size = 22 }: { r: Item; size?: number }) {
  if (r.repo_mode === "watching") {
    return (
      <span className="inline-flex items-center gap-1.5" title="Reviewers picked by the older bot (this repo is watched)">
        <Avatar person={r.reviewers[0] ?? null} size={size} />
        <span>
          {r.reviewers.map((p) => p.name).join(", ") || "nobody yet"}
          <span className="block text-[11px] text-muted-ink">older bot</span>
        </span>
      </span>
    );
  }
  // A-2: the owner first; the second reviewer underneath.
  const second = r.reviewers.find((p) => p.id !== r.assignee?.id);
  return (
    <span className="inline-flex items-center gap-2" title={second ? `Owner ${r.assignee?.name}, second reviewer ${second.name}` : undefined}>
      <Avatar person={r.assignee} size={size} />
      <span>
        {r.assignee?.name ?? <span className="text-muted-ink">waiting for 08:45</span>}
        {second ? <span className="block text-[11px] text-muted-ink">with {second.name}</span> : null}
      </span>
    </span>
  );
}

/** Status pills cross-fade when a flag changes instead of popping. */
function Flags({ flags }: { flags: Item["flags"] }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {flags.slice(0, 2).map((f) => (
        <motion.span
          key={f.kind}
          layout="position"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: dur.base(), ease: EASE_OUT }}
          className="inline-flex"
        >
          <FlagChip flag={f} />
        </motion.span>
      ))}
    </AnimatePresence>
  );
}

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

export function QueueTable({ items, emptyText, compact }: { items: Item[]; emptyText: string; compact?: boolean }) {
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
  return (
    // QA 8 Dec #10: cards whenever the panel is narrower than 960 px (container query), not only on phones.
    <div className="@container">
    {/* Phone (audit M2): each MR is a card with what matters: title, waiting, flag, assignee. */}
    <ul className="divide-y divide-line-soft @[960px]:hidden">
      {items.map((r) => (
        <motion.li layout="position" transition={rowMove()} key={r.id} className={cn(changed.has(r.id) && "md-changed")}>
          <button type="button" onClick={() => open(r.id)} className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors duration-[var(--md-dur-fast)] hover:bg-tint hover:shadow-[inset_2px_0_0_var(--md-blue)] focus-visible:bg-tint focus-visible:shadow-[inset_2px_0_0_var(--md-blue)] focus-visible:outline-none">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 font-semibold text-ink">{r.title}</span>
              <span className={cn("num shrink-0 text-[13px] font-semibold", r.age_pct >= 100 ? "text-bad" : r.age_pct >= 50 ? "text-warn" : "text-ink")}>
                {r.age_label}
              </span>
            </span>
            <span className="num font-mono text-[12px] text-muted-ink">{r.ref} · {r.repo}</span>
            <Signals r={r} />
            <span className="flex flex-wrap items-center gap-1.5">
              <Flags flags={r.flags} />
              <span className="ml-auto text-[12px] text-muted-ink">
                <Who r={r} size={20} />
              </span>
            </span>
          </button>
        </motion.li>
      ))}
    </ul>
    <div className="hidden overflow-x-auto @[960px]:block">
      <table className="w-full min-w-[880px] text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-muted-ink">
            <th className="px-5 py-2 font-semibold">MR</th>
            <th className="px-2 py-2 font-semibold">Area · env</th>
            <th className="px-2 py-2 font-semibold">Waiting</th>
            <th className="px-2 py-2 font-semibold">Reviewer</th>
            <th className="px-2 py-2 pr-5 font-semibold">Flag</th>
            {!compact ? <th className="hidden px-2 py-2 pr-5 font-semibold 2xl:table-cell">Last action</th> : null}
          </tr>
        </thead>
        <tbody>
          {items.map((r, i) => (
            <motion.tr
              layout="position"
              transition={rowMove()}
              key={r.id}
              onClick={() => open(r.id)}
              className={cn(
                // QA 8 Dec #9: a clear hover/focus: tint plus a 2 px left accent on the first cell.
                "group cursor-pointer border-t border-line-soft align-top transition-colors duration-[var(--md-dur-fast)] hover:bg-tint focus-within:bg-tint",
                i === cursor && "bg-tint [&>td:first-child]:shadow-[inset_2px_0_0_var(--md-blue)]",
                changed.has(r.id) && "md-changed",
              )}
            >
              <td className="px-5 py-3 group-hover:shadow-[inset_2px_0_0_var(--md-blue)] group-focus-within:shadow-[inset_2px_0_0_var(--md-blue)]">
                <a
                  href={`?mr=${r.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    open(r.id);
                  }}
                  className="block font-semibold text-ink no-underline hover:underline"
                >
                  {r.title}
                </a>
                <span className="num font-mono text-[12px] text-muted-ink">
                  {r.ref} · {r.repo} · by {r.author.name} ({r.author_team})
                </span>
                <span className="mt-1 block">
                  <Signals r={r} />
                </span>
              </td>
              <td className="px-2 py-3 whitespace-nowrap">
                {r.areas.map((a) => (
                  <span key={a} className="mr-1 rounded-md bg-subtle px-1.5 py-0.5 text-[12px] font-semibold">
                    {a}
                  </span>
                ))}
                <span className={cn("text-[12px]", r.envs.includes("prod") ? "font-semibold text-ink" : "text-muted-ink")}>
                  {r.envs.join(", ")}
                </span>
              </td>
              <td className="px-2 py-3 whitespace-nowrap">
                {/* Audit 7 Dec: text only; amber past half the target, red past it. */}
                <span
                  className={cn("num font-semibold", r.age_pct >= 100 ? "text-bad" : r.age_pct >= 50 ? "text-warn" : "text-ink")}
                  title={r.age_pct >= 100 ? "Past the target" : r.age_pct >= 50 ? "Past half the target" : undefined}
                >
                  {r.age_label}
                </span>
              </td>
              <td className="px-2 py-3 whitespace-nowrap">
                <Who r={r} />
              </td>
              <td className="px-2 py-3 pr-5">
                <div className="flex flex-wrap gap-1">
                  <Flags flags={r.flags} />
                </div>
              </td>
              {!compact ? (
                <td className="hidden max-w-[240px] px-2 py-3 pr-5 text-[12px] text-muted-ink 2xl:table-cell">{r.last_action}</td>
              ) : null}
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}
