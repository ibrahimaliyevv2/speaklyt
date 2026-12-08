import { getSystemStatus } from "@/server/services/system";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute(async () => json(await getSystemStatus()));
