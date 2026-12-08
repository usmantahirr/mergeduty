"use client";

/**
 * Lists that read as lists (design round 8 Dec): the title and its subline sit 2 px apart, items are 2 px apart with
 * 10 px padding (a 22 px rhythm), and each group starts with 24 px of space and a divider. Title 14/600 text-1,
 * subline 12/400 text-3; an icon on the left to scan by; hover and selected tints; a 2 px focus ring. Used by the
 * Templates list, Settings, Connections, Profile and menus.
 */
import Link from "next/link";

import { cn } from "@/lib/utils";

export function ListGroup({ label, children, className }: { label?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={typeof label === "string" ? label : undefined} className={cn("flex flex-col border-t border-line pt-6 first:border-0 first:pt-2", className)}>
      {label ? <span className="t-group mb-2 px-2.5">{label}</span> : null}
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

/** The two lines of a list row: the title leads, the subline stays quiet. */
export function ListText({ title, sub, selected, badge }: { title: React.ReactNode; sub?: React.ReactNode; selected?: boolean; badge?: React.ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-center justify-between gap-2">
        <span className="min-w-0 text-[14px] leading-5 font-semibold text-ink">{title}</span>
        {badge ? <span className="shrink-0 whitespace-nowrap">{badge}</span> : null}
      </span>
      {sub ? <span className={cn("text-[12px] leading-4", selected ? "text-muted-ink" : "text-faint-ink")}>{sub}</span> : null}
    </span>
  );
}

export function ListItem({
  icon,
  title,
  sub,
  badge,
  selected,
  onClick,
  href,
  hint,
}: {
  /** Shown on hover only (text audit rule 4: helper lines go into tooltips). */
  hint?: string;
  icon?: React.ReactNode;
  title: React.ReactNode;
  sub?: React.ReactNode;
  badge?: React.ReactNode;
  selected?: boolean;
  onClick?: () => void;
  href?: string;
}) {
  const cls = cn(
    "flex w-full items-start gap-3 rounded-lg px-2.5 py-2.5 text-left no-underline outline-none",
    "focus-visible:ring-2 focus-visible:ring-action",
    selected ? "bg-tint" : "hover:bg-hover",
  );
  const body = (
    <>
      {icon ? <span className="mt-0.5 shrink-0 text-muted-ink [&_svg]:size-4">{icon}</span> : null}
      <ListText title={title} sub={sub} selected={selected} badge={badge} />
    </>
  );
  if (href) {
    return (
      <Link href={href} title={hint} aria-current={selected ? "page" : undefined} className={cls}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" title={hint} aria-current={selected ? "page" : undefined} onClick={onClick} className={cls}>
      {body}
    </button>
  );
}
