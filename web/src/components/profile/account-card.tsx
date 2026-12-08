"use client";

/**
 * Profile › Sign-in (phase 1 accounts): change the password, and two-step sign-in with an authenticator app (QR, a
 * confirm step, then 8 recovery codes shown once). Only shown in AUTH_MODE=password. Every change is audited.
 */
import QRCode from "qrcode";
import { useEffect, useState } from "react";

import { Panel, PanelHeader } from "@/components/md/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, unwrap, useAction, useApiQuery } from "@/lib/api";
import { notify } from "@/lib/notify";

function message(err: unknown): string {
  const d = (err as { detail?: unknown })?.detail;
  return typeof d === "string" ? d : "Something went wrong. Try again.";
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error: err, response } = await api.POST("/api/profile/password", { body: { current, new: next } });
    if (response.ok) {
      notify("success", "Password changed.");
      onDone();
    } else setError(message(err));
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <input type="text" autoComplete="username" hidden readOnly />
      <div className="space-y-1.5">
        <Label htmlFor="cur-pw">Current password</Label>
        <Input id="cur-pw" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-pw">New password</Label>
        <Input id="new-pw" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="new-pw-hint" />
        <p id="new-pw-hint" className="t-meta">
          At least 12 characters; not a common password.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={!current || next.length < 12}>
          Change password
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TwoStepSetup({ onDone }: { onDone: () => void }) {
  const [start, setStart] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void api.POST("/api/profile/totp/start").then(({ data }) => data && setStart(data));
  }, []);
  useEffect(() => {
    if (start) void QRCode.toString(start.uri, { type: "svg", margin: 1, width: 176 }).then(setQr);
  }, [start]);
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    const { data, error: err } = await api.POST("/api/profile/totp/confirm", { body: { code } });
    if (data) setCodes(data.codes);
    else setError(message(err));
  };
  if (codes) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-[14px] font-semibold text-good">Two-step sign-in is on.</p>
        <p className="text-[13px] text-muted-ink">Keep these recovery codes somewhere safe. Each works once if you lose your phone. They won&apos;t be shown again.</p>
        <ol className="num grid grid-cols-2 gap-1.5 rounded-md bg-inset p-3 font-mono text-[13px]">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(codes.join("\n"))}>
            Copy codes
          </Button>
          <Button onClick={onDone}>Done</Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={confirm} className="flex flex-col gap-3">
      <p className="text-[13px] text-muted-ink">Scan this with an authenticator app, then enter the 6-digit code it shows.</p>
      {qr ? (
        <span className="w-fit rounded-md bg-white p-2" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: qr }} />
      ) : (
        <span className="size-[192px] rounded-md bg-inset" />
      )}
      {start ? (
        <p className="t-meta">
          Can&apos;t scan? Enter this key: <span className="font-mono text-ink">{start.secret}</span>
        </p>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor="totp-code">Code</Label>
        <Input id="totp-code" inputMode="numeric" autoComplete="one-time-code" className="w-[160px]" value={code} onChange={(e) => setCode(e.target.value)} />
      </div>
      {error ? (
        <p role="alert" className="text-[13px] font-semibold text-bad">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={code.trim().length < 6}>
          Turn on
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AccountCard() {
  const q = useApiQuery(["profile-account"], () => unwrap(api.GET("/api/profile/account")));
  const [open, setOpen] = useState<"password" | "totp" | "off" | null>(null);
  const [pw, setPw] = useState("");
  const off = useAction(() => unwrap(api.POST("/api/profile/totp/disable", { body: { password: pw } })));
  const a = q.data;
  if (!a || a.mode !== "password") return null;
  const done = () => {
    setOpen(null);
    void q.refetch();
  };
  return (
    <Panel>
      <PanelHeader help="profile.accounts" title="Sign-in" />
      <div className="flex flex-col gap-4 px-5 py-4 text-[14px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-[140px] font-semibold">Password</span>
          {open === "password" ? null : (
            <Button variant="outline" size="sm" onClick={() => setOpen("password")}>
              Change password
            </Button>
          )}
        </div>
        {open === "password" ? <ChangePassword onDone={done} /> : null}
        <div className="flex flex-wrap items-center gap-3 border-t border-line-soft pt-4">
          <span className="min-w-[140px] font-semibold">Two-step sign-in</span>
          <span className={a.totp ? "text-good" : "text-muted-ink"}>{a.totp ? `On · ${a.recovery_left} recovery codes left` : "Off"}</span>
          {open ? null : a.totp ? (
            <Button variant="ghost" size="sm" onClick={() => setOpen("off")}>
              Turn off
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setOpen("totp")}>
              Turn on
            </Button>
          )}
        </div>
        {open === "totp" ? <TwoStepSetup onDone={done} /> : null}
        {open === "off" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              off.mutate(undefined, { onSuccess: done });
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="off-pw">Your password</Label>
              <Input id="off-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" disabled={!pw}>
              Turn off two-step sign-in
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Cancel
            </Button>
          </form>
        ) : null}
      </div>
    </Panel>
  );
}
