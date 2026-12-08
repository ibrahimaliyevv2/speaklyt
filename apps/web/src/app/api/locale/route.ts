import { setUserLocale } from "@/server/services/preferences";
import { noContent, publicRoute } from "@/server/http/handler";
import { localeCookie } from "@/server/http/locale";
import { parseJson } from "@/server/http/parse";
import { localeSchema } from "@/server/validation/schemas";

export const POST = publicRoute(
  async ({ req, user, setCookie }) => {
    const { locale } = await parseJson(req, localeSchema);
    if (user) await setUserLocale(user.id, locale);
    setCookie(localeCookie(locale));
    return noContent();
  },
  { resolveUser: true },
);
