import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { LogoutButton } from "@/components/logout-button";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireAdmin(await headers());
  if (!session) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen flex bg-gray-50">
      {/* Сайдбар */}
      <aside className="w-56 shrink-0 border-r border-gray-200 bg-white flex flex-col">
        <div className="px-6 py-5 border-b border-gray-200">
          <span className="text-sm font-semibold text-gray-900 uppercase tracking-wide">
            Администрирование
          </span>
        </div>
        <nav className="flex-1 py-4 space-y-1 px-3">
          <Link
            href="/admin/settings"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Настройки
          </Link>
          <Link
            href="/admin/models"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Модели
          </Link>
          <Link
            href="/admin/tools"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Инструменты
          </Link>
          <Link
            href="/upload"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Загрузить документ
          </Link>
          <Link
            href="/admin/moderation"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Модерация
          </Link>
          <Link
            href="/admin/users"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors"
          >
            Пользователи
          </Link>
        </nav>
        <div className="px-3 py-4 border-t border-gray-200 space-y-2">
          <p className="px-3 text-xs text-gray-500 truncate">
            {session.user.email}
          </p>
          <LogoutButton />
        </div>
      </aside>

      {/* Основной контент */}
      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  );
}
