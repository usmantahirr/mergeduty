"use client";

/** People moved into Manage (14 Dec). Old links keep working: #repos and #owners go to their own pages. */
import { Redirect } from "@/components/manage/redirect";
import { useMe } from "@/components/shell/providers";

export default function OldPeople() {
  const me = useMe();
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const to = me?.role === "engineer" ? "/my-duty" : hash === "#repos" ? "/manage/repositories" : hash === "#owners" ? "/manage/owners" : "/manage/people";
  return <Redirect to={to} />;
}
