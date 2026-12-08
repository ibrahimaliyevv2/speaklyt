import { getRequestConfig } from "next-intl/server";
import { resolveLocale } from "./locale";

// Messages are split per area so separate parts of the UI can be translated
// (and edited) independently. Add a namespace here and in both locales.
const NAMESPACES = ["common", "marketing", "auth", "app"] as const;

export default getRequestConfig(async () => {
  const locale = await resolveLocale();
  const parts = await Promise.all(
    NAMESPACES.map(async (ns) => (await import(`../../messages/${locale}/${ns}.json`)).default),
  );
  return {
    locale,
    messages: Object.assign({}, ...parts),
    timeZone: "UTC",
  };
});
