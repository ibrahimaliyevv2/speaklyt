import { changePassword } from "@/server/services/account";
import { noContent, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { enforceRateLimit } from "@/server/rate-limit";
import { changePasswordSchema } from "@/server/validation/schemas";

export const POST = userRoute(async ({ req, userId, sessionId }) => {
  await enforceRateLimit("sensitive", `u:${userId}`);
  const body = await parseJson(req, changePasswordSchema);
  await changePassword(userId, sessionId, body);
  return noContent();
});
