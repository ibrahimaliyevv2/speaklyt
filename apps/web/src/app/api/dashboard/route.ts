import { getDashboardData } from "@/server/services/dashboard";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute(async ({ userId }) => json(await getDashboardData(userId)));
