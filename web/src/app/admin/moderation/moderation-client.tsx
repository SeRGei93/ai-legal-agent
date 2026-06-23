"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { Upload } from "@/lib/db/schema";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Toaster } from "@/components/ui/sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

type UploadRow = Upload;
type SuggestedMeta = NonNullable<UploadRow["suggestedMeta"]>;

type WorkOption = {
  id: number;
  name: string;
  regnum: string;
  docNumber: string | null;
};

/** Регистрационный номер-подсказка из имени файла (админ может переопределить). */
function suggestRegnum(filename: string): string {
  const withoutExt = filename.replace(/\.[^/.]+$/, "").trim();
  return withoutExt.replace(/[^a-zA-Z0-9а-яёА-ЯЁ_-]/g, "-").slice(0, 200);
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Ожидает",
  approved: "Одобрен",
  rejected: "Отклонён",
  indexing: "Индексируется",
  indexed: "Проиндексирован",
  failed: "Ошибка",
};

const STATUS_VARIANT: Record<
  string,
  "default" | "secondary" | "destructive" | "outline"
> = {
  pending: "secondary",
  approved: "default",
  rejected: "destructive",
  indexing: "secondary",
  indexed: "default",
  failed: "destructive",
};

const TABS = [
  { value: "all", label: "Все" },
  { value: "pending", label: "Ожидают" },
  { value: "approved", label: "Одобрены" },
  { value: "rejected", label: "Отклонены" },
  { value: "indexed", label: "Проиндексированы" },
  { value: "failed", label: "Ошибки" },
];

function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface ModerationClientProps {
  initialUploads: UploadRow[];
  works: WorkOption[];
}

/** Состояние формы назначения редакции при одобрении. */
interface ApproveForm {
  kind: "new_work" | "new_version";
  // новый закон
  regnum: string;
  name: string;
  adoptionDate: string;
  docNumber: string;
  // существующий закон
  workId: string;
  // редакция
  versionLabel: string;
  status: "current" | "upcoming";
  inForceFrom: string;
  inForceTo: string;
  amendingAct: string;
}

