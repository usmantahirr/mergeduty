"use client";

import { RequiredFields, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageFields() {
  return (
    <SettingsPage title="Required fields" sub="Choose which sections authors must complete before review.">
      {(d, readOnly) => <RequiredFields rot={d.rotation} readOnly={readOnly} />}
    </SettingsPage>
  );
}
