import { verifyLogin } from "@/server/auth";
import { createSession, sessionCookie } from "@/server/auth/session";
import { ApiError } from "@/server/http/errors";
import { json, publicRoute } from "@/server/http/handler";
import { localeCookie } from "@/server/http/locale";
import { parseJson } from "@/server/http/parse";
import { enforceRateLimit } from "@/server/rate-limit";
import { loginSchema } from "@/server/validation/schemas";

export const POST = publicRoute(async ({ req, ip, setCookie }) => {
  const body = await parseJson(req, loginSchema);
  await enforceRateLimit("loginIp", `ip:${ip}`);
  await enforceRateLimit("loginIpEmail", `ip:${ip}|${body.email}`);
  const user = await verifyLogin(body.email, body.password);
  if (!user) throw new ApiError("UNAUTHORIZED", "Invalid email or password");
  const session = await createSession(user.id, { userAgent: req.headers.get("user-agent"), ipAddress: ip });
  setCookie(sessionCookie(session.token, session.expiresAt));
  setCookie(localeCookie(user.locale));
  return json({ user });
});
