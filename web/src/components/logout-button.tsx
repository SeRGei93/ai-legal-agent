"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";

/** Кнопка выхода из аккаунта (better-auth signOut → /login). */
export function LogoutButton({
  className,
}: {
  className?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleLogout() {
    setLoading(true);
    try {
      await signOut();
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className={
        className ??
        "w-full justify-start gap-2 text-gray-600 hover:text-gray-900"
      }
      disabled={loading}
      onClick={handleLogout}
    >
      <LogOut className="h-4 w-4" />
      {loading ? "Выходим…" : "Выйти"}
    </Button>
  );
}
