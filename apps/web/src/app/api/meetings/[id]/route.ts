import { deleteMeeting, getMeetingDetail, updateMeeting } from "@/server/services/meetings";
import { json, noContent, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { updateMeetingSchema } from "@/server/validation/schemas";

type P = { id: string };

export const GET = userRoute<P>(async ({ userId, params }) => json(await getMeetingDetail(userId, params.id)));

export const PATCH = userRoute<P>(async ({ req, userId, params }) => {
  const body = await parseJson(req, updateMeetingSchema);
  return json(await updateMeeting(userId, params.id, body));
});

export const DELETE = userRoute<P>(async ({ userId, params }) => {
  await deleteMeeting(userId, params.id);
  return noContent();
});
