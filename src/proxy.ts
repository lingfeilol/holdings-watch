import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { selfHostEnabled } from "@/lib/self-host-mode";
import { selfHostPassword, selfHostSessionOk } from "@/lib/self-host";

export default function proxy(request: NextRequest) {
  if (!selfHostEnabled()) return NextResponse.next();
  const { pathname } = request.nextUrl;
  if (pathname === "/login" || pathname.startsWith("/api/login") || pathname === "/api/cron") {
    return NextResponse.next();
  }

  if (selfHostPassword().length < 8 || !selfHostSessionOk(request)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "请先输入访问口令" }, { status: 401 });
    }
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
