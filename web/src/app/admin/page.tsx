import { redirect } from "next/navigation";

// /admin → настройки (внутри admin-layout, который проверяет роль admin).
export default function AdminIndexPage() {
  redirect("/admin/settings");
}
