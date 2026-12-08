import { NextResponse, type NextRequest } from "next/server";

// Optimistic redirects only (cookie presence). Authoritative checks happen in
// requireUser()/requireUserOrRedirect() on every page and API route.
const SESSION_COOKIE = "speaklyt_session";

export function proxy(request: NextRequest) {
  const { pathname, search, searchParams } = request.nextUrl;
  const hasSession = !!request.cookies.get(SESSION_COOKIE)?.value;

  if (pathname === "/app" || pathname.startsWith("/app/")) {
    if (!hasSession) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if ((pathname === "/login" || pathname === "/register") && hasSession && !searchParams.has("reauth")) {
    // `reauth=1` is set by requireUserOrRedirect() when the cookie is stale; don't loop.
    const next = searchParams.get("next");
    const url = request.nextUrl.clone();
    url.pathname = next && next.startsWith("/app") && !next.startsWith("//") ? next.split("?")[0]! : "/app";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/app", "/app/:path*", "/login", "/register"],
};
