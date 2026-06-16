import { headers } from "next/headers";
import { convertMessages } from "@mastra/core/agent";
import { memory } from "@/mastra/memory";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

/** История сообщений треда в формате AI SDK v6 UIMessage (с проверкой владельца). */
export async function GET(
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

  const { messages } = await memory.recall({ threadId, perPage: false });
  return Response.json({ messages: convertMessages(messages).to("AIV6.UI") });
}
