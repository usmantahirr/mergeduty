"use client";

import { ArrowLeftRight, ArrowRight, CalendarCheck, CalendarDays, ChevronRight, Plug, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Avatar, ErrorState, Loading } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { can, useMe } from "@/components/shell/providers";
import { ManagerDecision } from "@/components/today/manager-decision";
import { ReviewQueue } from "@/components/today/review-queue";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";

type Today = Schemas["TodayView"];
type Issue = Schemas["Intervention"];

function format(date: string, short = false) {
  return new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", {
    weekday: short ? "short" : "long", day: "numeric", month: short ? "short" : "long", timeZone: "UTC",
  });
}

function Duty({ t, manager }: { t: Today; manager: boolean }) {
  const me = useMe();
  const router = useRouter();
  const params = useSearchParams();
  const [week, setWeek] = useState(false);
  const [handover, setHandover] = useState(false);
  const personal = useApiQuery(["my-duty"], () => unwrap(api.GET("/api/my-duty")), {
    enabled: !!me && me.role !== "admin" && !manager,
  });
  const primary = t.today?.master;
  const backup = t.today?.secondary;
  const id = me?.person?.id;
  const leading = !!id && primary?.id === id;
  const supporting = !!id && backup?.id === id;
  const mayHandOver = leading && can(me, "rotation.handover");
  const next = personal.data?.next_days.find(d => !d.is_today);
  const pending = personal.data?.swaps.filter(s => s.state === "pending").length;
  const checks = personal.data?.availability?.length ?? 0;
  const hasWork = t.owned.length + t.urgent_support.length + t.author_tasks.length > 0;
  useEffect(() => {
    if (mayHandOver && params.get("action") === "handover") setHandover(true);
  }, [params, mayHandOver]);

  let title = primary ? primary.name + " is on duty." : t.today ? "Nobody on duty." : "No duty today.";
  let partner = backup;
  let detail = backup ? backup.full_name + " is the backup" : t.today ? "No backup assigned" : "Next shift · " + (t.tomorrow?.master?.full_name ?? "unassigned");
  if (!manager && me?.role !== "admin") {
    if (leading) {
      title = "You’re on duty, " + me?.person?.name + ".";
      if (backup) detail = backup.full_name + " is your backup";
    } else if (supporting) {
      // Dawn fix (14 Dec): the partner line names who you back up; the counts live in the queue tabs only.
      title = "You’re the backup, " + me?.person?.name + ".";
      partner = primary;
      detail = primary ? primary.full_name + " is on duty" : "Nobody on duty today";
    } else if (hasWork || t.author_waiting.length || !t.in_pool) {
      title = t.author_tasks.length || t.author_waiting.length ? "Your merge requests" : hasWork ? "Your reviews" : "Team activity";
      partner = primary;
      detail = primary ? primary.full_name + " is on duty today" : "No reviewer on duty today";
    } else {
      title = next ? "Next shift · " + format(next.date) : "You’re off duty.";
      partner = next ? next.master?.id === id ? next.secondary : next.master : primary;
      detail = next ? (next.master?.id === id ? "On duty with " : "Backup for ") + (partner?.full_name ?? "no partner yet")
        : (primary?.full_name ?? "Nobody") + " is on duty today";
    }
  }
  // One primary action per role: Hand over (on duty), Swap or mark out (backup, off duty), Edit rotation (manager),
  // Managers and access (admin only). Outside the rotation there is none.
  const action = manager ? <Link className="dawn-action" href="/rotation">Edit rotation <CalendarDays size={16} /></Link>
    : mayHandOver ? <button className="dawn-action" onClick={() => setHandover(true)}>Hand over <ArrowLeftRight size={16} /></button>
    : me?.role === "admin" ? <Link className="dawn-action" href="/manage/managers">Managers and access <ArrowRight size={16} /></Link>
    : t.in_pool ? <Link href="/my-duty" className="dawn-action">Swap or mark out <ArrowRight size={16} /></Link> : null;
  return (
    <>
      {/* Dawn decision 3 (14 Dec), as amended by the founder: a compact band with the whole landscape at its right end
          as decoration. The actions sit with the text, after the partner line. */}
      <section className="dawn-band">
        <div className="dawn-band-title">
          <p className="dawn-date">{t.date_label}</p>
          <h1>{title}</h1>
          <div className="dawn-band-meta">
            <span className="dawn-partner">{partner && <Avatar person={partner} size={28} />}{detail}</span>
            <div className="dawn-band-actions">
              {action}
              <button className="dawn-week-toggle" aria-expanded={week} onClick={() => setWeek(!week)}><CalendarDays size={16} />{week ? "Hide week" : "See week"}</button>
            </div>
          </div>
        </div>
        <span className="dawn-band-art" aria-hidden />
      </section>
      {week && <ul className="dawn-week">{t.week.map(d => (
        <li key={d.date}><strong>{format(d.date, true)}{d.pinned && " · Pinned"}</strong>
          <span>{d.master?.name ?? "Nobody on duty"} · {d.secondary?.name ?? "No backup"}</span></li>
      ))}</ul>}
      {checks > 0 && <Link className="dawn-notice" href="/my-duty">Confirm availability for {checks} {checks === 1 ? "shift" : "shifts"} <ArrowRight size={16} /></Link>}
      {!!pending && <Link className="dawn-notice" href="/my-duty">{pending} pending swap {pending === 1 ? "request" : "requests"} <ArrowRight size={16} /></Link>}
      {mayHandOver && <ConfirmAction open={handover} onOpenChange={o => {
        setHandover(o);
        if (!o && params.has("action")) router.replace("/?tab=mine", { scroll: false });
      }} schedule title="Hand over today?" body="Started reviews stay with you. Check the transfers below. Future shifts stay as planned."
        confirmLabel="Hand over" inputsKey={String(t.version)}
        run={(preview, version) => unwrap(api.POST("/api/rotation/handover", { body: { preview, version } }))} />}
    </>
  );
}

