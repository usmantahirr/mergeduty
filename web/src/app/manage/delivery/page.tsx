"use client";

import { DeliveryPanel, SettingsPage, WritingPanel } from "@/components/manage/settings-parts";

export default function ManageDelivery() {
  return (
    <SettingsPage title="Delivery" sub="How messages reach people: Slack, webhooks, email.">
      {(d, readOnly) => (
        <>
          <DeliveryPanel rot={d.rotation} readOnly={readOnly} hooks={d.slack_webhooks ?? []} />
          <WritingPanel rot={d.rotation} readOnly={readOnly} />
        </>
      )}
    </SettingsPage>
  );
}
