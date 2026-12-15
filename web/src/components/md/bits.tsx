"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import type { Schemas } from "@/lib/api";
import NumberFlow from "@number-flow/react";
import type { HelpId } from "@/help/registry";
import { HelpButton } from "./help";

export type PersonRef = Schemas["PersonRef"];
export type Flag = Schemas["Flag"];

/** A plain panel: white, one border colour, 12px radius, no shadow. */
export function Panel({ className, children, ...rest }: React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("rounded-lg border border-line bg-panel", className)} {...rest}>
      {children}
    </section>
  );
}

/**
 * The one panel header (audit H1, H2): title, a short count or status, actions, and the "?" always last on the
 * title row. Explanations belong in the help popover, not in the header.
 */
export function PanelHeader({
  title,
  meta,
  children,
  help,
  icon,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  children?: React.ReactNode;
  help: HelpId;
  /** A 16 px stroke icon in text-2 before the title (design round 8 Dec). */
  icon?: React.ReactNode;
}) {
  const m = typeof meta === "string" ? meta.replace(/^·\s*/, "") : meta;
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2.5 sm:px-5">
      <h2 className="t-card flex min-w-0 items-center gap-2 wrap-anywhere">
        {icon ? <span className="text-muted-ink [&_svg]:size-4">{icon}</span> : null}
        {title}
      </h2>
      {m ? <span className="num t-helper">{m}</span> : null}
      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {children}
        <HelpButton id={help} />
      </div>
    </div>
  );
}

export function PageHeader({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end gap-x-5 gap-y-3">
      <div className="mr-auto min-w-0">
        <h1 className="dawn-title">{title}</h1>
        {sub ? <p className="num t-helper mt-1 max-w-[70ch] text-pretty">{sub}</p> : null}
      </div>
      {children ? <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  );
}

export function Avatar({ person, size = 28, variant = "default" }: { person: PersonRef | null | undefined; size?: number; variant?: "default" | "master" | "muted" }) {
  if (!person) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-full border border-dashed border-line text-[11px] text-muted-ink"
        style={{ width: size, height: size }}
        aria-hidden
      >
        ?
      </span>
    );
  }
  // One illustrated portrait per team member (crew.svg, 10 across); authors from other teams keep initials.
  const portrait = ["dee", "eli", "fay", "gus", "hal", "ivy", "bo", "cy", "ada", "max"].indexOf(person.id);
  if (portrait >= 0) return (
    <span role="img" aria-label={person.full_name} title={person.full_name} className="inline-block shrink-0 rounded-full"
      style={{width: size, height: size, background: "url(/crew.svg) " + (portrait * 100 / 9) + "% center / 1000% 100%"}} />
  );
  // An avatar is a picture: the initials are drawn (CSS content), the name is its accessible label and tooltip.
  return (
    <span
      role="img"
      aria-label={person.full_name}
      title={person.full_name}
      data-initials={person.initials}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold before:content-[attr(data-initials)]",
        variant === "master" && "bg-navy text-navy-ink dark:bg-action dark:text-on-action",
        variant === "default" && "bg-tint-2 text-pill-ink",
        variant === "muted" && "bg-subtle text-muted-ink",
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) }}
    />
  );
}

export function PersonChip({ person, variant }: { person: PersonRef | null | undefined; variant?: "default" | "master" | "muted" }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Avatar person={person} size={22} variant={variant} />
      <span className="text-[13px] text-ink">{person?.name ?? "Unassigned"}</span>
    </span>
  );
}

const TONES: Record<string, string> = {
  red: "bg-bad-soft text-bad",
  amber: "bg-warn-soft text-warn",
  blue: "bg-tint text-pill-ink",
  green: "bg-good-soft text-good",
  grey: "bg-subtle text-muted-ink",
};

export function FlagChip({ flag }: { flag: Flag }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap", TONES[flag.tone] ?? TONES.grey)}>
      {flag.label}
    </span>
  );
}

export function Tag({ children, tone = "grey" }: { children: React.ReactNode; tone?: keyof typeof TONES }) {
  return <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-[12px] font-semibold", TONES[tone])}>{children}</span>;
}

const RISK: Record<string, string> = {
  Critical: "bg-bad text-white dark:text-[#1a0000]",
  High: "bg-bad-soft text-bad",
  Medium: "bg-warn-soft text-warn",
  Low: "bg-subtle text-muted-ink",
};

export function RiskChip({ level }: { level: string }) {
  return <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-bold whitespace-nowrap", RISK[level])}>{level}</span>;
}

/** A live number: digits slide to the new value when the data changes; static on first load and under reduced
 * motion (NumberFlow respects it). */
export function LiveNumber({ value }: { value: number }) {
  return <NumberFlow value={value} className="num" willChange />;
}

export function MrLink({ id, children, className }: { id: string; children: React.ReactNode; className?: string }) {
  const params = new URLSearchParams(useSearchParams().toString());
  params.set("mr", id);
  params.delete("action");
  return (
    <Link href={"?" + params} scroll={false} className={className}>
      {children}
    </Link>
  );
}

/** Why a button next to it is off (QA 8 Dec #5). Renders nothing when there is no reason. */
export function Why({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return <span className="text-[12px] text-muted-ink">{children}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-8 text-center text-[13px] text-muted-ink">{children}</p>;
}

export function ErrorState({ error }: { error: unknown }) {
  const e = error as { status?: number; message?: string };
  const text =
    e?.status === 403
      ? "Your account doesn’t have access to this page."
      : e?.message?.includes("fetch")
        ? "We couldn’t load this data. Check your connection and try again."
        : (e?.message ?? "Something went wrong.");
  return (
    <div role="alert" className="rounded-lg border border-line bg-panel px-5 py-10 text-center text-[14px] text-muted-ink">
      <p>{text}</p>
      {e?.status !== 403 && <button className="md-hit mt-2 font-semibold text-action" onClick={() => window.location.reload()}>Reload page</button>}
    </div>
  );
}

/** Performance pass: the skeleton shows only if data takes over 150 ms, so fast pages never flash. No spinner. */
export function Loading({ rows = 3 }: { rows?: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 150);
    return () => clearTimeout(t);
  }, []);
  if (!show) return <div aria-busy className="min-h-16" />;
  return (
    <div className="space-y-3" role="status" aria-busy>
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-16 rounded-lg bg-inset motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

/** Ranked figures in one panel, separated by dividers (not equal tiles). */
export function FigureList({ items, onSelect }: { items: Schemas["Kpi"][]; onSelect?: Record<string, () => void> }) {
  const tone: Record<string, string> = { bad: "text-bad", warn: "text-warn", good: "text-good", neutral: "text-ink" };
  return (
    <dl className="divide-y divide-line">
      {items.map((k) => (
        <div key={k.key} className="flex items-baseline gap-3 px-4 py-3 sm:px-5">
          <dt className="mr-auto min-w-0">
            <div className="text-[13px] font-medium text-muted-ink">
              {onSelect?.[k.key] ? (
                <button type="button" className="font-medium text-action hover:underline" onClick={onSelect[k.key]}>
                  {k.label}
                </button>
              ) : (
                k.label
              )}
            </div>
            {k.note ? <div className="num text-[12px] text-muted-ink">{k.note}</div> : null}
          </dt>
          <dd className={cn("num shrink-0 text-[22px] font-bold tracking-[-0.01em] whitespace-nowrap", tone[k.tone ?? "neutral"] ?? "text-ink")}>
            {typeof k.numeric === "number" && /^\d+$/.test(k.value) ? <LiveNumber value={k.numeric} /> : k.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
