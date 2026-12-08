import { getMe } from "@/server/services/account";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute(async ({ userId }) => json(await getMe(userId)));
