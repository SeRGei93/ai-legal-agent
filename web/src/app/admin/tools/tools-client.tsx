"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { TOOLS_META } from "@/lib/tools/meta";

interface Props {
  /** Текущие описания инструментов по settingKey. */
  initialDescriptions: Record<string, string>;
}

export function ToolsClient({ initialDescriptions }: Props) {
  const [descriptions, setDescriptions] =
    useState<Record<string, string>>(initialDescriptions);
  const [saving, setSaving] = useState(false);

  function handleChange(key: string, value: string) {
    setDescriptions((prev) => ({ ...prev, [key]: value }));
  }

  function resetDescription(key: string, fallback: string) {
    setDescriptions((prev) => ({ ...prev, [key]: fallback }));
  }

  async function handleSave() {
    setSaving(true);
    try {
      const payload: Record<string, string> = {};
      for (const tool of TOOLS_META) {
        payload[tool.settingKey] = descriptions[tool.settingKey] ?? "";
      }

      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const updated: Record<string, string> = await res.json();
      // Подхватываем сохранённые значения описаний инструментов.
      setDescriptions((prev) => {
        const next = { ...prev };
        for (const tool of TOOLS_META) {
          if (typeof updated[tool.settingKey] === "string") {
            next[tool.settingKey] = updated[tool.settingKey];
          }
        }
        return next;
      });
      toast.success("Описания инструментов сохранены");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Ошибка сохранения: ${msg}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <Toaster />

      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Инструменты агента</h1>
          <p className="mt-1 text-sm text-gray-500">
            Инструменты, которые легальный агент вызывает при ответе. Описание
            отправляется модели и влияет на то, когда инструмент будет вызван —
            его можно редактировать. Параметры и формат ответа заданы в коде.
          </p>
        </div>
        <Button onClick={handleSave} disabled={saving} className="shrink-0">
          {saving ? "Сохранение…" : "Сохранить"}
        </Button>
      </div>

      <div className="space-y-6">
        {TOOLS_META.map((tool) => (
          <Card key={tool.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">{tool.title}</CardTitle>
                <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700">
                  {tool.id}
                </code>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Описание (редактируемое) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor={tool.settingKey}>Описание (для модели)</Label>
                  <button
                    type="button"
                    onClick={() => resetDescription(tool.settingKey, tool.defaultDescription)}
                    className="text-xs text-gray-500 hover:text-gray-900 hover:underline"
                  >
                    Сбросить к дефолту
                  </button>
                </div>
                <Textarea
                  id={tool.settingKey}
                  value={descriptions[tool.settingKey] ?? ""}
                  onChange={(e) => handleChange(tool.settingKey, e.target.value)}
                  rows={4}
                  className="font-mono text-xs"
                />
              </div>

              {/* Параметры */}
              <div className="space-y-2">
                <p className="text-sm font-medium text-gray-900">Параметры</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-40">Параметр</TableHead>
                      <TableHead className="w-28">Тип</TableHead>
                      <TableHead className="w-24">Обязателен</TableHead>
                      <TableHead>Описание</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tool.params.map((p) => (
                      <TableRow key={p.name}>
                        <TableCell className="font-mono text-xs">{p.name}</TableCell>
                        <TableCell className="font-mono text-xs text-gray-600">
                          {p.type}
                        </TableCell>
                        <TableCell>
                          {p.required ? (
                            <Badge variant="secondary">да</Badge>
                          ) : (
                            <span className="text-xs text-gray-400">нет</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-gray-600">
                          {p.description}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Формат ответа */}
              <div className="space-y-2">
                <p className="text-sm font-medium text-gray-900">Формат ответа</p>
                <p className="text-xs text-gray-500">{tool.output.summary}</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-56">Поле</TableHead>
                      <TableHead className="w-28">Тип</TableHead>
                      <TableHead>Описание</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tool.output.fields.map((f) => (
                      <TableRow key={f.name}>
                        <TableCell className="font-mono text-xs">{f.name}</TableCell>
                        <TableCell className="font-mono text-xs text-gray-600">
                          {f.type}
                        </TableCell>
                        <TableCell className="text-xs text-gray-600">
                          {f.description}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
