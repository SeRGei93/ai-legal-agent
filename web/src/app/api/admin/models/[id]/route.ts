import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { setModelEnabled, deleteModel } from "@/lib/models/queries";

export const runtime = "nodejs";

/** PATCH /api/admin/models/[id] — включить/выключить модель ({ enabled }). */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const { id } = await params;
  const modelId = Number(id);
  if (!Number.isInteger(modelId)) {
    return NextResponse.json({ error: "неверный id" }, { status: 400 });
  }

  const body: { enabled?: unknown } = await req.json();
  if (typeof body.enabled !== "boolean") {
    return NextResponse.json(
      { error: "enabled должен быть boolean" },
      { status: 400 },
    );
  }

  await setModelEnabled(modelId, body.enabled);
  return NextResponse.json({ ok: true });
}

/** DELETE /api/admin/models/[id] — удалить модель из справочника. */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const { id } = await params;
  const modelId = Number(id);
  if (!Number.isInteger(modelId)) {
    return NextResponse.json({ error: "неверный id" }, { status: 400 });
  }

  await deleteModel(modelId);
  return NextResponse.json({ ok: true });
}
