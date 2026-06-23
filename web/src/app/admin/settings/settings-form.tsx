"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Props {
  initialSettings: Record<string, string>;
  allowedModels: string[];
}

/** Список опций модели: разрешённые + текущая (чтобы не потерять сохранённое). */
function modelOptions(allowed: string[], current: string): string[] {
  const set = new Set(allowed);
  if (current) set.add(current);
  return Array.from(set).sort();
}

export function SettingsForm({ initialSettings, allowedModels }: Props) {
  const [settings, setSettings] = useState<Record<string, string>>(initialSettings);
  // Поле ключа хранится отдельно — пусто = не менять
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  function handleChange(key: string, value: string) {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave() {
    setSaving(true);
    try {
      // embedding_model не отправляем — он readonly (смена ломает существующие векторы)
      const payload: Record<string, string> = {
        chat_model: settings.chat_model ?? "",
        classification_model: settings.classification_model ?? "",
        extraction_model: settings.extraction_model ?? "",
        chunk_size: settings.chunk_size ?? "",
        system_prompt: settings.system_prompt ?? "",
        classify_document_prompt: settings.classify_document_prompt ?? "",
        classify_sections_prompt: settings.classify_sections_prompt ?? "",
        title_prompt: settings.title_prompt ?? "",
      };

      // Ключ отправляем только если пользователь ввёл новое непустое значение
      // и оно не является маской (не содержит ••)
      if (apiKeyInput && !apiKeyInput.includes("••")) {
        payload.openrouter_api_key = apiKeyInput;
      }

      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const updated: Record<string, string> = await res.json();
      setSettings(updated);
      // Сбрасываем поле ключа после успешного сохранения
      setApiKeyInput("");
      toast.success("Настройки сохранены");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Ошибка сохранения: ${msg}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleTestKey() {
    setTesting(true);
    try {
      const body: Record<string, string> = {};
      if (apiKeyInput && !apiKeyInput.includes("••")) {
        body.apiKey = apiKeyInput;
      }

      const res = await fetch("/api/admin/settings/test-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data: { ok: boolean; error?: string } = await res.json();
      if (data.ok) {
        toast.success("Ключ действителен — соединение с OpenRouter установлено");
      } else {
        toast.error(`Ключ недействителен: ${data.error ?? "неизвестная ошибка"}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(`Ошибка проверки: ${msg}`);
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <Toaster />
      <Tabs defaultValue="models">
        <TabsList className="mb-6">
          <TabsTrigger value="models">Модели</TabsTrigger>
          <TabsTrigger value="prompts">Промпты</TabsTrigger>
          <TabsTrigger value="api-key">OpenRouter ключ</TabsTrigger>
        </TabsList>

        {/* Вкладка: Модели */}
        <TabsContent value="models">
          <Card>
            <CardHeader>
              <CardTitle>Языковые модели</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="chat_model">Модель чата</Label>
                <Select
                  value={settings.chat_model ?? ""}
                  onValueChange={(v) => handleChange("chat_model", v)}
                >
                  <SelectTrigger id="chat_model" className="w-full">
                    <SelectValue placeholder="Выберите модель" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelOptions(allowedModels, settings.chat_model ?? "").map(
                      (m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ),
                    )}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500">
                  Список моделей редактируется в разделе{" "}
                  <a href="/admin/models" className="underline">
                    Модели
                  </a>
                  .
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="embedding_model">Модель эмбеддингов</Label>
                <Input
                  id="embedding_model"
                  value={settings.embedding_model ?? ""}
                  readOnly
                  disabled
                  className="opacity-70"
                />
                <p className="text-xs text-gray-500">
                  Зафиксирована: размерность вектора жёстко задана в схеме БД (vector 2000),
                  а смена модели сделала бы существующие эмбеддинги несовместимыми.
                  Изменение возможно только через миграцию и полную переиндексацию.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="classification_model">Модель классификации</Label>
                <Select
                  value={settings.classification_model ?? ""}
                  onValueChange={(v) => handleChange("classification_model", v)}
                >
                  <SelectTrigger id="classification_model" className="w-full">
                    <SelectValue placeholder="Выберите модель" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelOptions(
                      allowedModels,
                      settings.classification_model ?? "",
                    ).map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="extraction_model">Модель извлечения метаданных</Label>
                <Select
                  value={settings.extraction_model ?? ""}
                  onValueChange={(v) => handleChange("extraction_model", v)}
                >
                  <SelectTrigger id="extraction_model" className="w-full">
                    <SelectValue placeholder="Выберите модель" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelOptions(
                      allowedModels,
                      settings.extraction_model ?? "",
                    ).map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500">
                  Используется при разборе шапки загруженного документа (поля
                  модерации: название, номер, даты, изменяющий акт).
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="chunk_size">Размер чанка (символы)</Label>
                <Input
                  id="chunk_size"
                  type="number"
                  value={settings.chunk_size ?? ""}
                  onChange={(e) => handleChange("chunk_size", e.target.value)}
                  placeholder="3000"
                />
                <p className="text-xs text-gray-500">
                  Максимум символов на чанк. Рекомендуется 3000 (~1200 токенов): большинство
                  статей остаются целым чанком, поиск точнее. Меньше — точнее ретрив, но больше
                  дробление; применяется к новым индексациям.
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Вкладка: Промпты */}
        <TabsContent value="prompts">
          <Card>
            <CardHeader>
              <CardTitle>Системные промпты</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="system_prompt">Системный промпт (чат)</Label>
                <Textarea
                  id="system_prompt"
                  value={settings.system_prompt ?? ""}
                  onChange={(e) => handleChange("system_prompt", e.target.value)}
                  placeholder="Вы — юридический ассистент..."
                  className="font-mono text-sm resize-y min-h-40"
                  rows={8}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="classify_document_prompt">Промпт классификации документа</Label>
                <Textarea
                  id="classify_document_prompt"
                  value={settings.classify_document_prompt ?? ""}
                  onChange={(e) => handleChange("classify_document_prompt", e.target.value)}
                  placeholder="Промпт для классификации документа..."
                  className="font-mono text-sm resize-y min-h-40"
                  rows={8}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="classify_sections_prompt">Промпт классификации разделов</Label>
                <Textarea
                  id="classify_sections_prompt"
                  value={settings.classify_sections_prompt ?? ""}
                  onChange={(e) => handleChange("classify_sections_prompt", e.target.value)}
                  placeholder="Промпт для классификации разделов..."
                  className="font-mono text-sm resize-y min-h-40"
                  rows={8}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="title_prompt">Промпт генерации заголовка</Label>
                <Textarea
                  id="title_prompt"
                  value={settings.title_prompt ?? ""}
                  onChange={(e) => handleChange("title_prompt", e.target.value)}
                  placeholder="Промпт для генерации заголовка чата..."
                  className="font-mono text-sm resize-y min-h-32"
                  rows={6}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Вкладка: OpenRouter ключ */}
        <TabsContent value="api-key">
          <Card>
            <CardHeader>
              <CardTitle>API-ключ OpenRouter</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="openrouter_api_key">API-ключ</Label>
                <Input
                  id="openrouter_api_key"
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={settings.openrouter_api_key || "Ключ не задан — введите новый"}
                  autoComplete="off"
                />
                <p className="text-xs text-gray-500">
                  Оставьте пустым, чтобы не изменять текущий ключ. Текущее значение: {settings.openrouter_api_key || "не задан"}
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={handleTestKey}
                disabled={testing}
              >
                {testing ? "Проверяем..." : "Проверить ключ"}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <div className="mt-6 flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? "Сохраняем..." : "Сохранить"}
        </Button>
      </div>
    </>
  );
}
