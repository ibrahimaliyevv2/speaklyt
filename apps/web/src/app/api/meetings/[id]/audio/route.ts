import { getMeetingAudio } from "@/server/services/audio";
import { userRoute } from "@/server/http/handler";

export const runtime = "nodejs";

export const GET = userRoute<{ id: string }>(async ({ req, userId, params }) =>
  getMeetingAudio(userId, params.id, req.headers.get("range")),
);
