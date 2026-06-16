import { redirect } from "next/navigation";

// Чат переехал на корень "/". Сохраняем /chat как редирект для старых ссылок.
export default function ChatPage() {
  redirect("/");
}
