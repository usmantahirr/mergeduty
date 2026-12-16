"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { ArrowRight } from "lucide-react";
import { AuthFrame } from "@/components/shell/auth-frame";
import { Avatar } from "@/components/md/bits";
import { useState } from "react";

import { useAuthMode, useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap, useApiQuery } from "@/lib/api";
import { type Role, useSession } from "@/lib/session";

/**
 * Sign in. Phase 1 (AUTH_MODE=password, PRD Decisions 8 Dec): email and password, then the two-step code if the
 * person turned it on. Accounts come from a manager's invite; there is no self sign-up and no email reset.
 * AUTH_MODE=dev highlights the current duty pair alongside managers.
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
    try {
      const { error: err, response } = await api.POST("/api/auth/login", { body: { email, password, code } });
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
    } catch {
      setError("Couldn’t reach MergeDuty. Check your connection and try again.");
    } finally {
      setBusy(false);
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
          <Input id="code" required autoComplete="one-time-code" autoFocus placeholder="123456 or a recovery code" value={code} onChange={(e) => setCode(e.target.value)} />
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
  const today = useApiQuery(["today"], () => unwrap(api.GET("/api/today")), { enabled: mode === "dev" && !!me });
  const pair = today.data?.today;
  const engineers = me?.personas.engineer ?? [];
  const choices = [
    ...(me?.personas.manager ?? []).map(person => ({ role: "manager" as const, person, note: "Manager · coverage and decisions" })),
    ...engineers.map(person => ({ role: "engineer" as const, person, note:
      person.id === pair?.master?.id ? "On duty · own the review queue" :
      person.id === pair?.secondary?.id ? "Backup · support urgent reviews" : "Engineer · check your shifts" })),
    ...(me?.personas.admin ?? []).map(person => ({ role: "admin" as const, person, note: "Admin · manage access" })),
  ];
  const featured = choices.filter(o => o.role === "manager" || (o.role === "engineer" &&
    (o.person.id === pair?.master?.id || o.person.id === pair?.secondary?.id)));
  const others = choices.filter(o => !featured.includes(o));
  const choice = ({ role, person, note }: typeof choices[number]) => (
    <button className="dawn-persona" key={role + person.id} onClick={() => go(role, person.id)}>
      <Avatar person={person} size={38} />
      <span className="min-w-0 flex-1">
        <strong className="block font-semibold">{person.full_name}</strong>
        <span className="text-[13px] text-muted-ink">{note}</span>
      </span>
      <ArrowRight size={17} aria-hidden />
    </button>
  );
  return (
    <AuthFrame>
      {mode === "password" ? <>
        <h1 className="dawn-title">Sign in to your team</h1>
        <PasswordForm />
        <p className="text-sm text-muted-ink">New here? Ask your manager for an invitation.</p>
      </> : <>
        <div>
          <p className="dawn-date mb-2">Demo workspace</p>
          <h1 className="dawn-title">Choose a demo account</h1>
          <p className="mt-2 text-sm text-muted-ink">Review an MR as an engineer or plan coverage as a manager. Changes stay in the demo.</p>
        </div>
        <div className="divide-y divide-line">
          {featured.map(choice)}
          {others.length > 0 && <details open={!featured.length}>
            <summary className="cursor-pointer py-3 text-sm font-semibold text-action">More accounts · {others.length}</summary>
            {others.map(choice)}
          </details>}
        </div>
      </>}
    </AuthFrame>
  );
}
