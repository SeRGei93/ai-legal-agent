export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { uploads } from "@/lib/db/schema";
import { getUpload } from "@/lib/moderation/queries";
import { extractMetaViaLLM } from "@/lib/uploads/extract-meta";

/**
 * POST /api/admin/uploads/[id]/suggest-meta
 * Ручной вызов LLM-извлечения по сохранённому тексту загрузки. Заполняет форму
 * одобрения. Строгий: при отсутствии ключа / ошибке LLM возвращает 400.
 */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const uploadId = Number(id);
  if (!Number.isFinite(uploadId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const upload = await getUpload(uploadId);
  if (!upload) {
    return NextResponse.json({ error: "Загрузка не найдена" }, { status: 404 });
  }
  if (!upload.markdown) {
    return NextResponse.json(
      { error: "У загрузки нет текста для анализа" },
      { status: 400 },
    );
  }

  try {
    const meta = await extractMetaViaLLM({
      folder: upload.originalFilename,
      regnum: "",
      markdown: upload.markdown,
    });
    // Сохраняем — чтобы предзаполнение и one-click отражали обновлённые данные.
    await db
      .update(uploads)
      .set({ suggestedMeta: meta, updatedAt: new Date() })
      .where(eq(uploads.id, uploadId));
    return NextResponse.json({ meta });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Не удалось извлечь метаданные";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
