import { getPreferences, updatePreferences } from "@/server/services/preferences";
import { json, userRoute } from "@/server/http/handler";
import { localeCookie } from "@/server/http/locale";
import { parseJson } from "@/server/http/parse";
import { updatePreferencesSchema } from "@/server/validation/schemas";

export const GET = userRoute(async ({ userId }) => json(await getPreferences(userId)));

export const PATCH = userRoute(async ({ req, userId, setCookie }) => {
  const body = await parseJson(req, updatePreferencesSchema);
  const prefs = await updatePreferences(userId, body);
  if (body.locale !== undefined) setCookie(localeCookie(prefs.locale));
  return json(prefs);
});
