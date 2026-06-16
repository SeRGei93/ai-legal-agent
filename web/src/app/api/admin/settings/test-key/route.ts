export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { settingsService } from "@/lib/settings/service";

/** POST /api/admin/settings/test-key
 * Тело: { apiKey?: string, baseURL?: string }
 * Проверяет валидность OpenRouter API-ключа через GET {baseURL}/models.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: { apiKey?: string; baseURL?: string } = {};
  try {
    body = await req.json();
  } catch {
    // пустое тело — ок
  }

  const config = await settingsService.getOpenRouterConfig();
  const apiKey = body.apiKey ?? config.apiKey;
  const baseURL = body.baseURL ?? config.baseURL;

  if (!apiKey) {
    return NextResponse.json({ ok: false, error: "API-ключ не задан" });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(`${baseURL}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return NextResponse.json({ ok: false, error: `HTTP ${res.status}: ${text.slice(0, 200)}` });
    }

    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: msg });
  } finally {
    clearTimeout(timeout);
  }
}
