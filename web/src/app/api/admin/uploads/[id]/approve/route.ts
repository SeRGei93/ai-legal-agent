export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { approveUpload, type ApproveDecision } from "@/lib/moderation/queries";

/** Схема решения админа при одобрении (новый закон / новая редакция). */
const decisionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("new_work"),
    regnum: z.string().min(1, "Укажите регистрационный номер"),
    name: z.string().min(1, "Укажите название"),
    adoptionDate: z.string().nullish(),
    docNumber: z.string().nullish(),
    versionLabel: z.string().optional().default(""),
    status: z.enum(["current", "upcoming"]),
    inForceFrom: z.string().nullish(),
    inForceTo: z.string().nullish(),
    amendingAct: z.string().nullish(),
  }),
  z.object({
    kind: z.literal("new_version"),
    workId: z.coerce.number().int(),
    versionLabel: z.string().optional().default(""),
    status: z.enum(["current", "upcoming"]),
    inForceFrom: z.string().nullish(),
    inForceTo: z.string().nullish(),
    supersedesId: z.coerce.number().int().nullish(),
    amendingAct: z.string().nullish(),
  }),
]);

/** POST /api/admin/uploads/[id]/approve — одобрить загрузку с назначением редакции */
export async function POST(
  req: NextRequest,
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

  let decision: ApproveDecision;
  try {
    const body = await req.json();
    decision = decisionSchema.parse(body) as ApproveDecision;
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? (err.issues[0]?.message ?? "Некорректные данные")
        : "Некорректное тело запроса";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    await approveUpload(uploadId, decision);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка одобрения";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
