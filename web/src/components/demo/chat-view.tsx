"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { Avatar, ErrorState, Loading, PageHeader, Panel } from "@/components/md/bits";
import { ConfirmAction } from "@/components/md/confirm";
import { api, type Schemas, unwrap, useApiQuery } from "@/lib/api";
import { EASE_OUT, dur } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { HelpButton } from "@/components/md/help";

type Msg = Schemas["SlackMessage"];
type View = "dm" | "channel" | "email";

const VIA: Record<string, string> = { app: "App", webhook: "Workflow", email: "Email", dashboard: "Dashboard only" };
const MODE_NOTE: Record<string, string> = {
  webhook: "Webhook mode: your Slack workflows post these. Buttons are links that open MergeDuty to confirm; updates are new posts, not thread replies.",
  off: "Slack is off: DMs go by email, and team posts show here and on the dashboard only.",
};

/** A link button points at the public URL; in the demo, open the same path here. It never acts on load (N-13). */
function localPath(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}

/** A neutral chat look (no third-party logos): the demo's stand-in for Slack DMs, the team channel and email. */
function Message({ m, person, onOpen }: { m: Msg; person: string; onOpen: (mr: string) => void }) {
  const [selected, setSelected] = useState<Msg["buttons"][number]>();
  return (
    <div className={cn("flex gap-3 px-5 py-3 hover:bg-subtle/50", m.thread_of && "ml-12 border-l-2 border-line pl-4")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/mergeduty-icon.svg" alt="" width={36} height={36} className="mt-0.5 size-9 shrink-0 rounded-md bg-white p-0.5 ring-1 ring-line" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[14px] font-bold">MergeDuty</span>
          <span className="rounded-sm bg-subtle px-1 text-[10px] font-semibold text-muted-ink uppercase">{VIA[m.delivery ?? "app"] ?? "App"}</span>
          <span className="num text-[12px] text-muted-ink">{m.time_label}</span>
          {m.thread_of ? <span className="text-[12px] text-muted-ink">reply in thread</span> : null}
          {m.edited ? <span className="text-[12px] text-muted-ink">(edited)</span> : null}
        </div>
        <div className="mt-0.5 space-y-0.5 text-[14px] leading-relaxed whitespace-pre-wrap text-ink">
          {m.lines.map((l, i) => (
            <div key={i} className={cn(l.startsWith("  ") && "pl-4")}>
              {l.split(/(`[^`]+`)/g).map((part, j) =>
                part.startsWith("`") ? <code key={j} className="rounded bg-subtle px-1 font-mono text-[12.5px]">{part.slice(1, -1)}</code> : <span key={j}>{part}</span>,
              )}
            </div>
          ))}
        </div>
        {m.buttons.length && m.buttons.every((b) => b.url) ? (
          <div className="mt-1 text-[14px]">
            {m.buttons.map((b, i) => (
              <span key={`${b.action}-${b.mr_id}`}>
                {i ? " · " : ""}
                <Link href={localPath(b.url!)} className="font-semibold">{b.label}</Link>
              </span>
            ))}
          </div>
        ) : m.buttons.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.buttons.map((b) => (
              <button
                key={`${b.action}-${b.mr_id}`}
                type="button"
                disabled={b.done || !!selected}
                onClick={() => {
                  if (b.action === "open_mr" && b.mr_id) return onOpen(b.mr_id);
                  if (b.action === "open_queue") return onOpen("");
                  setSelected(b);
                }}
                className={cn(
                  "h-8 rounded-md border px-3 text-[13px] font-semibold disabled:opacity-60",
                  b.style === "primary" ? "border-action bg-action text-on-action" : "border-line bg-panel text-ink hover:bg-subtle",
                )}
              >
                {b.done ? `${b.label} ✓` : b.label}
              </button>
            ))}
          </div>
        ) : null}
        {selected && <ConfirmAction open title={selected.label + (selected.mr_id ? " · " + selected.mr_id : "")}
          confirmLabel={selected.label} onOpenChange={() => setSelected(undefined)}
          inputsKey={JSON.stringify([m.id, selected.action, person])}
          run={(preview, version) => unwrap(api.POST("/api/slack/actions", {
            body: { message_id: m.id, action: selected.action, person, preview, version },
          }))} />}
      </div>
    </div>
  );
}

