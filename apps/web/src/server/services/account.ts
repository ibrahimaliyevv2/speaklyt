import "server-only";
import type { UiLocale } from "@speaklyt/shared";
import type { MeDTO, UserDTO, WorkspaceDTO } from "@/lib/api/types";
import { hashPassword, verifyPassword } from "../auth/password";
import { destroyOtherSessions } from "../auth/session";
import { prisma } from "../db";
import { toPreferencesDTO, toUserDTO } from "../dto";
import { ApiError, conflict, fieldError } from "../http/errors";
import { deleteFilesBestEffort } from "../storage";
import { ACTIVE_JOB_STATUSES } from "./jobs";

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";
}

export async function getMe(userId: string): Promise<MeDTO> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      memberships: { include: { workspace: true }, orderBy: { createdAt: "asc" } },
    },
  });
  if (!user) throw new ApiError("UNAUTHORIZED");
  const owned = user.memberships
    .filter((m) => m.workspace.ownerId === userId && m.role === "OWNER")
    .sort((a, b) => a.workspace.createdAt.getTime() - b.workspace.createdAt.getTime());
  const personalId = owned[0]?.workspaceId ?? null;
  const workspaces: WorkspaceDTO[] = user.memberships.map((m) => ({
    id: m.workspace.id,
    name: m.workspace.name,
    role: m.role,
    isPersonal: m.workspaceId === personalId,
  }));
  return { user: toUserDTO(user), workspaces, preferences: toPreferencesDTO(user) };
}

export async function registerUser(input: { name: string; email: string; password: string; locale: UiLocale }): Promise<UserDTO> {
  const email = input.email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict("EMAIL_TAKEN", "Email is already registered");
  }
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({ data: { name: input.name, email, passwordHash, locale: input.locale } });
      const ws = await tx.workspace.create({ data: { name: `${input.name}'s workspace`, ownerId: u.id } });
      await tx.workspaceMember.create({ data: { workspaceId: ws.id, userId: u.id, role: "OWNER" } });
      return u;
    });
    return toUserDTO(user);
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("EMAIL_TAKEN", "Email is already registered");
    throw e;
  }
}

export async function updateProfile(
  userId: string,
  input: { name?: string; email?: string; avatarUrl?: string | null },
): Promise<UserDTO> {
  const data: { name?: string; email?: string; avatarUrl?: string | null } = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.avatarUrl !== undefined) data.avatarUrl = input.avatarUrl;
  if (input.email !== undefined) {
    const email = input.email.trim().toLowerCase();
    const other = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (other && other.id !== userId) throw conflict("EMAIL_TAKEN", "Email is already registered");
    data.email = email;
  }
  try {
    return toUserDTO(await prisma.user.update({ where: { id: userId }, data }));
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("EMAIL_TAKEN", "Email is already registered");
    throw e;
  }
}

export async function changePassword(
  userId: string,
  currentSessionId: string,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw fieldError("currentPassword", "INVALID_PASSWORD", "Current password is incorrect");
  }
  if (input.currentPassword === input.newPassword) {
    throw fieldError("newPassword", "SAME_AS_CURRENT", "New password must differ from the current one");
  }
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(input.newPassword) } });
  await destroyOtherSessions(userId, currentSessionId);
}

export async function deleteAccount(userId: string, password: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw fieldError("password", "INVALID_PASSWORD", "Password is incorrect");
  }
  // Meetings that disappear with the user: everything in owned workspaces + own meetings elsewhere.
  const affected = { OR: [{ workspace: { ownerId: userId } }, { userId }] };
  const meetings = await prisma.meeting.findMany({ where: affected, select: { id: true, audioFilePath: true } });
  await prisma.$transaction(async (tx) => {
    await tx.processingJob.updateMany({
      where: { meetingId: { in: meetings.map((m) => m.id) }, status: { in: [...ACTIVE_JOB_STATUSES] } },
      data: { cancelRequested: true },
    });
    await tx.session.deleteMany({ where: { userId } });
    await tx.user.delete({ where: { id: userId } }); // cascades workspaces, members, meetings, items, jobs
  });
  await deleteFilesBestEffort(meetings.map((m) => m.audioFilePath));
}
