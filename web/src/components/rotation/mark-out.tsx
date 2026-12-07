"use client";

import { useState } from "react";

import { ConfirmAction } from "@/components/md/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, type Schemas, unwrap } from "@/lib/api";

/** ROT-6: mark someone out for a date range. Engineers can only pick themselves (the API enforces it). */
export function MarkOutDialog({
  open,
  onOpenChange,
  people,
  fixedPerson,
  defaultDate,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  people: Schemas["PersonRef"][];
  fixedPerson?: Schemas["PersonRef"] | null;
  defaultDate: string;
}) {
  const [person, setPerson] = useState(fixedPerson?.id ?? "");
  const [start, setStart] = useState(defaultDate);
  const [end, setEnd] = useState(defaultDate);
  const ready = !!(fixedPerson?.id || person) && start && end;
  const who = fixedPerson?.id ?? person;
  return (
    <ConfirmAction
      open={open}
      ready={!!ready}
      inputsKey={`${who}-${start}-${end}`}
      onOpenChange={onOpenChange}
      title={fixedPerson ? "Mark yourself out" : "Mark someone out"}
      body="Their duty days in the range are covered by the next available person. Pinned days are kept, with a stand-in."
      confirmLabel="Mark out and notify"
      run={(preview) => unwrap(api.POST("/api/rotation/mark-out", { body: { person: who, start, end, title: "", preview } }))}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {fixedPerson ? null : (
          <div className="space-y-1.5 sm:col-span-3">
            <Label>Person</Label>
            <Select value={person} onValueChange={setPerson}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose a person" />
              </SelectTrigger>
              <SelectContent>
                {people.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="out-from">From</Label>
          <Input id="out-from" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="out-to">To</Label>
          <Input id="out-to" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </div>
      </div>
    </ConfirmAction>
  );
}
