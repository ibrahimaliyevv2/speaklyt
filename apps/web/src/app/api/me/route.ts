import { deleteAccount } from "@/server/services/account";
import { clearedSessionCookie } from "@/server/auth/session";
import { noContent, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { enforceRateLimit } from "@/server/rate-limit";
import { deleteAccountSchema } from "@/server/validation/schemas";

export const DELETE = userRoute(async ({ req, userId, setCookie }) => {
  await enforceRateLimit("sensitive", `u:${userId}`);
  const { password } = await parseJson(req, deleteAccountSchema);
  await deleteAccount(userId, password);
  setCookie(clearedSessionCookie());
  return noContent();
});
