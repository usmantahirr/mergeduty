"use client";

/**
 * People › accounts (sign-in phase 1): Add person creates the person and a single-use invite link (72 h), shown to
 * copy and sent by Slack DM. In the person's drawer: Resend invite, Reset password and Deactivate. Every change is
 * audited on the server. Only shown in AUTH_MODE=password.
 */
import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap, useAction, useApiQuery } from "@/lib/api";
import { cn } from "@/lib/utils";

export const ACCOUNT_LABEL: Record<string, string> = {
  active: "Can sign in",
  invited: "Invited",
  invite_expired: "Invite expired",
  deactivated: "Deactivated",
  none: "No account yet",
};

export function useAccounts(enabled: boolean): Map<string, string> {
  const q = useApiQuery(["people-accounts"], () => unwrap(api.GET("/api/people/accounts")), { enabled });
  return new Map((q.data ?? []).map((a) => [a.person, a.status]));
}

export function LinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md border border-line bg-inset p-2">
      <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={link}>
        {link}
      </span>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          void navigator.clipboard?.writeText(link);
          setCopied(true);
        }}
      >
        {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

export function AddPersonDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("engineer");
  const [link, setLink] = useState("");
  const add = useAction(async () => {
    const res = await unwrap(api.POST("/api/people/add-with-invite", { body: { display_name: name, email, role } }));
    setLink(res.link);
    return res;
  });
  const close = (o: boolean) => {
    if (!o) {
      setName("");
      setEmail("");
      setRole("engineer");
      setLink("");
    }
    onOpenChange(o);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{link ? `Invite for ${name}` : "Add person"}</DialogTitle>
          <DialogDescription>
            {link
              ? "They set a password with this link. It works once, for 72 hours, and was also sent by Slack DM."
              : "They start outside the rotation; add them to the pool order when they're ready."}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <LinkBox link={link} />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="np-name">Name</Label>
              <Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="np-email">Work email</Label>
              <Input id="np-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="engineer">Engineer</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
        <DialogFooter>
          {link ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button disabled={!name.trim() || !email.includes("@") || add.isPending} onClick={() => add.mutate(undefined)}>
                Add and create invite
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Sign-in block in a person's drawer. */
export function AccountSection({ person, status, self }: { person: Schemas["PersonRef"] | { id: string; display_name: string }; status: string; self: boolean }) {
  const [link, setLink] = useState("");
  const pid = person.id;
  const invite = useAction(async () => {
    const r = await unwrap(api.POST("/api/people/{pid}/invite", { params: { path: { pid } } }));
    setLink(r.link);
    return r;
  });
  const reset = useAction(async () => {
    const r = await unwrap(api.POST("/api/people/{pid}/reset-password", { params: { path: { pid } } }));
    setLink(r.link);
    return r;
  });
  const deactivate = useAction((off: boolean) => unwrap(api.POST("/api/people/{pid}/deactivate", { params: { path: { pid } }, body: { off } })));
  const [confirm, setConfirm] = useState<string | null>(null);
  // Research 8 Dec: the confirm says how many duty days move (a preview, nothing changes yet).
  const ask = async () => {
    const r = await unwrap(api.POST("/api/people/{pid}/deactivate", { params: { path: { pid } }, body: { off: true, preview: true } }));
    setConfirm(r.message);
  };
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-semibold">Sign-in</span>
        <span className={cn("rounded px-1.5 py-0.5 text-[12px] font-semibold", status === "active" ? "bg-good-soft text-good" : status === "deactivated" ? "bg-bad-soft text-bad" : "bg-subtle text-muted-ink")}>
          {ACCOUNT_LABEL[status] ?? status}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {status === "deactivated" ? (
          <Button variant="outline" size="sm" onClick={() => deactivate.mutate(false)}>
            Reactivate
          </Button>
        ) : (
          <>
            {status === "active" ? (
              <Button variant="outline" size="sm" onClick={() => reset.mutate(undefined)} disabled={reset.isPending}>
                Reset password
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={() => invite.mutate(undefined)} disabled={invite.isPending}>
                {status === "none" ? "Send invite" : "Resend invite"}
              </Button>
            )}
            {!self ? (
              <Button variant="ghost" size="sm" className="text-bad" onClick={() => void ask()}>
                Deactivate
              </Button>
            ) : null}
          </>
        )}
      </div>
      {link ? <LinkBox link={link} /> : null}
      <p className="t-meta">Deactivated people can&apos;t sign in and leave the rotation; their history stays.</p>
      <Dialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Deactivate {"display_name" in person ? person.display_name : person.full_name}?</DialogTitle>
            <DialogDescription>{confirm}</DialogDescription>
          </DialogHeader>
          <p className="text-[13px] text-muted-ink">They are signed out and can&apos;t sign in. The people whose duty days change are told. Reactivating doesn&apos;t put them back in the rotation.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="destructive" disabled={deactivate.isPending} onClick={() => deactivate.mutate(true, { onSuccess: () => setConfirm(null) })}>
              Deactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
