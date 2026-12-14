"use client";

import Link from "next/link";

import { HoursPanel, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageHours() {
  return (
    <SettingsPage title="Rotation and hours" sub="Time zone, morning message, working days and thresholds.">
      {(d, readOnly) => (
        <>
          <HoursPanel rot={d.rotation} readOnly={readOnly} />
          <p className="t-meta">
            Getting started? <Link href="/manage/setup">Open the setup checklist</Link>.
          </p>
        </>
      )}
    </SettingsPage>
  );
}