export function ModerationClient({
  initialUploads,
  works,
}: ModerationClientProps) {
  const router = useRouter();
  const [uploads, setUploads] = useState<UploadRow[]>(initialUploads);
  const [activeTab, setActiveTab] = useState("pending");
  const [loading, setLoading] = useState<number | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  // Диалог предпросмотра
  const [previewUpload, setPreviewUpload] = useState<UploadRow | null>(null);

  // Диалог одобрения (назначение редакции)
  const [approveTarget, setApproveTarget] = useState<UploadRow | null>(null);
  const [form, setForm] = useState<ApproveForm | null>(null);

  // Диалог отклонения
  const [rejectTarget, setRejectTarget] = useState<UploadRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  /** Форма одобрения, предзаполненная метаданными LLM (suggestedMeta). */
  function formFromUpload(upload: UploadRow): ApproveForm {
    const s = upload.suggestedMeta;
    return {
      kind: upload.matchedWorkId ? "new_version" : "new_work",
      regnum: suggestRegnum(upload.originalFilename),
      name: s?.name ?? upload.title ?? "",
      adoptionDate: s?.adoptionDate ?? "",
      docNumber: s?.docNumber ?? upload.docNumber ?? "",
      workId: upload.matchedWorkId ? String(upload.matchedWorkId) : "",
      versionLabel: s?.versionLabel ?? "",
      status: s?.status ?? "current",
      inForceFrom: s?.inForceFrom ?? "",
      inForceTo: s?.inForceTo ?? "",
      amendingAct: s?.amendingAct ?? "",
    };
  }

  /** Открыть модалку «Изменить и одобрить» с префиллом. */
  function openApprove(upload: UploadRow) {
    setApproveTarget(upload);
    setForm(formFromUpload(upload));
  }

  /** Проверка обязательных полей. Возвращает текст ошибки или null. */
  function validateForm(f: ApproveForm): string | null {
    if (f.kind === "new_version" && !f.workId)
      return "Выберите закон, к которому относится редакция";
    if (f.kind === "new_work" && !f.name.trim())
      return "Не удалось определить название — заполните вручную";
    if (f.status === "current" && !f.inForceFrom)
      return "Для действующей редакции укажите дату вступления в силу";
    return null;
  }

  /** Тело решения одобрения из формы. */
  function buildApproveBody(f: ApproveForm) {
    const base = {
      versionLabel: f.versionLabel.trim(),
      status: f.status,
      inForceFrom: f.inForceFrom || null,
      inForceTo: f.inForceTo || null,
      amendingAct: f.amendingAct.trim() || null,
    };
    return f.kind === "new_work"
      ? {
          kind: "new_work" as const,
          regnum: f.regnum.trim(),
          name: f.name.trim(),
          adoptionDate: f.adoptionDate || null,
          docNumber: f.docNumber.trim() || null,
          ...base,
        }
      : { kind: "new_version" as const, workId: Number(f.workId), ...base };
  }

  /** Отправка решения одобрения. Возвращает true при успехе. */
  async function submitApprove(
    uploadId: number,
    body: ReturnType<typeof buildApproveBody>,
    displayTitle: string,
  ): Promise<boolean> {
    setLoading(uploadId);
    try {
      const res = await fetch(`/api/admin/uploads/${uploadId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        toast.success(`«${displayTitle}» поставлен в очередь индексации`);
        await refreshUploads();
        router.refresh();
        return true;
      }
      const data: { error?: string } = await res.json();
      toast.error(data.error ?? "Ошибка одобрения");
      return false;
    } catch {
      toast.error("Ошибка сети");
      return false;
    } finally {
      setLoading(null);
    }
  }

  /** Одобрить одним кликом по предзаполненным метаданным (без модалки). */
  async function quickApprove(upload: UploadRow) {
    const f = formFromUpload(upload);
    const err = validateForm(f);
    if (err) {
      // данных не хватает — открываем модалку для ручной правки
      openApprove(upload);
      toast.warning(err);
      return;
    }
    await submitApprove(
      upload.id,
      buildApproveBody(f),
      upload.title ?? upload.originalFilename,
    );
  }

  function patchForm(patch: Partial<ApproveForm>) {
    setForm((f) => (f ? { ...f, ...patch } : f));
  }

  const filtered =
    activeTab === "all"
      ? uploads
      : uploads.filter((u) => u.status === activeTab);

  async function refreshUploads() {
    try {
      const res = await fetch("/api/admin/uploads");
      if (res.ok) {
        const data: UploadRow[] = await res.json();
        setUploads(data);
      }
    } catch {
      // молча — пользователь может нажать обновить страницу
    }
  }

  /** Ручной вызов LLM: заполнить поля формы из текста документа. */
  async function suggestMeta() {
    if (!approveTarget) return;
    setSuggesting(true);
    try {
      const res = await fetch(
        `/api/admin/uploads/${approveTarget.id}/suggest-meta`,
        { method: "POST" },
      );
      const data: { meta?: SuggestedMeta; error?: string } = await res.json();
      if (!res.ok || !data.meta) {
        toast.error(data.error ?? "Не удалось извлечь метаданные");
        return;
      }
      const m = data.meta;
      patchForm({
        name: m.name ?? "",
        docNumber: m.docNumber ?? "",
        adoptionDate: m.adoptionDate ?? "",
        status: m.status ?? "current",
        inForceFrom: m.inForceFrom ?? "",
        inForceTo: m.inForceTo ?? "",
        amendingAct: m.amendingAct ?? "",
        versionLabel: m.versionLabel ?? "",
      });
      // обновляем строку, чтобы one-click «Одобрить» использовал свежие данные
      setUploads((prev) =>
        prev.map((u) =>
          u.id === approveTarget.id ? { ...u, suggestedMeta: m } : u,
        ),
      );
      toast.success("Поля заполнены из документа");
    } catch {
      toast.error("Ошибка сети");
    } finally {
      setSuggesting(false);
    }
  }

  async function handleApproveSubmit() {
    if (!approveTarget || !form) return;
    const err = validateForm(form);
    if (err) {
      toast.error(err);
      return;
    }
    const ok = await submitApprove(
      approveTarget.id,
      buildApproveBody(form),
      approveTarget.title ?? approveTarget.originalFilename,
    );
    if (ok) {
      setApproveTarget(null);
      setForm(null);
    }
  }

  async function handleRejectConfirm() {
    if (!rejectTarget) return;
    setLoading(rejectTarget.id);
    try {
      const res = await fetch(`/api/admin/uploads/${rejectTarget.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      });
      if (res.ok) {
        toast.success(`«${rejectTarget.title ?? rejectTarget.originalFilename}» отклонён`);
        setRejectTarget(null);
        setRejectReason("");
        await refreshUploads();
        router.refresh();
      } else {
        const data: { error?: string } = await res.json();
        toast.error(data.error ?? "Ошибка отклонения");
      }
    } catch {
      toast.error("Ошибка сети");
    } finally {
      setLoading(null);
    }
  }

  return (
    <>
      <Toaster />

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="mb-4">
          {TABS.map((tab) => {
            const count =
              tab.value === "all"
                ? uploads.length
                : uploads.filter((u) => u.status === tab.value).length;
            return (
              <TabsTrigger key={tab.value} value={tab.value}>
                {tab.label}
                {count > 0 && (
                  <span className="ml-1.5 text-xs opacity-70">({count})</span>
                )}
              </TabsTrigger>
            );
          })}
        </TabsList>

        {TABS.map((tab) => (
          <TabsContent key={tab.value} value={tab.value}>
            {filtered.length === 0 ? (
              <p className="text-sm text-gray-500 py-8 text-center">
                Нет записей
              </p>
            ) : (
              <div className="rounded-md border bg-white overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[200px]">Файл</TableHead>
                      <TableHead>Заголовок</TableHead>
                      <TableHead className="w-[120px]">Статус</TableHead>
                      <TableHead className="w-[150px]">Дата загрузки</TableHead>
                      <TableHead className="w-[180px]">Действия</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((upload) => (
                      <TableRow key={upload.id}>
                        <TableCell className="font-mono text-xs truncate max-w-[200px]">
                          {upload.originalFilename}
                        </TableCell>
                        <TableCell className="text-sm text-gray-700 truncate max-w-[300px]">
                          {upload.title ?? <span className="text-gray-400">—</span>}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              STATUS_VARIANT[upload.status] ?? "outline"
                            }
                          >
                            {STATUS_LABELS[upload.status] ?? upload.status}
                          </Badge>
                          {upload.rejectReason && (
                            <p className="text-xs text-gray-500 mt-1 truncate max-w-[150px]" title={upload.rejectReason}>
                              {upload.rejectReason}
                            </p>
                          )}
                        </TableCell>
                        <TableCell
                          className="text-xs text-gray-500"
                          suppressHydrationWarning
                        >
                          {formatDate(upload.createdAt)}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1.5 flex-wrap">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPreviewUpload(upload)}
                            >
                              Просмотр
                            </Button>
                            {(upload.status === "pending" ||
                              upload.status === "rejected") && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => quickApprove(upload)}
                                  disabled={loading === upload.id}
                                >
                                  {loading === upload.id
                                    ? "..."
                                    : "Одобрить"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openApprove(upload)}
                                  disabled={loading === upload.id}
                                >
                                  Изменить
                                </Button>
                                {upload.matchedWorkId && (
                                  <Badge variant="outline" title="Похоже на существующий закон">
                                    редакция?
                                  </Badge>
                                )}
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  onClick={() => {
                                    setRejectTarget(upload);
                                    setRejectReason("");
                                  }}
                                  disabled={loading === upload.id}
                                >
                                  Отклонить
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>

      {/* Диалог предпросмотра markdown */}
      <Dialog
        open={!!previewUpload}
        onOpenChange={(open) => !open && setPreviewUpload(null)}
      >
        <DialogContent className="max-w-3xl w-full">
          <DialogHeader>
            <DialogTitle className="truncate">
              {previewUpload?.title ?? previewUpload?.originalFilename}
            </DialogTitle>
          </DialogHeader>
          <div className="text-xs text-gray-500 space-y-1 mb-2">
            <div>
              <span className="font-medium">Файл:</span>{" "}
              {previewUpload?.originalFilename}
            </div>
            <div>
              <span className="font-medium">Статус:</span>{" "}
              {previewUpload
                ? (STATUS_LABELS[previewUpload.status] ?? previewUpload.status)
                : ""}
            </div>
            {previewUpload?.rejectReason && (
              <div>
                <span className="font-medium">Причина отклонения:</span>{" "}
                {previewUpload.rejectReason}
              </div>
            )}
          </div>
          <ScrollArea className="h-[60vh] w-full rounded border bg-gray-50 p-3">
            <pre className="text-xs font-mono whitespace-pre-wrap break-words text-gray-800">
              {previewUpload?.markdown ?? "Нет содержимого"}
            </pre>
          </ScrollArea>
          <DialogFooter className="gap-2 pt-2">
            {previewUpload &&
              (previewUpload.status === "pending" ||
                previewUpload.status === "rejected") && (
                <>
                  <Button
                    onClick={() => {
                      const u = previewUpload;
                      setPreviewUpload(null);
                      openApprove(u);
                    }}
                    disabled={loading === previewUpload.id}
                  >
                    Одобрить
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      setRejectTarget(previewUpload);
                      setRejectReason("");
                      setPreviewUpload(null);
                    }}
                    disabled={loading === previewUpload.id}
                  >
                    Отклонить
                  </Button>
                </>
              )}
            <Button variant="outline" onClick={() => setPreviewUpload(null)}>
              Закрыть
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог одобрения: назначение редакции */}
      <Dialog
        open={!!approveTarget}
        onOpenChange={(open) => {
          if (!open) {
            setApproveTarget(null);
            setForm(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="truncate">
              Одобрение: {approveTarget?.title ?? approveTarget?.originalFilename}
            </DialogTitle>
          </DialogHeader>

          {form && (
            <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
              {approveTarget?.matchedWorkId && (
                <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Похоже на существующий закон — возможно, это новая редакция.
                </p>
              )}

              {/* Тип: новый закон / новая редакция */}
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={form.kind === "new_work" ? "default" : "outline"}
                  onClick={() => patchForm({ kind: "new_work" })}
                >
                  Новый закон
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={form.kind === "new_version" ? "default" : "outline"}
                  onClick={() => patchForm({ kind: "new_version" })}
                >
                  Новая редакция закона
                </Button>
              </div>

              {/* Ручное LLM-извлечение из текста документа */}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={suggestMeta}
                disabled={suggesting}
              >
                {suggesting ? "Извлекаю из документа…" : "✨ Заполнить из документа (ИИ)"}
              </Button>

              {form.kind === "new_work" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2 space-y-1">
                    <Label htmlFor="f-name">Название закона</Label>
                    <Input
                      id="f-name"
                      value={form.name}
                      onChange={(e) => patchForm({ name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="f-regnum">Рег. номер</Label>
                    <Input
                      id="f-regnum"
                      value={form.regnum}
                      onChange={(e) => patchForm({ regnum: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="f-docnum">Номер акта</Label>
                    <Input
                      id="f-docnum"
                      value={form.docNumber}
                      onChange={(e) => patchForm({ docNumber: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="f-adopt">Дата принятия</Label>
                    <Input
                      id="f-adopt"
                      placeholder="26 июля 1999 г."
                      value={form.adoptionDate}
                      onChange={(e) => patchForm({ adoptionDate: e.target.value })}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1">
                  <Label>Закон</Label>
                  <Select
                    value={form.workId}
                    onValueChange={(v) => patchForm({ workId: v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Выберите закон" />
                    </SelectTrigger>
                    <SelectContent>
                      {works.map((w) => (
                        <SelectItem key={w.id} value={String(w.id)}>
                          {w.name}
                          {w.docNumber ? ` (№ ${w.docNumber})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Параметры редакции */}
              <div className="grid grid-cols-2 gap-3 border-t pt-3">
                <div className="col-span-2 space-y-1">
                  <Label htmlFor="f-vlabel">Название редакции</Label>
                  <Input
                    id="f-vlabel"
                    placeholder={
                      form.inForceFrom
                        ? `Редакция от ${form.inForceFrom}`
                        : "Редакция от …"
                    }
                    value={form.versionLabel}
                    onChange={(e) => patchForm({ versionLabel: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Статус</Label>
                  <Select
                    value={form.status}
                    onValueChange={(v) =>
                      patchForm({ status: v as "current" | "upcoming" })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="current">Действующая</SelectItem>
                      <SelectItem value="upcoming">Будущая</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="f-from">Вступает в силу</Label>
                  <Input
                    id="f-from"
                    type="date"
                    value={form.inForceFrom}
                    onChange={(e) => patchForm({ inForceFrom: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="f-to">Действует по (опц.)</Label>
                  <Input
                    id="f-to"
                    type="date"
                    value={form.inForceTo}
                    onChange={(e) => patchForm({ inForceTo: e.target.value })}
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label htmlFor="f-act">Изменяющий акт (опц.)</Label>
                  <Input
                    id="f-act"
                    placeholder="Закон от … № …"
                    value={form.amendingAct}
                    onChange={(e) => patchForm({ amendingAct: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              onClick={handleApproveSubmit}
              disabled={loading === approveTarget?.id}
            >
              {loading === approveTarget?.id ? "..." : "Одобрить и проиндексировать"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setApproveTarget(null);
                setForm(null);
              }}
            >
              Отмена
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог отклонения с причиной */}
      <Dialog
        open={!!rejectTarget}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null);
            setRejectReason("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Отклонить документ</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-gray-600 mb-2">
            Документ:{" "}
            <span className="font-medium">
              {rejectTarget?.title ?? rejectTarget?.originalFilename}
            </span>
          </p>
          <Textarea
            placeholder="Причина отклонения (необязательно)"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={3}
          />
          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="destructive"
              onClick={handleRejectConfirm}
              disabled={loading === rejectTarget?.id}
            >
              {loading === rejectTarget?.id ? "..." : "Отклонить"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setRejectTarget(null);
                setRejectReason("");
              }}
            >
              Отмена
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
