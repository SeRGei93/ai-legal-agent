import { headers } from "next/headers";
import { memory } from "@/mastra/memory";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

/** Удаление треда (с проверкой владельца). */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const { threadId } = await params;
  const thread = await memory.getThreadById({
    threadId,
    resourceId: session.user.id,
  });
  if (!thread) return new Response("Not found", { status: 404 });

  await memory.deleteThread(threadId);
  return Response.json({ ok: true });
}
