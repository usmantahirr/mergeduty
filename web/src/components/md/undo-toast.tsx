"use client";

/** Undo toast body: message, who was notified, an Undo button and a bar that empties over the undo window. */
import { motion, useReducedMotion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

export const UNDO_MS = 30000;

export function UndoToast({
  id,
  message,
  description,
  onUndo,
}: {
  id: string | number;
  message: string;
  description?: string;
  onUndo: () => void;
}) {
  const reduce = useReducedMotion();
  return (
    <div className="relative w-[356px] max-w-[calc(100vw-32px)] overflow-hidden rounded-lg border border-line bg-surface p-4 pr-3 text-[13px] text-ink shadow-lg">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{message}</div>
          {description ? <div className="mt-0.5 text-muted-ink">{description}</div> : null}
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            toast.dismiss(id);
            onUndo();
          }}
        >
          Undo
        </Button>
      </div>
      {reduce ? null : (
        <motion.div
          aria-hidden
          className="absolute bottom-0 left-0 h-[3px] bg-action"
          initial={{ width: "100%" }}
          animate={{ width: "0%" }}
          transition={{ duration: UNDO_MS / 1000, ease: "linear" }}
        />
      )}
    </div>
  );
}
