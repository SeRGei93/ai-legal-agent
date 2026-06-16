"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

interface InviteRow {
  id: number;
  token: string;
  email: string | null;
  role: string;
  status: "active" | "used" | "expired";
  expiresAt: string | null;
  usedAt: string | null;
}

interface Props {
  currentUserId: string;
  initialUsers: UserRow[];
  initialInvites: InviteRow[];
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const roleSelectClass =
  "rounded-md border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50";

export function UsersClient({ currentUserId, initialUsers, initialInvites }: Props) {
  const [users, setUsers] = useState<UserRow[]>(initialUsers);
  const [invites, setInvites] = useState<InviteRow[]>(initialInvites);
  const [busy, setBusy] = useState(false);

  // Форма создания инвайта
  const [inviteRole, setInviteRole] = useState<"user" | "admin">("user");
  const [inviteEmail, setInviteEmail] = useState("");

  async function refreshUsers() {
    const res = await fetch("/api/admin/users");
    if (res.ok) setUsers((await res.json()).users);
  }
  async function refreshInvites() {
    const res = await fetch("/api/admin/invites");
    if (res.ok) setInvites((await res.json()).invites);
  }

  async function handleCreateInvite() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: inviteRole,
          email: inviteEmail.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setInviteEmail("");
      await refreshInvites();
      const link = `${window.location.origin}/register?token=${data.invite.token}`;
      await navigator.clipboard?.writeText(link).catch(() => {});
      toast.success("Инвайт создан — ссылка скопирована в буфер обмена");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function copyInviteLink(token: string) {
    const link = `${window.location.origin}/register?token=${token}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Ссылка скопирована");
    } catch {
      toast.message(link);
    }
  }

  async function revokeInvite(id: number) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/invites/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await refreshInvites();
      toast.success("Инвайт отозван");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(id: string, role: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      await refreshUsers();
      toast.success("Роль обновлена");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
      await refreshUsers();
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(id: string, email: string) {
    if (!confirm(`Удалить пользователя ${email}?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      await refreshUsers();
      toast.success("Пользователь удалён");
    } catch (err) {
      toast.error(`Ошибка: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  const statusLabel: Record<InviteRow["status"], string> = {
    active: "Активен",
    used: "Использован",
    expired: "Истёк",
  };

  return (
    <div className="p-8 space-y-8 max-w-5xl">
      <Toaster />
      <div>
        <h1 className="text-2xl font-semibold text-gray-900">Пользователи</h1>
        <p className="text-sm text-gray-500">
          Создание аккаунтов — только по одноразовому приглашению.
        </p>
      </div>

      {/* Инвайты */}
      <Card>
        <CardHeader>
          <CardTitle>Приглашения</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="invite-role">Роль</Label>
              <select
                id="invite-role"
                className={roleSelectClass}
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as "user" | "admin")}
              >
                <option value="user">Пользователь</option>
                <option value="admin">Администратор</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="invite-email">Email (необязательно)</Label>
              <Input
                id="invite-email"
                type="email"
                placeholder="привязать к email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-64"
              />
            </div>
            <Button onClick={handleCreateInvite} disabled={busy}>
              Создать инвайт
            </Button>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Роль</TableHead>
                <TableHead>Статус</TableHead>
                <TableHead>Истекает</TableHead>
                <TableHead>Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invites.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-sm text-gray-500">
                    Инвайтов пока нет
                  </TableCell>
                </TableRow>
              )}
              {invites.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="text-sm">{inv.email ?? "любой"}</TableCell>
                  <TableCell className="text-sm">
                    {inv.role === "admin" ? "Администратор" : "Пользователь"}
                  </TableCell>
                  <TableCell className="text-sm">{statusLabel[inv.status]}</TableCell>
                  <TableCell className="text-sm text-gray-500" suppressHydrationWarning>
                    {formatDate(inv.expiresAt)}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      {inv.status === "active" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => copyInviteLink(inv.token)}
                        >
                          Скопировать ссылку
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600"
                        disabled={busy}
                        onClick={() => revokeInvite(inv.id)}
                      >
                        Удалить
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Пользователи */}
      <Card>
        <CardHeader>
          <CardTitle>Учётные записи</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Имя</TableHead>
                <TableHead>Роль</TableHead>
                <TableHead>Создан</TableHead>
                <TableHead>Действия</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="text-sm">
                    {u.email}
                    {u.id === currentUserId && (
                      <span className="ml-2 text-xs text-gray-400">(вы)</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{u.name}</TableCell>
                  <TableCell>
                    <select
                      className={roleSelectClass}
                      value={u.role}
                      disabled={busy || u.id === currentUserId}
                      onChange={(e) => changeRole(u.id, e.target.value)}
                    >
                      <option value="user">Пользователь</option>
                      <option value="admin">Администратор</option>
                    </select>
                  </TableCell>
                  <TableCell className="text-sm text-gray-500" suppressHydrationWarning>
                    {formatDate(u.createdAt)}
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      disabled={busy || u.id === currentUserId}
                      onClick={() => deleteUser(u.id, u.email)}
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
