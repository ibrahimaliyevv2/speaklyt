import { retryMeeting } from "@/server/services/meetings";
import { json, userRoute } from "@/server/http/handler";

export const POST = userRoute<{ id: string }>(async ({ userId, params }) => json(await retryMeeting(userId, params.id)));
