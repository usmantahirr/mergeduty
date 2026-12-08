"use client";

/**
 * Toasts (design round 8 Dec): one look for every toast. 360 px, an icon, a bold title, an optional grey line and
 * one text action, vertically centred, with a close ✕. Undo toasts last 8 s with a 2 px countdown line that pauses
 * on hover or focus. Errors stay until closed and say what to do next. Sonner places and stacks them (at most 3).
 */
import { Check, Info, X } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

export const UNDO_MS = 8000;

type Kind = "success" | "error" | "info";
type Action = { label: string; onClick: () => void };

const ICON: Record<Kind, { bg: string; el: React.ReactNode }> = {
  success: { bg: "bg-good", el: <Check className="size-3.5" strokeWidth={3} aria-hidden /> },
  error: { bg: "bg-bad", el: <span aria-hidden className="text-[13px] font-bold">!</span> },
  info: { bg: "bg-action", el: <Info className="size-3.5" strokeWidth={2.5} aria-hidden /> },
};

function MdToast({
  id,
  kind,
  title,
  sub,
  action,
  countdown,
}: {
  id: string | number;
  kind: Kind;
  title: string;
  sub?: string;
  action?: Action;
  countdown?: number;
}) {
  return (
    <div
      className={cn(
        "relative flex w-[360px] max-w-[calc(100vw-32px)] items-center gap-3 overflow-hidden rounded-xl border bg-raised py-3 pr-2 pl-3.5 text-ink shadow-lg",
        kind === "error" ? "border-bad-line" : "border-line",
      )}
    >
      <span className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full text-white", ICON[kind].bg)}>
        {ICON[kind].el}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14px] leading-snug font-semibold">{title}</span>
        {sub ? <span className="line-clamp-2 text-[13px] leading-snug text-muted-ink">{sub}</span> : null}
      </span>
      {action ? (
        <button
          type="button"
          onClick={() => {
            toast.dismiss(id);
            action.onClick();
          }}
          // Design addendum: the action never wraps; the text column shrinks instead.
          className="md-hit flex-none rounded-md px-2 py-1 text-[13px] font-semibold whitespace-nowrap text-action hover:bg-tint"
        >
          {action.label}
        </button>
      ) : null}
      <button
        type="button"
        aria-label="Close"
        onClick={() => toast.dismiss(id)}
        className="md-hit inline-flex size-7 flex-none items-center justify-center rounded-md text-muted-ink hover:bg-subtle hover:text-ink"
      >
        <X className="size-3.5" aria-hidden />
      </button>
      {countdown ? (
        <span
          aria-hidden
          className="md-undo-bar absolute right-0 bottom-0 left-0 h-[2px] origin-left bg-action/70"
          style={{ animationDuration: `${countdown}ms` }}
        />
      ) : null}
    </div>
  );
}

/** Split a server message into a title and the rest: "!624 is yours. Reviewer set in GitLab." */
export function splitMessage(message: string): [string, string] {
  const m = message.match(/^(.+?[.!?])\s+(.+)$/);
  return m ? [m[1].replace(/\.$/, ""), m[2]] : [message.replace(/\.$/, ""), ""];
}

export function notify(kind: Kind, title: string, opts: { sub?: string; action?: Action; undo?: () => void } = {}) {
  const action = opts.undo ? { label: "Undo", onClick: opts.undo } : opts.action;
  const duration = kind === "error" ? Infinity : opts.undo ? UNDO_MS : 5000;
  return toast.custom(
    (id) => <MdToast id={id} kind={kind} title={title} sub={opts.sub} action={action} countdown={opts.undo ? UNDO_MS : undefined} />,
    { duration, unstyled: true },
  );
}
