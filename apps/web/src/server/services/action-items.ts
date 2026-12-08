import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type {
  ActionItemDTO,
  ActionItemListFilters,
  CreateActionItemBody,
  Paginated,
  UpdateActionItemBody,
} from "@/lib/api/types";
import { getAccessibleWorkspaceIds, requireActionItemAccess } from "../authz";
import { prisma } from "../db";
import { ApiError } from "../http/errors";
import { actionItemInclude, cursorWhere, decodeCursor, encodeCursor, toActionItemDTO } from "./mappers";

export type { ActionItemListFilters };

const dateFromIso = (d: string | null | undefined) =>
  d === undefined ? undefined : d === null ? null : new Date(`${d}T00:00:00.000Z`);

export async function listActionItems(userId: string, filters: ActionItemListFilters): Promise<Paginated<ActionItemDTO>> {
  const workspaceIds = await getAccessibleWorkspaceIds(userId);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
  const and: Prisma.ActionItemWhereInput[] = [{ workspaceId: { in: workspaceIds } }];
  if (filters.q) {
    const q = filters.q;
    and.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
        { assignee: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (filters.status?.length) and.push({ status: { in: filters.status } });
  if (filters.meetingId) and.push({ meetingId: filters.meetingId });
  if (filters.source) and.push({ source: filters.source });
  if (filters.cursor) {
    const c = decodeCursor(filters.cursor);
    if (!c) throw new ApiError("VALIDATION_ERROR", "Invalid cursor", { fieldErrors: { cursor: ["INVALID_CURSOR"] }, formErrors: [] });
    and.push(cursorWhere(c));
  }
  const rows = await prisma.actionItem.findMany({
    where: { AND: and },
    include: actionItemInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  return {
    items: page.map(toActionItemDTO),
    nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1]!) : null,
  };
}

export async function createActionItem(userId: string, input: CreateActionItemBody): Promise<ActionItemDTO> {
  const meeting = await prisma.meeting.findFirst({
    where: { id: input.meetingId, workspace: { members: { some: { userId } } } },
    select: { id: true, workspaceId: true },
  });
  if (!meeting) throw new ApiError("NOT_FOUND", "Meeting not found");
  const status = input.status ?? "OPEN";
  const item = await prisma.actionItem.create({
    data: {
      meetingId: meeting.id,
      workspaceId: meeting.workspaceId,
      title: input.title,
      description: input.description ?? null,
      assignee: input.assignee ?? null,
      dueDate: dateFromIso(input.dueDate) ?? null,
      status,
      source: "MANUAL",
      createdById: userId,
      completedAt: status === "DONE" ? new Date() : null,
    },
    include: actionItemInclude,
  });
  return toActionItemDTO(item);
}

export async function updateActionItem(userId: string, id: string, input: UpdateActionItemBody): Promise<ActionItemDTO> {
  const existing = await requireActionItemAccess(userId, id);
  const data: Prisma.ActionItemUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  if (input.assignee !== undefined) data.assignee = input.assignee;
  if (input.dueDate !== undefined) {
    data.dueDate = dateFromIso(input.dueDate);
    data.dueDateText = null;
  }
  if (input.status !== undefined) {
    data.status = input.status;
    if (input.status === "DONE") data.completedAt = existing.status === "DONE" && existing.completedAt ? existing.completedAt : new Date();
    else data.completedAt = null;
  }
  if (existing.source === "AI") data.userModified = true;
  const item = await prisma.actionItem.update({ where: { id }, data, include: actionItemInclude });
  return toActionItemDTO(item);
}

export async function deleteActionItem(userId: string, id: string): Promise<void> {
  await requireActionItemAccess(userId, id);
  await prisma.actionItem.deleteMany({ where: { id } });
}
