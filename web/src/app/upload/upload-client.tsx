"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { type Upload } from "@/lib/db/schema";

type UploadWithoutMarkdown = Omit<Upload, "markdown">;

interface UploadClientProps {
  initialUploads: UploadWithoutMarkdown[];
}

type StatusColor =
  | "pending"
  | "approved"
  | "rejected"
  | "indexing"
  | "indexed"
  | "failed";

function StatusBadge({ status }: { status: string }) {
  const config: Record<StatusColor, { label: string; className: string }> = {
    pending: {
      label: "Ожидает",
      className: "bg-yellow-100 text-yellow-800 border-yellow-200",
    },
    approved: {
      label: "Одобрен",
      className: "bg-green-100 text-green-800 border-green-200",
    },
    rejected: {
      label: "Отклонён",
      className: "bg-red-100 text-red-800 border-red-200",
    },
    indexing: {
      label: "Индексация",
      className: "bg-blue-100 text-blue-800 border-blue-200",
    },
    indexed: {
      label: "Проиндексирован",
      className: "bg-green-100 text-green-800 border-green-200",
    },
    failed: {
      label: "Ошибка",
      className: "bg-red-100 text-red-800 border-red-200",
    },
  };

  const cfg = config[status as StatusColor] ?? {
    label: status,
    className: "bg-gray-100 text-gray-800 border-gray-200",
  };

  return (
    <Badge variant="outline" className={cfg.className}>
      {cfg.label}
    </Badge>
  );
}

function formatDate(date: Date | string | null): string {
  if (!date) return "—";
  return new Date(date).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function UploadClient({ initialUploads }: UploadClientProps) {
  const [uploads, setUploads] = useState<UploadWithoutMarkdown[]>(initialUploads);
  const [isLoading, setIsLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleUpload() {
    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      toast.error("Выберите файл для загрузки");
      return;
    }

    setIsLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });

      const data = (await res.json()) as UploadWithoutMarkdown & { error?: string };

      if (!res.ok) {
        toast.error(data.error ?? "Ошибка загрузки файла");
        return;
      }

      setUploads((prev) => [data, ...prev]);
      toast.success(`Файл «${data.originalFilename}» загружен и ожидает проверки`);

      // Сбрасываем input
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch {
      toast.error("Сетевая ошибка при загрузке файла");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <>
      <Toaster />
      <div className="container mx-auto max-w-4xl py-8 space-y-6">
        <h1 className="text-2xl font-bold">Загрузка документов</h1>

        {/* Форма загрузки */}
        <Card>
          <CardHeader>
            <CardTitle>Загрузить документ</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1">
                <label htmlFor="file-input" className="text-sm font-medium">
                  Файл (.doc, .docx)
                </label>
                <Input
                  id="file-input"
                  ref={fileInputRef}
                  type="file"
                  accept=".doc,.docx"
                  disabled={isLoading}
                  className="cursor-pointer"
                />
              </div>
              <Button
                onClick={handleUpload}
                disabled={isLoading}
                className="shrink-0"
              >
                {isLoading ? "Загрузка..." : "Загрузить"}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Максимальный размер файла: 25 МБ. После загрузки документ будет
              отправлен на проверку модератором.
            </p>
          </CardContent>
        </Card>

        {/* Таблица загрузок */}
        <Card>
          <CardHeader>
            <CardTitle>Мои загрузки</CardTitle>
          </CardHeader>
          <CardContent>
            {uploads.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">
                Вы ещё не загружали документы
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Файл</TableHead>
                    <TableHead>Название</TableHead>
                    <TableHead>Статус</TableHead>
                    <TableHead>Дата</TableHead>
                    <TableHead>Причина отказа</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {uploads.map((upload) => (
                    <TableRow key={upload.id}>
                      <TableCell className="font-mono text-xs max-w-[200px] truncate">
                        {upload.originalFilename}
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate">
                        {upload.title ?? "—"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={upload.status} />
                      </TableCell>
                      <TableCell
                        className="whitespace-nowrap text-sm text-muted-foreground"
                        suppressHydrationWarning
                      >
                        {formatDate(upload.createdAt)}
                      </TableCell>
                      <TableCell className="max-w-[200px] text-sm text-red-600">
                        {upload.rejectReason ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
