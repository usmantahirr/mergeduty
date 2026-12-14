"use client";

import { ManageFrame } from "@/components/manage/manage-frame";

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <ManageFrame>{children}</ManageFrame>;
}
