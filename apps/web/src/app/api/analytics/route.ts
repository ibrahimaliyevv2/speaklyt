import { getAnalytics } from "@/server/services/analytics";
import { json, userRoute } from "@/server/http/handler";
import { parseQuery } from "@/server/http/parse";
import { analyticsQuerySchema } from "@/server/validation/schemas";

export const GET = userRoute(async ({ req, userId }) => {
  const { range } = parseQuery(req, analyticsQuerySchema);
  return json(await getAnalytics(userId, range));
});
