import { listUploadsByStatus, listWorks } from "@/lib/moderation/queries";
import { ModerationClient } from "./moderation-client";

export const dynamic = "force-dynamic";

export default async function ModerationPage() {
  // По умолчанию грузим все загрузки (клиент сам фильтрует по вкладкам)
  const [uploads, works] = await Promise.all([
    listUploadsByStatus(),
    listWorks(),
  ]);

  return (
    <div className="p-6">
      <h1 className="text-xl font-semibold text-gray-900 mb-6">
        Модерация документов
      </h1>
      <ModerationClient initialUploads={uploads} works={works} />
    </div>
  );
}
