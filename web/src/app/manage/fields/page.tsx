"use client";

import { RequiredFields, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageFields() {
  return (
    <SettingsPage title="Required fields" sub="The MR description headings every change must fill in.">
      {(d, readOnly) => <RequiredFields rot={d.rotation} readOnly={readOnly} />}
    </SettingsPage>
  );
}
