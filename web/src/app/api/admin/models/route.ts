import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { listModels, createModel } from "@/lib/models/queries";

export const runtime = "nodejs";

/** GET /api/admin/models — справочник разрешённых моделей. */
export async function GET(): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const rows = await listModels();
  return NextResponse.json({ models: rows });
}

/** POST /api/admin/models — добавить модель ({ modelId, label? }). */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const body: { modelId?: unknown; label?: unknown } = await req.json();
  const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
  const label = typeof body.label === "string" ? body.label.trim() : undefined;

  if (!modelId) {
    return NextResponse.json(
      { error: "modelId обязателен" },
      { status: 400 },
    );
  }

  const row = await createModel(modelId, label);
  return NextResponse.json({ model: row }, { status: 201 });
}
