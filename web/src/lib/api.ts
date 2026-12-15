"use client";

/** Typed API client generated from FastAPI's OpenAPI (src/lib/api-types.ts) plus TanStack Query hooks. */
import createClient from "openapi-fetch";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notify, splitMessage } from "./notify";

import type { components, paths } from "./api-types";
import { sessionHeaders, useSession } from "./session";

export type Schemas = components["schemas"];
export type ActionResult = Schemas["ActionResult"];

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

// Phase 1 sign-in: the session is an HttpOnly cookie, so every call sends credentials; changes also carry the CSRF
// token from the readable `mergeduty_csrf` cookie. In AUTH_MODE=dev the role-switcher headers are used instead.
export const api = createClient<paths>({ baseUrl: API_BASE, credentials: "include" });

export function csrfToken(): string {
  if (typeof document === "undefined") return "";
  return document.cookie.match(/(?:^|; )mergeduty_csrf=([^;]+)/)?.[1] ?? "";
}

api.use({
  onRequest({ request }) {
    for (const [k, v] of Object.entries(sessionHeaders())) request.headers.set(k, v);
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) request.headers.set("X-CSRF-Token", csrfToken());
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

/** `keepPrevious`: while new parameters load (Insights period, filters), keep showing the last answer. */
export function useApiQuery<T>(key: unknown[], fn: () => Promise<T>, opts: { enabled?: boolean; keepPrevious?: boolean } = {}) {
  const k = useKey(...key);
  return useQuery({
    queryKey: k,
    queryFn: fn,
    enabled: opts.enabled ?? true,
    retry: false,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
  });
}

/** Run an action, show the toast (with Undo when the server offers it) and refresh everything. Errors stay until
 * closed and offer to try again; nothing was changed when an action fails. */
export function useAction<V>(fn: (v: V) => Promise<ActionResult>, opts: { quiet?: boolean; inlineErrors?: boolean } = {}) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: fn,
    onSuccess(res) {
      qc.invalidateQueries();
      if (opts.quiet || res.preview) return;
      const [title, rest] = splitMessage(res.message);
      const told = res.notify?.length ? `Told ${res.notify.join(", ")}.` : "";
      const sub = [rest, told].filter(Boolean).join(" ") || undefined;
      const token = res.undo_token;
      if (!token) {
        notify("success", title, { sub });
        return;
      }
      notify("success", title, {
        sub,
        undo: async () => {
          try {
            await unwrap(api.POST("/api/undo/{token}", { params: { path: { token } } }));
            qc.invalidateQueries();
            notify("info", "Undone", { sub: "Everything is back as it was." });
          } catch (e) {
            notify("error", "Couldn't undo", { sub: `${(e as Error).message} The 8 seconds may have passed.` });
          }
        },
      });
    },
    onError(e, vars) {
      if (opts.inlineErrors) return;
      notify("error", (e as Error).message.replace(/\.$/, ""), {
        sub: "Nothing was changed.",
        action: { label: "Try again", onClick: () => m.mutate(vars) },
      });
    },
  });
  return m;
}
