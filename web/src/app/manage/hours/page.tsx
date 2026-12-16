"use client";

import { HoursPanel, SettingsPage } from "@/components/manage/settings-parts";

// make words (16 Dec): the setup checklist link lives on Connections only.
export default function ManageHours() {
  return (
    <SettingsPage title="Rotation and hours" sub="Working week, morning message and review limits.">
      {(d, readOnly) => <HoursPanel rot={d.rotation} readOnly={readOnly} />}
    </SettingsPage>
  );
}
