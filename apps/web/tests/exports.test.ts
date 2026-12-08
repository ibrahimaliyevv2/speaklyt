import { inflateSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as exportGET } from "@/app/api/meetings/[id]/export/route";
import { resetRateLimits } from "@/server/rate-limit";
import { slugify } from "@/server/services/exports";
import { createMeeting, ctx, makeReq, registerTestUser, SEGMENTS, type TestUser } from "./helpers";

let u: TestUser;
let meetingId: string;
let noTranscriptId: string;
const AZ = "Ə ə Ğ ğ İ ı Ş ş Ç ç Ö ö Ü ü Привет";

beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("Exporter");
  meetingId = (await createMeeting(u, { title: `Hesabat ${AZ}`, transcript: true, analysis: true })).id;
  noTranscriptId = (await createMeeting(u, { title: "Empty" })).id;
});

const get = (id: string, q: string, cookie = u.cookie) => exportGET(makeReq("GET", `/x?${q}`, { cookie }), ctx({ id }));

/** All Unicode code points declared in the PDF's ToUnicode CMaps (inflating Flate streams). */
function pdfUnicode(pdf: Buffer): string {
  const out: string[] = [];
  let pos = 0;
  for (;;) {
    const s = pdf.indexOf("stream\n", pos);
    if (s === -1) break;
    const e = pdf.indexOf("\nendstream", s);
    const raw = pdf.subarray(s + 7, e);
    pos = e + 10;
    let text: string;
    try {
      text = inflateSync(raw).toString("latin1");
    } catch {
      text = raw.toString("latin1");
    }
    if (!text.includes("beginbfrange") && !text.includes("beginbfchar")) continue;
    for (const m of text.matchAll(/<([0-9a-fA-F]{4,})>\s*(?:\]|\n|$)/g)) {
      const hex = m[1]!;
      for (let i = 0; i + 4 <= hex.length; i += 4) out.push(String.fromCharCode(parseInt(hex.slice(i, i + 4), 16)));
    }
    for (const m of text.matchAll(/\[([^\]]*)\]/g)) {
      for (const h of m[1]!.matchAll(/<([0-9a-fA-F]{4})>/g)) out.push(String.fromCharCode(parseInt(h[1]!, 16)));
    }
  }
  return out.join("");
}

describe("exports", () => {
  it("TXT contains header, analysis and transcript lines", async () => {
    const res = await get(meetingId, "format=txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const cd = res.headers.get("content-disposition")!;
    expect(cd).toMatch(/^attachment; filename="hesabat-e-e-g-g-i-i-s-s-c-c-o-o-u-u-\d{4}-\d{2}-\d{2}\.txt"$/);
    const text = await res.text();
    expect(text).toContain(`Hesabat ${AZ}`);
    expect(text).toContain("== Executive summary ==");
    expect(text).toContain("Beta cümə günü buraxılacaq");
    for (const s of SEGMENTS) expect(text).toContain(s.text);
    expect(text).toContain("[0:00] Salam");
    expect(text).toContain("[1:05] Привет");
  });

  it("TXT headings follow the requester's UI locale", async () => {
    const res = await exportGET(makeReq("GET", "/x?format=txt", { cookie: `${u.cookie}; NEXT_LOCALE=az` }), ctx({ id: meetingId }));
    expect(await res.text()).toContain("== Qısa xülasə ==");
  });

  it("JSON parses and includes meeting, transcript and analysis", async () => {
    const res = await get(meetingId, "format=json");
    expect(res.headers.get("content-type")).toContain("application/json");
    const j = JSON.parse(await res.text());
    expect(j.meeting.id).toBe(meetingId);
    expect(j.transcript.segments).toHaveLength(SEGMENTS.length);
    expect(j.analysis.decisions[0].evidence).toBe("We agreed to launch the beta on Friday.");
    expect(typeof j.exportedAt).toBe("string");
    const empty = JSON.parse(await (await get(noTranscriptId, "format=json")).text());
    expect(empty.transcript).toBeNull();
  });

  it("PDF starts with %PDF, embeds NotoSans and maps Azerbaijani/Cyrillic glyphs", async () => {
    const res = await get(meetingId, "format=pdf");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    const pdf = Buffer.from(await res.arrayBuffer());
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.toString("latin1")).toContain("NotoSans");
    const mapped = pdfUnicode(pdf);
    for (const ch of "ƏəĞğİıŞşÇçÖöÜüПривет") expect(mapped).toContain(ch);
  });

  it("errors: bad format 400, no transcript 409 for txt/pdf", async () => {
    expect((await get(meetingId, "format=docx")).status).toBe(400);
    const r = await get(noTranscriptId, "format=pdf");
    expect(r.status).toBe(409);
    expect((await r.json()).error.details.reason).toBe("NO_TRANSCRIPT");
  });

  it("slugifies titles", () => {
    expect(slugify("Weekly Sync: Q4 / Plan!")).toBe("weekly-sync-q4-plan");
    expect(slugify("Şəhər görüşü")).toBe("seher-gorusu");
    expect(slugify("Привет")).toBe("meeting");
  });
});
