import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { messageRatings } from "@/lib/db/schema";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

/** Оценка ответа ассистента: rating = true (лайк) | false (дизлайк) | null (снять). */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ messageId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const { messageId } = await params;
  const body = await req.json();
  const rating: boolean | null =
    body.rating === null ? null : Boolean(body.rating);
  const threadId: string = body.threadId ?? "";
  const llmModel: string | undefined = body.llmModel;

  await db
    .insert(messageRatings)
    .values({
      messageId,
      threadId,
      userId: session.user.id,
      rating,
      llmModel,
    })
    .onConflictDoUpdate({
      target: messageRatings.messageId,
      set: { rating, updatedAt: new Date() },
    });

  return Response.json({ ok: true, messageId, rating });
}

/** Текущая оценка сообщения. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ messageId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { messageId } = await params;
  const [row] = await db
    .select()
    .from(messageRatings)
    .where(eq(messageRatings.messageId, messageId))
    .limit(1);
  return Response.json({ rating: row?.rating ?? null });
}
