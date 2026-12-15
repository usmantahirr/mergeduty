"use client";

/**
 * Every manager action shows who will be notified before it runs (DASHBOARD.md). The action is called once
 * with preview: true (the server runs it on a copy and lists the recipients), then for real on confirm.
 */
import { useEffect, useRef, useState } from "react";

import { ScheduleImpact } from "@/components/rotation/schedule-impact";
import { HoldButton } from "@/components/md/motion-bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { type ActionResult, useAction } from "@/lib/api";

export function ConfirmAction({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  run,
  children,
  destructive,
  hold,
  ready = true,
  inputsKey = "",
  readyHint = "Complete the form to preview the changes.",
  renderImpact,
  onStage,
  onSaved,
  schedule = false,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  body?: React.ReactNode;
  confirmLabel: string;
  run: (preview: boolean, version?: number) => Promise<ActionResult>;
  children?: React.ReactNode;
  destructive?: boolean;
  /** Hold to confirm instead of a click (removing someone from the pool). */
  hold?: boolean;
  /** False while the form inside is incomplete: no preview, confirm disabled. */
  ready?: boolean;
  /** Changes whenever the form inside changes, so the preview is re-run. */
  inputsKey?: string;
  readyHint?: string;
  /** Use structured decision details instead of repeating the generic preview prose. */
  onStage?: () => void;
  onSaved?: () => void;
  schedule?: boolean;
  renderImpact?: (preview: ActionResult) => React.ReactNode;
}) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: ActionResult; error?: string }>();
  const key = JSON.stringify([inputsKey, attempt]);
  const preview = result?.key === key ? result.data : undefined;
  const previewError = result?.key === key ? result.error : undefined;
  const busy = useRef(false);
  const action = useAction((version: number | undefined) => run(false, version), { inlineErrors: true });
  function submit() {
    if (!preview || busy.current || !ready) return;
    busy.current = true;
    action.mutate(preview.version ?? undefined, {
      onSuccess: () => { onSaved?.(); onOpenChange(false); },
      onError: (error) => setResult({ key, error: error.message }),
      onSettled: () => { busy.current = false; },
    });
  }

  useEffect(() => {
    setResult(undefined);
    if (!open || !ready) return;
    let current = true;
    const timer = setTimeout(() => {
      run(true)
        .then(data => { if (current) setResult({ key, data }); })
        .catch((e: Error) => { if (current) setResult({ key, error: e.message }); });
    }, 140);
    return () => { current = false; clearTimeout(timer); };
    // Inputs affecting the action are part of inputsKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, key]);

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy.current) onOpenChange(o); }}>
      <DialogContent className={schedule ? "sm:max-w-2xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle className={schedule ? "text-lg leading-snug font-semibold" : undefined}>{title}</DialogTitle>
          {body ? <DialogDescription asChild><div className="text-[13px] leading-relaxed text-muted-ink">{body}</div></DialogDescription> : null}
        </DialogHeader>
        {children && <fieldset disabled={action.isPending} className="grid min-w-0 gap-4">{children}</fieldset>}
        <div className={schedule ? "text-[13px] text-ink" : "rounded-lg bg-subtle px-3 py-3 text-[13px] leading-relaxed text-ink"}>
          {!ready ? (
            <span className="text-muted-ink">{readyHint}</span>
          ) : previewError ? (
            <div role="alert" className="space-y-2 text-bad">
              <p>{previewError}</p>
              <Button variant="outline" size="sm" onClick={() => retry(n => n + 1)}>Refresh preview</Button>
            </div>
          ) : !preview ? (
            <span role="status" className="text-muted-ink">Checking changes and recipients…</span>
          ) : (
            preview.plan ? <ScheduleImpact plan={preview.plan} message={schedule && !onStage && !onSaved ? preview.message : undefined} /> : renderImpact ? (
              <div role="status" className="space-y-1">
                {renderImpact(preview)}
                <p className="text-muted-ink">{preview.notify?.length
                  ? "Recipients now · " + preview.notify.join(", ")
                  : "No notifications will be sent."}</p>
              </div>
            ) : <Impact preview={preview} />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={action.isPending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {onStage && <Button variant="outline" disabled={!preview || action.isPending} onClick={onStage}>Add to draft</Button>}
          {hold ? (
            <HoldButton
              disabled={!ready || !preview || !!previewError || action.isPending}
              onConfirm={submit}
            >
              {`Hold to ${confirmLabel.charAt(0).toLowerCase()}${confirmLabel.slice(1)}`}
            </HoldButton>
          ) : (
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={!ready || !preview || !!previewError || action.isPending}
            onClick={submit}
          >
            {action.isPending ? "Saving…" : confirmLabel}
          </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Impact({ preview }: { preview: ActionResult }) {
  const groups = new Map<string, string[]>();
  const summary: string[] = [];
  for (const line of preview.details ?? []) {
    const group = line.startsWith("Path · ") ? "Affected paths"
      : line.startsWith("@") ? "Author comment"
      : /^!\d+ follow-up/.test(line) ? "Escalation follow-ups"
      : /^!\d+ skipped/.test(line) ? "Skipped"
      : /^!\d+/.test(line) ? "Merge requests"
      : line.includes(" / ") && line.includes(" → ") ? "Changed duty dates"
      : line.includes("calendar unreadable") ? "Calendar checks" : "";
    if (!group) summary.push(line);
    else groups.set(group, [...(groups.get(group) ?? []), line]);
  }
  const recipients = preview.notify ?? [];
  if (recipients.length) groups.set("Recipients now", recipients);
  return (
    <div className="space-y-2 [overflow-wrap:anywhere]">
      <div role="status">
        <p className="font-semibold">{summary[0] ?? "On confirmation"}</p>
        {summary.slice(1).map((line, i) => <p key={i}>{line}</p>)}
        {!groups.has("Author comment") && !summary.some(line => line.includes("on duty ·")) &&
          <p className="text-muted-ink">Expected result · {preview.message}</p>}
      </div>
      {Array.from(groups, ([name, rows]) => (
        <details key={name} open={rows.length <= 2 || name === "Author comment"} className="border-t border-line pt-2">
          <summary className="cursor-pointer font-medium">{name}{name !== "Author comment" && " · " + rows.length}</summary>
          <ul className="mt-1 space-y-1 text-muted-ink">{rows.map((row, i) =>
            <li className="whitespace-pre-wrap" key={i}>{row}</li>)}</ul>
        </details>
      ))}
      {!recipients.length && <p className="text-muted-ink">No notifications now.</p>}
    </div>
  );
}
