import { listMeetings } from "@/server/services/meetings";
import { createMeetingFromUpload } from "@/server/services/uploads";
import { json, userRoute } from "@/server/http/handler";
import { parseQuery } from "@/server/http/parse";
import { enforceRateLimit } from "@/server/rate-limit";
import { meetingListQuerySchema } from "@/server/validation/schemas";

export const runtime = "nodejs";
export const maxDuration = 3600;

export const GET = userRoute(async ({ req, userId }) => {
  const filters = parseQuery(req, meetingListQuerySchema);
  return json(await listMeetings(userId, filters));
});

export const POST = userRoute(async ({ req, userId }) => {
  await enforceRateLimit("upload", `u:${userId}`);
  return json(await createMeetingFromUpload(userId, req), { status: 201 });
});
