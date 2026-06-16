import { headers } from "next/headers";
import { memory } from "@/mastra/memory";
import { auth } from "@/lib/auth";
import { generateChatTitle } from "@/lib/chat/title";

export const runtime = "nodejs";

interface ContentPart {
  type?: string;
  text?: string;
}
interface IncomingMessage {
  role: string;
  content?: string | ContentPart[];
  parts?: ContentPart[];
}

function extractText(m: IncomingMessage): string {
  if (typeof m.content === "string") return m.content;
  // assistant-ui кладёт текст в content как массив частей [{type:"text", text}]
  const parts = Array.isArray(m.content)
    ? m.content
    : Array.isArray(m.parts)
      ? m.parts
      : [];
  return parts
    .filter((p) => p?.type === "text" && p?.text)
    .map((p) => p.text)
    .join(" ");
}

/** Генерация и сохранение заголовка треда по первым сообщениям диалога. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return new Response("Unauthorized", { status: 401 });

  const { threadId } = await params;
  const body = await req.json();
  const messages: IncomingMessage[] = body.messages ?? [];

  const dialog = messages
    .slice(0, 4)
    .map((m) => ({ role: m.role, text: extractText(m).trim() }))
    .filter((m) => m.text.length > 0)
    .map(
      (m) => `${m.role === "user" ? "Пользователь" : "Ассистент"}: ${m.text}`,
    )
    .join("\n");

  // Пустой диалог (нет текста) — не зовём LLM, оставляем дефолт
  const title = dialog ? await generateChatTitle(dialog) : "Новый чат";
  const existing = await memory.getThreadById({
    threadId,
    resourceId: session.user.id,
  });
  await memory.updateThread({
    id: threadId,
    title,
    metadata: existing?.metadata ?? {},
  });
  return Response.json({ title });
}