function Thread({ msgs, person, empty, onOpen }: { msgs: Msg[]; person: string; empty: string; onOpen: (mr: string) => void }) {
  if (!msgs.length) return <p className="px-5 py-10 text-center text-[13px] text-muted-ink">{empty}</p>;
  let day = "";
  return (
    <div className="py-2">
      {/* Animated List: a new message slides in; the first render (and switching person) is static. */}
      <AnimatePresence initial={false}>
      {msgs.map((m) => {
        const header = m.day_label !== day;
        day = m.day_label;
        return (
          <motion.div
            key={m.id}
            layout="position"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: dur.base(), ease: EASE_OUT }}
          >
            {header ? (
              <div className="my-2 flex items-center gap-3 px-5 text-[12px] font-semibold text-muted-ink">
                <span className="h-px flex-1 bg-line" />
                {m.day_label}
                <span className="h-px flex-1 bg-line" />
              </div>
            ) : null}
            <Message m={m} person={person} onOpen={onOpen} />
          </motion.div>
        );
      })}
      </AnimatePresence>
    </div>
  );
}

export default function SlackPage() {
  const router = useRouter();
  const [person, setPerson] = useState("dee");
  const [view, setView] = useState<View>("dm");
  const q = useApiQuery(["slack", person], () => unwrap(api.GET("/api/slack", { params: { query: { person } } })));
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data;
  const open = (mr: string) => router.push(mr ? `/slack?mr=${mr}` : "/", { scroll: false });
  const groups = ["Pool", "Manager", "Authors"] as const;
  const who = d?.people.find((p) => p.person.id === person)?.person;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Chat preview" sub="See Slack and email as a teammate. Message actions update the demo." />
      {!d ? (
        <Loading rows={3} />
      ) : (
        <Panel className="grid min-h-[620px] overflow-hidden md:grid-cols-[230px_minmax(0,1fr)]">
          <nav aria-label="Conversations" className="border-b border-line bg-subtle/60 p-3 md:border-r md:border-b-0">
            <button
              type="button"
              onClick={() => setView("channel")}
              className={cn("mb-3 flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[14px] font-semibold", view === "channel" ? "bg-action text-on-action" : "hover:bg-panel")}
            >
              {d.channel_name}
            </button>
            {groups.map((g) => {
              const ps = d.people.filter((p) => p.group === g);
              if (!ps.length) return null;
              return (
                <div key={g} className="mb-3">
                  <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-muted-ink uppercase">{g}</div>
                  {ps.map((p) => {
                    const active = view !== "channel" && p.person.id === person;
                    return (
                      <button
                        key={p.person.id}
                        type="button"
                        onClick={() => {
                          setPerson(p.person.id);
                          if (view === "channel") setView("dm");
                        }}
                        className={cn("flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px]", active ? "bg-action text-on-action" : "hover:bg-panel")}
                      >
                        <Avatar person={p.person} size={20} />
                        <span className="flex-1 truncate">{p.person.full_name}</span>
                        {p.count ? <span className={cn("num text-[11px] font-semibold", active ? "text-on-action" : "text-muted-ink")}>{p.count}</span> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <section className="flex min-w-0 flex-col">
            <div className="flex items-center gap-3 border-b border-line px-5 py-3">
              <h2 className="mr-auto text-[15px] font-semibold">
                {view === "channel" ? d.channel_name : view === "email" ? `Email to ${who?.full_name}` : `MergeDuty → ${who?.full_name}`}
              </h2>
              {view !== "channel" ? (
                <div className="flex rounded-md border border-line p-0.5 text-[12px] font-semibold">
                  {(["dm", "email"] as const).map((v) => (
                    <button key={v} type="button" onClick={() => setView(v)} className={cn("rounded px-2.5 py-1", view === v ? "bg-tint text-pill-ink" : "text-muted-ink")}>
                      {v === "dm" ? "Direct messages" : "Email"}
                    </button>
                  ))}
                </div>
              ) : null}
              <HelpButton id="demo.chat" />
            </div>
            {MODE_NOTE[d.mode ?? "app"] ? (
              <p role="status" className="border-b border-line bg-tint px-5 py-2 text-[13px] text-pill-ink">
                {MODE_NOTE[d.mode ?? "app"]} <Link href="/manage/delivery" className="font-semibold">Delivery</Link>
              </p>
            ) : null}
            <div className="max-h-[680px] flex-1 overflow-y-auto">
              {view === "channel" ? (
                <Thread msgs={d.channel} person={person} empty="No channel posts yet." onOpen={open} />
              ) : view === "email" ? (
                <Thread key={`e-${person}`} msgs={d.emails} person={person} empty="No emails for this person. Whoever is on duty and their backup get one at 08:45." onOpen={open} />
              ) : (
                <Thread key={`d-${person}`} msgs={d.dms} person={person} empty={`No messages for ${who?.name ?? "this person"} yet.`} onOpen={open} />
              )}
            </div>
          </section>
        </Panel>
      )}
    </div>
  );
}
