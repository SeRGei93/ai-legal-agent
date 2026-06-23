import { settingsService } from "@/lib/settings/service";
import { type SettingKeyValue } from "@/lib/settings/keys";
import { TOOLS_META } from "@/lib/tools/meta";
import { ToolsClient } from "./tools-client";

export const dynamic = "force-dynamic";

export default async function AdminToolsPage() {
  // Перечитываем из БД: кэш RSC-инстанса мог устареть после правок через
  // route handler (см. settingsService).
  settingsService.invalidate();
  // Текущие описания инструментов из настроек (с фолбэком на дефолт внутри get).
  const descriptions: Record<string, string> = {};
  for (const tool of TOOLS_META) {
    descriptions[tool.settingKey] = await settingsService.get(
      tool.settingKey as SettingKeyValue,
    );
  }

  return <ToolsClient initialDescriptions={descriptions} />;
}
