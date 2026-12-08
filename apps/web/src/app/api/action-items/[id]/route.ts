import { deleteActionItem, updateActionItem } from "@/server/services/action-items";
import { json, noContent, userRoute } from "@/server/http/handler";
import { parseJson } from "@/server/http/parse";
import { updateActionItemSchema } from "@/server/validation/schemas";

type P = { id: string };

export const PATCH = userRoute<P>(async ({ req, userId, params }) => {
  const body = await parseJson(req, updateActionItemSchema);
  return json(await updateActionItem(userId, params.id, body));
});

export const DELETE = userRoute<P>(async ({ userId, params }) => {
  await deleteActionItem(userId, params.id);
  return noContent();
});
