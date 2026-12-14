"use client";

/**
 * Every manager action shows who will be notified before it runs (DASHBOARD.md). The action is called once
 * with preview: true (the server runs it on a copy and lists the recipients), then for real on confirm.
 */
import { useEffect, useState } from "react";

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
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  body?: React.ReactNode;
  confirmLabel: string;
  run: (preview: boolean) => Promise<ActionResult>;
  children?: React.ReactNode;
  destructive?: boolean;
  /** Hold to confirm instead of a click (removing someone from the pool). */
  hold?: boolean;
  /** False while the form inside is incomplete: no preview, confirm disabled. */
  ready?: boolean;
  /** Changes whenever the form inside changes, so the preview is re-run. */
  inputsKey?: string;
}) {
  const [preview, setPreview] = useState<ActionResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const action = useAction(() => run(false));

  useEffect(() => {
    if (!open || !ready) {
      setPreview(null);
      return;
    }
    setPreview(null);
    setPreviewError(null);
    let current = true;
    run(true)
      .then(result => { if (current) setPreview(result); })
      .catch((e: Error) => { if (current) setPreviewError(e.message); });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ready, inputsKey]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {body ? <DialogDescription asChild><div className="text-[13px] leading-relaxed text-muted-ink">{body}</div></DialogDescription> : null}
        </DialogHeader>
        {children}
        <div className="rounded-md bg-subtle px-3 py-2.5 text-[13px] leading-relaxed text-ink">
          {!ready ? (
            <span className="text-muted-ink">Fill in the form to see who will be told.</span>
          ) : previewError ? (
            <span className="text-bad">{previewError}</span>
          ) : preview === null ? (
            <span className="text-muted-ink">Checking who will be told…</span>
          ) : (
            <>
              <strong className="font-semibold">On confirm:</strong> {preview.message}
              {preview.details?.length ? (
                <ul className="num my-1.5 max-h-[180px] space-y-0.5 overflow-y-auto font-mono text-[12px]">
                  {preview.details.map((d) => <li key={d}>{d}</li>)}
                </ul>
              ) : null}
              <br />
              <span className="text-muted-ink">
                {preview.notify?.length ? `Notified: ${preview.notify.join(", ")}.` : "Nobody is notified."} Recorded in
                the audit log. Undo for 30 seconds.
              </span>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {hold ? (
            <HoldButton
              disabled={!ready || !preview || !!previewError || action.isPending}
              onConfirm={() => action.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
            >
              {`Hold to ${confirmLabel.charAt(0).toLowerCase()}${confirmLabel.slice(1)}`}
            </HoldButton>
          ) : (
          <Button
            variant={destructive ? "destructive" : "default"}
            disabled={!ready || !preview || !!previewError || action.isPending}
            onClick={() => action.mutate(undefined, { onSuccess: () => onOpenChange(false) })}
          >
            {confirmLabel}
          </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
