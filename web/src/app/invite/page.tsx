"use client";

/**
 * Accept an invite, a reset link or the first-start setup link (sign-in phase 1): set a password, then you're signed
 * in. AC-2/AC-3 read "first sign-in" as accepting the invite: a new account is an engineer outside the pool until a
 * manager adds them. The link works once and for 72 hours; the rules are checked on the server.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap, useApiQuery } from "@/lib/api";

const TITLE: Record<string, string> = {
  invite: "Set your password",
  reset: "Set a new password",
  setup: "Set up the first admin",
};

function InviteInner() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const qc = useQueryClient();
  const link = useApiQuery(["auth-link", token], () => unwrap(api.GET("/api/auth/link/{token}", { params: { path: { token } } })), { enabled: !!token });
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const l = link.data;
  const mismatch = again.length > 0 && again !== password;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mismatch) return;
    setBusy(true);
    setError("");
    const { error: err, response } = await api.POST("/api/auth/link/{token}", { params: { path: { token } }, body: { password } });
    setBusy(false);
    if (response.ok) {
      qc.clear();
      router.replace("/");
      return;
    }
    const detail = (err as { detail?: unknown })?.detail;
    setError(typeof detail === "string" ? detail : "Something went wrong. Try again.");
  };
  return (
    <div className="flex min-h-dvh items-center justify-center bg-ground px-6 py-12">
      <div className="flex w-full max-w-[420px] flex-col gap-6 rounded-xl border border-line bg-panel p-8">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mergeduty-icon.svg" alt="" width={32} height={32} className="rounded-md" />
          <span className="text-[17px] font-bold">MergeDuty</span>
        </div>
        {!token ? (
          <p className="text-[14px] text-muted-ink">This page needs the link a manager sent you.</p>
        ) : !l ? (
          <p className="text-[14px] text-muted-ink">{link.error ? "This link couldn't be checked. Try again." : "Checking the link…"}</p>
        ) : l.problem ? (
          <div className="flex flex-col gap-2">
            <h1 className="t-page">This link can&apos;t be used</h1>
            <p className="text-[14px] text-muted-ink">{l.problem}</p>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <div>
              <h1 className="t-page">{TITLE[l.kind] ?? TITLE.invite}</h1>
              <p className="mt-1 text-[14px] text-muted-ink">
                {l.name ? `${l.name} · ` : ""}
                {l.email}
              </p>
            </div>
            <input type="email" autoComplete="username" value={l.email} readOnly hidden />
            <div className="space-y-1.5">
              <Label htmlFor="pw">New password</Label>
              <Input id="pw" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="pw-hint" />
              <p id="pw-hint" className="t-meta">
                At least 12 characters. Not a common password, and not your name or email.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw2">Type it again</Label>
              <Input id="pw2" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={mismatch} />
              {mismatch ? <p className="text-[13px] font-semibold text-bad">The two passwords don&apos;t match.</p> : null}
            </div>
            {error ? (
              <p role="alert" className="text-[13px] font-semibold text-bad">
                {error}
              </p>
            ) : null}
            <Button size="lg" type="submit" disabled={busy || mismatch || password.length < 12}>
              Set password and sign in
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense>
      <InviteInner />
    </Suspense>
  );
}
