"use client";

/** The demo chat: managers find it in Manage › Messages › Chat preview; engineers open it from the demo pill. */
import ChatView from "@/components/demo/chat-view";
import { Redirect } from "@/components/manage/redirect";
import { useMe } from "@/components/shell/providers";

export default function SlackPage() {
  const me = useMe();
  if (me?.role === "manager") return <Redirect to="/manage/chat" />;
  return <ChatView />;
}
