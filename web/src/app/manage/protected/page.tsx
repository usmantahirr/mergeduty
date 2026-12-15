"use client";

import { RiskSection, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageProtected() {
  return (
    <SettingsPage title="Protected resources" sub="Flag plans that would destroy a protected resource.">
      {(d, readOnly) => <RiskSection rot={d.rotation} readOnly={readOnly} />}
    </SettingsPage>
  );
}
