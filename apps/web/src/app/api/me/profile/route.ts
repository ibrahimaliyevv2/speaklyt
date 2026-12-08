import { updateProfile } from "@/server/services/account";
import { json, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { updateProfileSchema } from "@/server/validation/schemas";

export const PATCH = userRoute(async ({ req, userId }) => {
  const body = await parseJson(req, updateProfileSchema);
  return json(await updateProfile(userId, body));
});
