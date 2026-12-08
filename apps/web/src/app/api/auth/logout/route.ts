import { clearedSessionCookie, destroySessionByToken, SESSION_COOKIE } from "@/server/auth/session";
import { noContent, publicRoute } from "@/server/http/handler";

export const POST = publicRoute(async ({ req, setCookie }) => {
  await destroySessionByToken(req.cookies.get(SESSION_COOKIE)?.value);
  setCookie(clearedSessionCookie());
  return noContent();
});
