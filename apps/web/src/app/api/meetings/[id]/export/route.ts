import { UI_LOCALES, type UiLocale } from "@speaklyt/shared";
import { exportMeeting } from "@/server/services/exports";
import { userRoute } from "@/server/http/handler";
import { LOCALE_COOKIE_NAME } from "@/server/http/locale";
import { parseQuery } from "@/server/http/parse";
import { exportQuerySchema } from "@/server/validation/schemas";

export const runtime = "nodejs";

export const GET = userRoute<{ id: string }>(async ({ req, user, userId, params }) => {
  const { format } = parseQuery(req, exportQuerySchema);
  const cookieLocale = req.cookies.get(LOCALE_COOKIE_NAME)?.value ?? "";
  const locale: UiLocale = (UI_LOCALES as readonly string[]).includes(cookieLocale) ? (cookieLocale as UiLocale) : user.locale;
  const result = await exportMeeting(userId, params.id, format, locale);
  return new Response(result.body as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Disposition": `attachment; filename="${result.fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
