import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import { listEnabledModels } from "@/lib/models/queries";
import { ChatApp } from "./chat/chat-app";

export default async function HomePage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    redirect("/login");
  }

  const [enabled, defaultModel] = await Promise.all([
    listEnabledModels(),
    settingsService.get(SettingKey.CHAT_MODEL),
  ]);

  const models = enabled.map((m) => ({
    id: m.modelId,
    label: m.label && m.label.trim().length > 0 ? m.label : m.modelId,
  }));
  const isAdmin = (session.user as { role?: string }).role === "admin";

  return (
    <ChatApp models={models} defaultModel={defaultModel} isAdmin={isAdmin} />
  );
}
