import { createActionItem, listActionItems } from "@/server/services/action-items";
import { json, userRoute } from "@/server/http/handler";
import { parseJson, parseQuery } from "@/server/http/parse";
import { actionItemListQuerySchema, createActionItemSchema } from "@/server/validation/schemas";

export const GET = userRoute(async ({ req, userId }) => {
  const filters = parseQuery(req, actionItemListQuerySchema);
  return json(await listActionItems(userId, filters));
});

export const POST = userRoute(async ({ req, userId }) => {
  const body = await parseJson(req, createActionItemSchema);
  return json(await createActionItem(userId, body), { status: 201 });
});
