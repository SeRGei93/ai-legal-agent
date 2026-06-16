import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Самостоятельная регистрация отключена — создание аккаунтов только по инвайту.
  // Инвайт-приём вызывает auth.api.signUpEmail в процессе (в обход этого роута).
  if (pathname.startsWith("/api/auth/sign-up")) {
    return NextResponse.json(
      { error: "Регистрация отключена. Доступ только по приглашению." },
      { status: 403 },
    );
  }

  // Защита /chat и /admin — требуется сессия
  if (pathname.startsWith("/chat") || pathname.startsWith("/admin")) {
    const sessionCookie = getSessionCookie(request);
    if (!sessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/chat/:path*", "/admin/:path*", "/api/auth/sign-up/:path*"],
};
