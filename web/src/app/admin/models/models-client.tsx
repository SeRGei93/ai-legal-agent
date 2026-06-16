"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface ModelRow {
  id: number;
  modelId: string;
  label: string | null;
  enabled: boolean;
  createdAt: string | null;
}

interface Props {
  initialModels: ModelRow[];
}

export function ModelsClient({ initialModels }: Props) {
  const [rows, setRows] = useState<ModelRow[]>(initialModels);
  const [busy, setBusy] = useState(false);
  const [modelId, setModelId] = useState("");
  const [label, setLabel] = useState("");

  async function refresh() {
    const res = await fetch("/api/admin/models");
    if (res.ok) setRows((await res.json()).models);
  }

  async function addModel() {
    const id = modelId.trim();
    if (!id) {
      toast.error("Укажите идентификатор модели");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelId: id, label: label.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setModelId("");
      setLabel("");
      await refresh();
      toast.success("Модель добавлена");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function toggleEnabled(id: number, enabled: boolean) {
    // оптимистично
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, enabled } : r)));
    try {
      const res = await fetch(`/api/admin/models/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
      await refresh();
    }
  }

  async function removeModel(id: number, mId: string) {
    if (!confirm(`Удалить модель ${mId} из справочника?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/models/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await refresh();
      toast.success("Модель удалена");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="p-8 space-y-8 max-w-5xl">
      <Toaster />
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Модели</h1>
        <p className="text-sm text-gray-500">
          Справочник разрешённых моделей OpenRouter. Включённые модели доступны
          для выбора в настройках чата и классификации.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Добавить модель</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="model-id">Идентификатор (OpenRouter)</Label>
              <Input
                id="model-id"
                placeholder="deepseek/deepseek-v4-flash:nitro"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="w-80"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="model-label">Название (необязательно)</Label>
              <Input
                id="model-label"
                placeholder="DeepSeek V4 Flash"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="w-64"
              />
            </div>
            <Button onClick={addModel} disabled={busy}>
              Добавить
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Справочник</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Идентификатор</TableHead>
                <TableHead>Название</TableHead>
                <TableHead>Включена</TableHead>
                <TableHead>Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-sm text-gray-500">
                    Моделей пока нет
                  </TableCell>
                </TableRow>
              )}
              {rows.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="text-sm font-mono">{m.modelId}</TableCell>
                  <TableCell className="text-sm">{m.label ?? "—"}</TableCell>
                  <TableCell>
                    <Switch
                      checked={m.enabled}
                      onCheckedChange={(v) => toggleEnabled(m.id, v)}
                      aria-label="Включена"
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      disabled={busy}
                      onClick={() => removeModel(m.id, m.modelId)}
                    >
                      Удалить
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
