import { getTranscript } from "@/server/services/transcripts";
import { json, userRoute } from "@/server/http/handler";

export const GET = userRoute<{ id: string }>(async ({ userId, params }) => json(await getTranscript(userId, params.id)));