function Manager({ t }: { t: Today }) {
  const [selected, setSelected] = useState<{ issue: Issue; version: number } | null>(null);
  const personal = t.owned.length + t.author_tasks.length + t.author_waiting.length;
  const watched = t.ranked.filter(i => i.repo_mode === "watching").length;
  const monitor = t.ranked.filter(i => !t.issues.some(issue => issue.mr_id === i.id)).slice(0, 3);
  return (
    <>
      <div className="dawn-heading"><h2>Needs your decision</h2>
        {(t.in_pool || !!personal || !!t.supporting.length) &&
          <Link href={personal ? "/?tab=mine" : t.supporting.length ? "/?tab=support" : "/?tab=team"}>
            {personal || t.supporting.length ? "My queue" : "Team queue"} · {personal || t.supporting.length || t.counts.all}
            {!!personal && !!t.urgent_support.length && " · " + t.urgent_support.length + " urgent backup"}
          </Link>}
        <span className="ml-auto">{t.issues.length} {t.issues.length === 1 ? "item" : "items"}</span>
      </div>
      {!t.issues.length && <p className="dawn-empty">No intervention needed. Coverage and delivery look good.</p>}
      {t.issues.map((issue, index) => {
        const Icon = issue.kind === "calendar" ? CalendarCheck : issue.kind === "capacity" ? Users : ShieldAlert;
        return (
          <section className="dawn-issue" key={issue.key}>
            <span className="dawn-symbol" data-warm={issue.kind === "calendar"}><Icon size={21} /></span>
            <div className="min-w-0">
              <h3>{issue.mr_id ? <Link href={"?mr=" + issue.mr_id}>{issue.title}</Link> : issue.title}</h3>
              <p>{issue.detail}</p>
            </div>
            {issue.confirm ? <button className={index === 0 ? "dawn-action" : "dawn-link"} onClick={() => setSelected({ issue, version: t.version })}>
              {issue.kind === "risk" ? "Check ownership" : issue.kind === "calendar" ? "Check availability" : "Review proposal"} <ArrowRight size={16} />
            </button> : <Link className="dawn-link" href={issue.href || "/rotation"}>Review <ArrowRight size={16} /></Link>}
          </section>
        );
      })}
      <div className="dawn-heading">
        <h2>With the team</h2>
        <span>{t.ranked.length < t.counts.all ? t.counts.all + " open" : (t.ranked.length - watched) + " managed · " + watched + " watched"}</span>
        <Link className="ml-auto" href="/?tab=team">View all {t.counts.all} <ArrowRight size={16} /></Link>
      </div>
      {monitor.map(i => (
        <Link className="dawn-monitor" href={"?mr=" + i.id} key={i.id} scroll={false}>
          <span><code>{i.ref}</code>{i.title}</span><span>{i.reason}</span>
          <span>{i.followup ? <>Follow-up · {i.followup.name}</> : i.assignee ? <><Avatar person={i.assignee} size={28} />{i.assignee.name}</> :
            i.repo_mode === "watching" ? "GitLab · " + i.reviewers.map(p => p.name).join(", ") : "Unassigned"}</span>
          <small>{i.elapsed} {i.clock} <ChevronRight size={15} /></small>
        </Link>
      ))}
      {t.maintenance && <Link className="dawn-notice" href="/manage/connections"><Plug size={16} />{t.maintenance}<span className="ml-auto">Connections</span><ArrowRight size={16} /></Link>}
      {selected && <ManagerDecision issue={selected.issue} version={selected.version} onClose={() => setSelected(null)} />}
    </>
  );
}

function Home() {
  const me = useMe();
  const params = useSearchParams();
  const router = useRouter();
  const q = useApiQuery(["today"], () => unwrap(api.GET("/api/today")));
  const redirect = me?.role === "admin" && !params.has("tab") && !params.has("mr");
  useEffect(() => { if (redirect) router.replace("/manage/managers"); }, [redirect, router]);
  if (q.error) return <ErrorState error={q.error} />;
  if (!me || !q.data || redirect) return <Loading rows={4} />;
  const manager = can(me, "read.team_overview") && !params.has("tab") && params.get("action") !== "handover";
  return (
    <div className="dawn" key={me.role + me.person?.id}>
      <Duty t={q.data} manager={manager || (me.role === "manager" && params.get("tab") === "team")} />
      {manager ? <Manager t={q.data} /> : <ReviewQueue t={q.data} />}
    </div>
  );
}

export default function TodayPage() {
  return <Suspense fallback={<Loading rows={4} />}><Home /></Suspense>;
}
