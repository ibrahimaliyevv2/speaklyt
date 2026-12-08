import { getMeetingStatus } from "@/server/services/meetings";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute<{ id: string }>(async ({ userId, params }) =>
  json(await getMeetingStatus(userId, params.id), { headers: { "Cache-Control": "no-store" } }),
);
