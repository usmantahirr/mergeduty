"use client";

import { Redirect } from "@/components/manage/redirect";
import { manageHome } from "@/components/shell/nav";
import { useMe } from "@/components/shell/providers";

export default function ManageIndex() {
  const me = useMe();
  return <Redirect to={manageHome(me) ?? "/"} />;
}
