"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { AnimatedContent } from "@/components/md/motion-bits";
import { useMe } from "@/components/shell/providers";
import { Button } from "@/components/ui/button";
import { type Role, useSession } from "@/lib/session";

/**
 * Sign in. Production: "Sign in with Okta" (access is granted through the company's Okta access request).
 * Phase 0 demo: the dev sign-in replaces the Okta button with "Continue as ..." (PRD D-1, AC-3).
 */
export default function SignInPage() {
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
            Today&apos;s merge master, the queue, and every destroy before it lands. Sign in with your work account.
          </p>
        </div>
        <div className="max-w-[420px] space-y-2">
          <Button size="lg" className="w-full" disabled title="Okta sign-in comes after the UI review (Phase 0 uses the demo sign-in below)">
            Sign in with Okta
          </Button>
          <div className="pt-3 text-[12px] font-semibold tracking-[0.06em] text-muted-ink uppercase">Demo sign-in</div>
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
        <p className="max-w-[420px] text-[13px] leading-relaxed text-muted-ink">
          No access yet? Request MergeDuty in Okta. Once it&apos;s approved, sign in here; a manager then adds you to a project&apos;s rotation and you&apos;ll get a Slack message.
        </p>
      </AnimatedContent>
      {/* Dot grid (static CSS, sign-in only). */}
      <div className="md-dot-grid hidden items-center justify-center bg-tint p-12 lg:flex">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/sign-in.svg" alt="" className="max-h-[70vh] w-full max-w-[560px] rounded-2xl shadow-sm ring-1 ring-line" />
      </div>
    </div>
  );
}
