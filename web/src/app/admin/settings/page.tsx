import { settingsService } from "@/lib/settings/service";
import { listEnabledModelIds } from "@/lib/models/queries";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  // Принудительно перечитываем настройки из БД: кэш этого RSC-инстанса мог
  // устареть (запись идёт через отдельный route handler), иначе после
  // сохранения страница показала бы старый снимок.
  settingsService.invalidate();
  const [initialSettings, allowedModels] = await Promise.all([
    settingsService.getMaskedAll(),
    listEnabledModelIds(),
  ]);

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-gray-900">Настройки системы</h1>
        <p className="mt-1 text-sm text-gray-500">
          Управление моделями, промптами и API-ключами
        </p>
      </div>
      <SettingsForm initialSettings={initialSettings} allowedModels={allowedModels} />
    </div>
  );
}
