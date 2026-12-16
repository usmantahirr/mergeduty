"use client";

/**
 * Profile (design round 8 Dec, board "Profile"): who you are, your next duty days, how MergeDuty finds you, what it
 * sends you (per-message switches the notifier respects), your own last 30 days, and appearance. Everything shown
 * comes from /api/profile for the signed-in person; the switches are stored server-side, appearance in this browser.
 */
import { Lock } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";

import { BentoGrid, BentoItem } from "@/components/md/bento";
import { AccountCard } from "@/components/profile/account-card";
import { can, useAuthMode, useMe } from "@/components/shell/providers";
import { Avatar, ErrorState, Loading, Panel, PanelHeader } from "@/components/md/bits";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { HelpId } from "@/help/registry";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { useSidebarMode } from "@/lib/sidebar";
import { cn } from "@/lib/utils";

function Card({ title, help, children }: { title: string; help: HelpId; children: React.ReactNode }) {
  return (
    <Panel>
      <PanelHeader help={help} title={title} />
      <div className="flex flex-col gap-3 px-5 py-4 text-[14px]">{children}</div>
    </Panel>
  );
}

function Segmented({ label, options, value, onPick }: { label: string; options: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="min-w-[72px] text-[13px] font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-lg bg-subtle p-[3px]">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={o === value}
            onClick={() => onPick(o)}
            className={cn("min-h-[30px] rounded-md px-3 text-[12px] font-semibold", o === value ? "bg-panel text-ink shadow-xs" : "text-muted-ink")}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

const DOT: Record<string, string> = { ok: "bg-good", warn: "bg-warn-strong", off: "bg-muted-ink/50" };

export default function ProfilePage() {
  const me = useMe();
  const q = useApiQuery(["profile"], () => unwrap(api.GET("/api/profile")));
  const pref = useAction((b: Schemas["PrefBody"]) => unwrap(api.PUT("/api/profile/notifications", { body: b })));
  const testDm = useAction(() => unwrap(api.POST("/api/profile/test-dm")));
  const { theme, setTheme } = useTheme();
  const [sidebar, setSidebar] = useSidebarMode();
  const router = useRouter();
  const qc = useQueryClient();
  const mode = useAuthMode();
  // Phase 1: end the server session; in the dev demo, go back to the role list.
  const signOut = async () => {
    if (mode === "password") await api.POST("/api/auth/logout");
    qc.clear();
    router.replace("/sign-in");
  };
  if (q.error) return <ErrorState error={q.error} />;
  const p = q.data;
  if (!p) return <Loading rows={4} />;
  const themeLabel = theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System";
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-4">
        {me?.person ? <Avatar person={me.person} size={56} /> : (
          <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-navy text-xl font-semibold text-white">{p.initials}</span>
        )}
        <div className="mr-auto flex min-w-0 flex-col gap-1">
          <h1 className="dawn-title">{p.name}</h1>
          <span className="wrap-anywhere text-[13px] text-muted-ink">{p.email}</span>
          <span className="flex flex-wrap gap-1.5">
            {p.roles.map((r) => (
              <span key={r} className="rounded bg-tint px-2 py-0.5 text-[12px] font-semibold text-pill-ink">
                {r}
              </span>
            ))}
            {!p.in_pool ? (
              // Bento round: outside the rotation, duty days fold into a header chip instead of a near-empty card.
              <span className="rounded bg-subtle px-2 py-0.5 text-[12px] font-semibold text-muted-ink">
                Not in a rotation ·{" "}
                {can(me, "pool.edit") ? (
                  <Link href="/manage/people" className="md-hit">
                    Add yourself in People and pool
                  </Link>
                ) : (
                  "Ask a manager to add you"
                )}
              </span>
            ) : null}
          </span>
        </div>
        <Button variant="outline" size="lg" onClick={signOut}>
          Sign out
        </Button>
      </header>

      <BentoGrid>
        <BentoItem priority span={2} spanAt={3}>
        <Card title="What MergeDuty sends you" help="profile.notifications">
          <ul className="flex flex-col">
            {p.notifications.map((n) => (
              <li key={n.key} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft py-2 first:border-0">
                <span className="flex min-w-[200px] flex-1 flex-col gap-0.5">
                  <span className="text-[14px] leading-5 font-semibold text-ink">{n.title}</span>
                  <span className="t-meta">{n.sub}</span>
                </span>
                {n.locked ? (
                  <span className="inline-flex items-center gap-1 rounded bg-subtle px-2 py-0.5 text-[12px] font-semibold text-ink">
                    <Lock className="size-3" aria-hidden />
                    Always on
                  </span>
                ) : (
                  <span className="flex flex-wrap gap-x-4 gap-y-2">
                  {n.channels.map((c) => (
                    <label key={c.channel} className="inline-flex items-center gap-2 text-[13px]">
                      <Switch
                        checked={c.on}
                        disabled={pref.isPending}
                        aria-label={`${n.title}: ${c.label}`}
                        onCheckedChange={(on) => pref.mutate({ kind: n.key, channel: c.channel, on })}
                      />
                      {c.label}
                    </label>
                  ))}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>

        </BentoItem>
        {p.in_pool ? (
          <BentoItem>
        <Card title="Your duty days" help="profile.days">
            <>
              <div className="flex flex-col">
                {p.days.map((d) => (
                  <div
                    key={d.date_label}
                    className={cn("-mx-2.5 flex min-h-[46px] flex-wrap items-center gap-2.5 rounded-lg px-2.5", d.today ? "bg-duty/15" : "border-t border-line-soft")}
                  >
                    <span className={cn("min-w-[140px] text-[14px]", d.today && "font-semibold")}>{d.date_label}</span>
                    <span className={cn("rounded px-2 py-0.5 text-[12px] font-bold", d.role === "On duty" ? "bg-duty text-on-duty" : "bg-tint text-pill-ink")}>
                      {d.role}
                    </span>
                    {d.note ? <span className="text-[13px] text-muted-ink">{d.note}</span> : null}
                  </div>
                ))}
                {!p.days.length ? <span className="text-muted-ink">No duty days in the next 45 days.</span> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" asChild>
                  <Link href="/rotation" className="no-underline">
                    Swap a day
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/rotation?action=mark-out" className="no-underline">
                    Mark time off
                  </Link>
                </Button>
              </div>
              <span className="text-[12px] text-muted-ink">{p.ooo_line}</span>
            </>
        </Card>
          </BentoItem>
        ) : null}
        <BentoItem>
        <Card title="Connected accounts" help="profile.accounts">
          <ul className="flex flex-col">
            {p.accounts.map((a) => (
              <li key={a.system} className="flex min-h-11 flex-wrap items-center gap-2.5 border-t border-line-soft first:border-0">
                <span aria-hidden className={cn("size-2 rounded-full", DOT[a.status])} />
                <span className="min-w-[72px] font-semibold">{a.system}</span>
                <span className={cn("min-w-0 flex-1 text-[13px]", a.status === "off" ? "text-muted-ink" : a.status === "warn" ? "text-warn" : "text-ink")}>{a.value}</span>
                {a.action ? (
                  <Button size="sm" variant="outline" onClick={() => testDm.mutate(undefined)} disabled={testDm.isPending}>
                    {a.action}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>

        </BentoItem>

        {p.in_pool ? (
          <BentoItem>
          <Card title="Your last 30 days" help="profile.stats">
            <div className="grid grid-cols-3 gap-3">
              {p.stats.map((s) => (
                <div key={s.key} className="flex flex-col gap-0.5">
                  <span className="num text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink">{s.value}</span>
                  <span className="text-[12px] text-muted-ink">{s.label}</span>
                </div>
              ))}
            </div>
            <span className="text-[12px] text-muted-ink">Only you see this. It isn&apos;t compared with anyone.</span>
          </Card>
          </BentoItem>
        ) : null}

        <BentoItem>
        <Card title="Appearance" help="profile.appearance">
          <Segmented label="Theme" options={["System", "Light", "Dark"]} value={themeLabel} onPick={(v) => setTheme(v.toLowerCase())} />
          <Segmented
            label="Navigation"
            options={["Expanded", "Icons only"]}
            value={sidebar === "icons" ? "Icons only" : "Expanded"}
            onPick={(v) => setSidebar(v === "Icons only" ? "icons" : "expanded")}
          />
          <span className="text-[12px] text-muted-ink">Times are shown in {p.time_zone}, the rotation&apos;s time zone.</span>
        </Card>
        </BentoItem>
        {mode === "password" ? (
          <BentoItem>
            <AccountCard />
          </BentoItem>
        ) : null}
      </BentoGrid>
    </div>
  );
}
