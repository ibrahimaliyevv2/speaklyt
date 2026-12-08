import { reanalyzeMeeting } from "@/server/services/meetings";
import { json, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { reanalyzeSchema } from "@/server/validation/schemas";

export const POST = userRoute<{ id: string }>(async ({ req, userId, params }) => {
  const { summaryLanguage } = await parseJson(req, reanalyzeSchema);
  return json(await reanalyzeMeeting(userId, params.id, summaryLanguage));
});
