import "server-only";
import type { ActionItem, Meeting, WorkspaceRole } from "@/generated/prisma/client";
import { prisma } from "./db";
import { ApiError } from "./http/errors";

/** Workspace ids the user is a member of. */
export async function getAccessibleWorkspaceIds(userId: string): Promise<string[]> {
  const rows = await prisma.workspaceMember.findMany({ where: { userId }, select: { workspaceId: true } });
  return rows.map((r) => r.workspaceId);
}

/** Membership role or null. */
export async function getWorkspaceRole(userId: string, workspaceId: string): Promise<WorkspaceRole | null> {
  const m = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true },
  });
  return m?.role ?? null;
}

/** Throws 404 unless the user is a member. */
export async function requireWorkspaceAccess(userId: string, workspaceId: string): Promise<WorkspaceRole> {
  const role = await getWorkspaceRole(userId, workspaceId);
  if (!role) throw new ApiError("NOT_FOUND", "Workspace not found");
  return role;
}

/** The user's personal workspace: the oldest workspace they own. */
export async function getPersonalWorkspaceId(userId: string): Promise<string> {
  const ws = await prisma.workspace.findFirst({
    where: { ownerId: userId, members: { some: { userId, role: "OWNER" } } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (ws) return ws.id;
  const any = await prisma.workspaceMember.findFirst({ where: { userId }, orderBy: { createdAt: "asc" } });
  if (!any) throw new ApiError("NOT_FOUND", "Workspace not found");
  return any.workspaceId;
}

/** Meeting row if the user is a member of its workspace; else 404 (identical to non-existent). */
export async function requireMeetingAccess(userId: string, meetingId: string): Promise<Meeting> {
  if (!meetingId || meetingId.length > 64) throw new ApiError("NOT_FOUND", "Meeting not found");
  const meeting = await prisma.meeting.findFirst({
    where: { id: meetingId, workspace: { members: { some: { userId } } } },
  });
  if (!meeting) throw new ApiError("NOT_FOUND", "Meeting not found");
  return meeting;
}

export async function requireActionItemAccess(userId: string, id: string): Promise<ActionItem> {
  if (!id || id.length > 64) throw new ApiError("NOT_FOUND", "Action item not found");
  const item = await prisma.actionItem.findFirst({
    where: { id, workspace: { members: { some: { userId } } } },
  });
  if (!item) throw new ApiError("NOT_FOUND", "Action item not found");
  return item;
}
