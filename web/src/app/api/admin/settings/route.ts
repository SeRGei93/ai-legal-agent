export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { settingsService } from "@/lib/settings/service";
import { SettingKey, type SettingKeyValue } from "@/lib/settings/keys";

const KNOWN_KEYS = new Set<string>(Object.values(SettingKey));

/** GET /api/admin/settings — возвращает все настройки с замаскированными секретами */
export async function GET(): Promise<NextResponse> {
  const data = await settingsService.getMaskedAll();
  return NextResponse.json(data);
}

/** PUT /api/admin/settings — обновляет настройки */
export async function PUT(req: NextRequest): Promise<NextResponse> {
  const body: Record<string, unknown> = await req.json();

  const valid: Partial<Record<SettingKeyValue, string>> = {};

  for (const [key, value] of Object.entries(body)) {
    // Пропускаем неизвестные ключи
    if (!KNOWN_KEYS.has(key)) continue;
    if (typeof value !== "string") continue;
    // Пропускаем маскированные значения (содержат ••)
    if (value.includes("••")) continue;
    valid[key as SettingKeyValue] = value;
  }

  if (Object.keys(valid).length > 0) {
    await settingsService.setMany(valid);
  }

  const data = await settingsService.getMaskedAll();
  return NextResponse.json(data);
}
