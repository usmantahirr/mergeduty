"use client";

import { RiskSection, SettingsPage } from "@/components/manage/settings-parts";

export default function ManageProtected() {
  return (
    <SettingsPage title="Protected resources" sub="Resource types and addresses that raise the risk of a destroy.">
      {(d, readOnly) => <RiskSection rot={d.rotation} readOnly={readOnly} />}
    </SettingsPage>
  );
}
