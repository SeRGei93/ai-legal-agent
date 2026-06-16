import { listModels } from "@/lib/models/queries";
import { ModelsClient } from "./models-client";

export const dynamic = "force-dynamic";

export default async function AdminModelsPage() {
  const rows = await listModels();
  const initialModels = rows.map((m) => ({
    id: m.id,
    modelId: m.modelId,
    label: m.label,
    enabled: m.enabled,
    createdAt: m.createdAt ? m.createdAt.toISOString() : null,
  }));

  return <ModelsClient initialModels={initialModels} />;
}
