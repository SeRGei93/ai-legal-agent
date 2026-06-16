"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

interface InviteInfo {
  email: string | null;
  role: string;
}

function AcceptInviteForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [checking, setChecking] = useState(true);
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!token) {
        setChecking(false);
        return;
      }
      try {
        const res = await fetch(`/api/invites/${token}`);
        if (!res.ok) {
          if (!cancelled) setInvite(null);
        } else {
          const data = (await res.json()) as InviteInfo;
          if (!cancelled) {
            setInvite(data);
            if (data.email) setEmail(data.email);
          }
        }
      } catch {
        if (!cancelled) setInvite(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function handleAccept(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, name, email, password }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Не удалось активировать приглашение");
      } else {
        router.push("/login?invited=1");
      }
    } catch {
      setError("Ошибка соединения");
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div className="w-full max-w-md bg-white rounded-lg shadow p-8 text-center text-sm text-gray-500">
        Проверяем приглашение…
      </div>
    );
  }

  if (!token || !invite) {
    return (
      <div className="w-full max-w-md bg-white rounded-lg shadow p-8 space-y-4 text-center">
        <h1 className="text-2xl font-semibold text-gray-900">Регистрация закрыта</h1>
        <p className="text-sm text-gray-600">
          Создание аккаунтов доступно только по приглашению администратора.
          {token ? " Это приглашение недействительно или уже использовано." : ""}
        </p>
        <Link href="/login" className="text-blue-600 hover:underline text-sm">
          Перейти ко входу
        </Link>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md bg-white rounded-lg shadow p-8 space-y-6">
      <div className="text-center space-y-1">
        <h1 className="text-2xl font-semibold text-gray-900">Активация приглашения</h1>
        <p className="text-sm text-gray-500">
          Роль:{" "}
          <span className="font-medium">
            {invite.role === "admin" ? "Администратор" : "Пользователь"}
          </span>
        </p>
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleAccept} className="space-y-4">
        <div>
          <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-1">
            Имя
          </label>
          <input
            id="name"
            type="text"
            required
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            readOnly={!!invite.email}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 read-only:bg-gray-50 read-only:text-gray-500"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1">
            Пароль
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {loading ? "Активируем…" : "Создать аккаунт"}
        </button>
      </form>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <Suspense>
        <AcceptInviteForm />
      </Suspense>
    </div>
  );
}
