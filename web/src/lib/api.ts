"use client";

/** Typed API client generated from FastAPI's OpenAPI (src/lib/api-types.ts) plus TanStack Query hooks. */
import createClient from "openapi-fetch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createElement } from "react";
import { toast } from "sonner";

import { UNDO_MS, UndoToast } from "@/components/md/undo-toast";

import type { components, paths } from "./api-types";
import { sessionHeaders, useSession } from "./session";

export type Schemas = components["schemas"];
export type ActionResult = Schemas["ActionResult"];

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

export const api = createClient<paths>({ baseUrl: API_BASE });
api.use({
  onRequest({ request }) {
    for (const [k, v] of Object.entries(sessionHeaders())) request.headers.set(k, v);
    return request;
  },
});

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function fail(status: number, error: unknown): never {
  const detail = (error as { detail?: unknown })?.detail;
  const msg = typeof detail === "string" ? detail : "Something went wrong. Try again.";
  throw new ApiError(status, msg);
}

/** Unwrap an openapi-fetch result, throwing ApiError with the server's message. */
export async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (error !== undefined || data === undefined) fail(response.status, error);
  return data as T;
}

/** Query key includes the role so switching roles refetches with the new permissions. */
export function useKey(...parts: unknown[]) {
  const { role, person } = useSession();
  return [role, person, ...parts];
}

export function useApiQuery<T>(key: unknown[], fn: () => Promise<T>, opts: { enabled?: boolean } = {}) {
  const k = useKey(...key);
  return useQuery({ queryKey: k, queryFn: fn, enabled: opts.enabled ?? true, retry: false });
}

/** Run an action, show the toast (with Undo when the server offers it) and refresh everything. */
export function useAction<V>(fn: (v: V) => Promise<ActionResult>, opts: { quiet?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess(res) {
      qc.invalidateQueries();
      if (opts.quiet || res.preview) return;
      const notify = res.notify?.length ? ` Notified: ${res.notify.join(", ")}.` : "";
      const token = res.undo_token;
      if (!token) {
        toast.success(res.message, { description: notify || undefined, duration: 5000 });
        return;
      }
      const undo = async () => {
        try {
          await unwrap(api.POST("/api/undo/{token}", { params: { path: { token } } }));
          qc.invalidateQueries();
          toast("Undone.");
        } catch (e) {
          toast.error((e as Error).message);
        }
      };
      toast.custom(
        (id) => createElement(UndoToast, { id, message: res.message, description: notify.trim() || undefined, onUndo: undo }),
        { duration: UNDO_MS },
      );
    },
    onError(e) {
      toast.error((e as Error).message);
    },
  });
}
