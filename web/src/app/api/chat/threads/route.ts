import { headers } from "next/headers";
import { memory } from "@/mastra/memory";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

/** Список тредов (чатов) текущего пользователя для сайдбара. */
export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const res = await memory.listThreads({
    filter: { resourceId: session.user.id },
    perPage: false,
  });
  const threads = Array.isArray(res)
    ? res
    : ((res as { threads?: unknown[] }).threads ?? []);
  return Response.json({ threads });
}
