import { registerUser } from "@/server/services/account";
import { createSession, sessionCookie } from "@/server/auth/session";
import { json, publicRoute } from "@/server/http/handler";
import { localeCookie, localeFromRequest } from "@/server/http/locale";
import { parseJson } from "@/server/http/parse";
import { enforceRateLimit } from "@/server/rate-limit";
import { registerSchema } from "@/server/validation/schemas";

export const POST = publicRoute(async ({ req, ip, setCookie }) => {
  await enforceRateLimit("register", `ip:${ip}`);
  const body = await parseJson(req, registerSchema);
  const locale = localeFromRequest(req);
  const user = await registerUser({ ...body, locale });
  const session = await createSession(user.id, { userAgent: req.headers.get("user-agent"), ipAddress: ip });
  setCookie(sessionCookie(session.token, session.expiresAt));
  setCookie(localeCookie(user.locale));
  return json({ user }, { status: 201 });
});
