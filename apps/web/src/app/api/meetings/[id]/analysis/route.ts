import { getAnalysis } from "@/server/services/analysis";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute<{ id: string }>(async ({ userId, params }) => json(await getAnalysis(userId, params.id)));
