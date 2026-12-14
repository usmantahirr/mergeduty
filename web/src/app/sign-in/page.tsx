"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { AnimatedContent } from "@/components/md/motion-bits";
import { useState } from "react";

import { useAuthMode, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import { type Role, useSession } from "@/lib/session";

/**
 * Sign in. Phase 1 (AUTH_MODE=password, PRD Decisions 8 Dec): email and password, then the two-step code if the
 * person turned it on. Accounts come from a manager's invite; there is no self sign-up and no email reset.
 * AUTH_MODE=dev keeps the demo's "Continue as ..." list. Okta is phase 2.
 */
function PasswordForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error: err, response } = await api.POST("/api/auth/login", { body: { email, password, code } });
    setBusy(false);
    if (response.ok) {
      qc.clear();
      router.replace("/");
      return;
    }
    const detail = (err as { detail?: unknown })?.detail;
    if (detail && typeof detail === "object" && "needs_code" in detail) {
      setNeedsCode(true);
      setError(code ? String((detail as { message?: string }).message ?? "") : "");
    } else {
      setError(typeof detail === "string" ? detail : "Something went wrong. Try again.");
    }
  };
  return (
    <form onSubmit={submit} className="flex max-w-[420px] flex-col gap-4" aria-describedby={error ? "signin-error" : undefined}>
      <div className="space-y-1.5">
        <Label htmlFor="email">Work email</Label>
        <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={needsCode} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} disabled={needsCode} />
      </div>
      {needsCode ? (
        <div className="space-y-1.5">
          <Label htmlFor="code">Code from your authenticator app</Label>
          <Input id="code" inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="123456 or a recovery code" value={code} onChange={(e) => setCode(e.target.value)} />
        </div>
      ) : null}
      {error ? (
        <p id="signin-error" role="alert" className="text-[13px] font-semibold text-bad">
          {error}
        </p>
      ) : null}
      <Button size="lg" type="submit" disabled={busy}>
        {needsCode ? "Verify and sign in" : "Sign in"}
      </Button>
      <p className="text-[13px] text-muted-ink">Forgot your password? Ask a manager for a reset link.</p>
    </form>
  );
}

export default function SignInPage() {
  const mode = useAuthMode();
  const me = useMe();
  const router = useRouter();
  const qc = useQueryClient();
  const { setSession } = useSession();
  const go = (role: Role, person: string) => {
    setSession({ role, person });
    qc.invalidateQueries();
    router.push("/");
  };
  const managers = me?.personas?.manager ?? [];
  const engineers = me?.personas?.engineer ?? [];
  const admins = me?.personas?.admin ?? [];
  const options: { role: Role; id: string; label: string; note: string }[] = [
    ...managers.map((p) => ({ role: "manager" as Role, id: p.id, label: p.full_name, note: admins.some((a) => a.id === p.id) ? "manager and admin" : "manager" })),
    ...engineers.slice(0, 4).map((p) => ({ role: "engineer" as Role, id: p.id, label: p.full_name, note: "engineer" })),
    ...engineers.filter((p) => p.id === "nia").map((p) => ({ role: "engineer" as Role, id: p.id, label: p.full_name, note: "engineer, not in a rotation yet" })),
    ...admins.map((p) => ({ role: "admin" as Role, id: p.id, label: p.full_name, note: "as admin only" })),
  ];
  const seen = new Set<string>();
  const unique = options.filter((o) => {
    const k = `${o.role}:${o.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <div className="grid min-h-dvh bg-panel lg:grid-cols-2">
      <AnimatedContent className="flex flex-col justify-center gap-8 px-8 py-12 sm:px-16">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mergeduty-icon.svg" alt="" width={36} height={36} className="rounded-md" />
          <span className="text-[18px] font-bold">MergeDuty</span>
        </div>
        <div className="max-w-[480px]">
          <h1 className="text-[34px] leading-tight font-bold tracking-[-0.02em]">One owner for every merge request, every day.</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-ink">
            Who is on duty today, the queue, and every destroy before it lands.
          </p>
        </div>
        {mode === "password" ? (
          <PasswordForm />
        ) : (
        <div className="max-w-[420px] space-y-2">
          <div className="text-[12px] font-semibold tracking-[0.06em] text-muted-ink uppercase">Demo sign-in</div>
          <div className="divide-y divide-line-soft rounded-md border border-line">
            {unique.map((o) => (
              <button
                key={`${o.role}-${o.id}`}
                type="button"
                onClick={() => go(o.role, o.id)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[14px] hover:bg-subtle"
              >
                <span className="font-semibold">Continue as {o.label}</span>
                <span className="text-[12px] text-muted-ink">{o.note}</span>
              </button>
            ))}
          </div>
        </div>
        )}
        <p className="max-w-[420px] text-[13px] leading-relaxed text-muted-ink">
          No account yet? A manager adds you in People and pool and sends you an invite link to set your password.
        </p>
      </AnimatedContent>
      {/* Dot grid (static CSS, sign-in only). */}
      <div className="md-dot-grid hidden items-center justify-center bg-tint p-12 lg:flex">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sign-in.svg" alt="" className="max-h-[70vh] w-full max-w-[560px] rounded-2xl shadow-sm ring-1 ring-line dark:hidden" />
        {/* Research 8 Dec: no white glare in dark mode; same drawing on the card surface, lines lightened. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sign-in-dark.svg" alt="" className="hidden max-h-[70vh] w-full max-w-[560px] rounded-2xl opacity-90 ring-1 ring-line dark:block" />
      </div>
    </div>
  );
}
