import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as itemsGET, POST as itemsPOST } from "@/app/api/action-items/route";
import { DELETE as itemDELETE, PATCH as itemPATCH } from "@/app/api/action-items/[id]/route";
import { prisma } from "@/server/db";
import { resetRateLimits } from "@/server/rate-limit";
import { createMeeting, ctx, makeReq, registerTestUser, type TestUser } from "./helpers";

let u: TestUser;
let meetingId: string;
beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("Tasks");
  meetingId = (await createMeeting(u, { title: "Planning" })).id;
});
beforeEach(() => resetRateLimits());

describe("action items", () => {
  it("creates manual items with validation", async () => {
    const res = await itemsPOST(
      makeReq("POST", "/api/action-items", {
        cookie: u.cookie,
        body: { meetingId, title: "  Hesabatı göndər  ", assignee: "", dueDate: "2026-12-01", status: "DONE" },
      }),
    );
    expect(res.status).toBe(201);
    const item = await res.json();
    expect(item).toMatchObject({
      title: "Hesabatı göndər",
      assignee: null,
      dueDate: "2026-12-01",
      status: "DONE",
      source: "MANUAL",
      userModified: false,
      meeting: { id: meetingId, title: "Planning" },
      createdBy: { id: u.id },
    });
    expect(item.completedAt).not.toBeNull();

    const bad = await itemsPOST(makeReq("POST", "/api/action-items", { cookie: u.cookie, body: { meetingId, title: "", dueDate: "2026-02-30" } }));
    expect(bad.status).toBe(400);
    const fe = (await bad.json()).error.details.fieldErrors;
    expect(fe.title).toBeDefined();
    expect(fe.dueDate).toBeDefined();
    const missing = await itemsPOST(makeReq("POST", "/api/action-items", { cookie: u.cookie, body: { meetingId: "nope", title: "x" } }));
    expect(missing.status).toBe(404);
  });

  it("editing an AI item marks it userModified; DONE sets completedAt; dueDate clears dueDateText", async () => {
    const ai = await prisma.actionItem.create({
      data: { meetingId, workspaceId: u.workspaceId, title: "AI task", source: "AI", dueDateText: "next Friday", evidence: "quote" },
    });
    const p = ctx({ id: ai.id });
    const done = await itemPATCH(makeReq("PATCH", "/x", { cookie: u.cookie, body: { status: "DONE" } }), p);
    expect(done.status).toBe(200);
    const d = await done.json();
    expect(d.userModified).toBe(true);
    expect(d.completedAt).not.toBeNull();
    const reopened = await (await itemPATCH(makeReq("PATCH", "/x", { cookie: u.cookie, body: { status: "IN_PROGRESS" } }), p)).json();
    expect(reopened.completedAt).toBeNull();
    const dated = await (await itemPATCH(makeReq("PATCH", "/x", { cookie: u.cookie, body: { dueDate: "2027-01-15" } }), p)).json();
    expect(dated.dueDate).toBe("2027-01-15");
    expect(dated.dueDateText).toBeNull();
    expect((await itemPATCH(makeReq("PATCH", "/x", { cookie: u.cookie, body: {} }), p)).status).toBe(400);
  });

  it("lists with filters, search and cursor; deletes", async () => {
    const other = await createMeeting(u, { title: "Other" });
    for (let i = 0; i < 3; i++) {
      await prisma.actionItem.create({
        data: { meetingId: other.id, workspaceId: u.workspaceId, title: `Filter ${i}`, assignee: i === 1 ? "Leyla" : null, status: i === 2 ? "DONE" : "OPEN", source: "MANUAL" },
      });
    }
    const c = u.cookie;
    const byMeeting = await (await itemsGET(makeReq("GET", `/api/action-items?meetingId=${other.id}`, { cookie: c }))).json();
    expect(byMeeting.items).toHaveLength(3);
    const open = await (await itemsGET(makeReq("GET", `/api/action-items?meetingId=${other.id}&status=OPEN&status=IN_PROGRESS`, { cookie: c }))).json();
    expect(open.items).toHaveLength(2);
    const search = await (await itemsGET(makeReq("GET", "/api/action-items?q=leyla", { cookie: c }))).json();
    expect(search.items.map((i: { title: string }) => i.title)).toEqual(["Filter 1"]);
    const ai = await (await itemsGET(makeReq("GET", "/api/action-items?source=AI", { cookie: c }))).json();
    expect(ai.items.every((i: { source: string }) => i.source === "AI")).toBe(true);
    const p1 = await (await itemsGET(makeReq("GET", `/api/action-items?meetingId=${other.id}&limit=2`, { cookie: c }))).json();
    expect(p1.items).toHaveLength(2);
    const p2 = await (await itemsGET(makeReq("GET", `/api/action-items?meetingId=${other.id}&limit=2&cursor=${p1.nextCursor}`, { cookie: c }))).json();
    expect(p2.items).toHaveLength(1);
    expect(p2.nextCursor).toBeNull();
    expect((await itemsGET(makeReq("GET", "/api/action-items?status=NOPE", { cookie: c }))).status).toBe(400);

    const id = p2.items[0].id;
    expect((await itemDELETE(makeReq("DELETE", "/x", { cookie: c }), ctx({ id }))).status).toBe(204);
    expect((await itemDELETE(makeReq("DELETE", "/x", { cookie: c }), ctx({ id }))).status).toBe(404);
  });
});
