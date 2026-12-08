import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as audioGET } from "@/app/api/meetings/[id]/audio/route";
import { POST as uploadPOST } from "@/app/api/meetings/route";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { resetRateLimits } from "@/server/rate-limit";
import { matchesMagicBytes } from "@/server/uploads/magic";
import { getBoundary, parseMultipart } from "@/server/uploads/multipart";
import { chunkedStream, ctx, makeReq, multipart, registerTestUser, tinyWav, type TestUser } from "./helpers";

let u: TestUser;

beforeAll(async () => {
  await resetRateLimits();
  u = await registerTestUser("Uploader");
});
beforeEach(() => resetRateLimits());

function upload(fields: Record<string, string>, file?: { name: string; data: Buffer }, extraHeaders: Record<string, string> = {}) {
  const { body, contentType } = multipart(fields, file);
  return uploadPOST(
    makeReq("POST", "/api/meetings", {
      cookie: u.cookie,
      rawBody: new Uint8Array(body),
      headers: { "content-type": contentType, "content-length": String(body.length), ...extraHeaders },
    }),
  );
}

function tmpFiles(): string[] {
  const dir = path.join(env.audioStorageRoot, "tmp");
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

describe("multipart parser", () => {
  it("parses fields and file across tiny chunk boundaries", async () => {
    const file = Buffer.concat([tinyWav(100), Buffer.from("\r\n--not-the-boundary\r\n")]);
    const { body, contentType } = multipart({ title: "Çay söhbəti", description: "x" }, { name: "a b.wav", data: file });
    for (const size of [1, 3, 7, 64, 100000]) {
      const fields: Record<string, string> = {};
      const chunks: Buffer[] = [];
      let fname = "";
      await parseMultipart(chunkedStream(body, size), getBoundary(contentType)!, {
        onField: (n, v) => void (fields[n] = v),
        onFileStart: (p) => void (fname = p.filename),
        onFileData: (c) => void chunks.push(Buffer.from(c)),
        onFileEnd: () => {},
      });
      expect(fields).toEqual({ title: "Çay söhbəti", description: "x" });
      expect(fname).toBe("a b.wav");
      expect(Buffer.concat(chunks).equals(file)).toBe(true);
    }
  });

  it("rejects truncated bodies", async () => {
    const { body, contentType } = multipart({ title: "t" }, { name: "a.wav", data: tinyWav() });
    await expect(
      parseMultipart(chunkedStream(body.subarray(0, body.length - 10), 16), getBoundary(contentType)!, {
        onField: () => {},
        onFileStart: () => {},
        onFileData: () => {},
        onFileEnd: () => {},
      }),
    ).rejects.toThrow();
  });

  it("sniffs magic bytes", () => {
    expect(matchesMagicBytes("wav", tinyWav())).toBe(true);
    expect(matchesMagicBytes("mp3", Buffer.from("ID3\x04\0\0\0\0\0\0\0\0", "latin1"))).toBe(true);
    expect(matchesMagicBytes("mp3", Buffer.from([0xff, 0xfb, 0x90, 0x64]))).toBe(true);
    expect(matchesMagicBytes("m4a", Buffer.from("\0\0\0\x20ftypM4A \0\0", "latin1"))).toBe(true);
    expect(matchesMagicBytes("webm", Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))).toBe(true);
    expect(matchesMagicBytes("mp3", tinyWav())).toBe(false);
    expect(matchesMagicBytes("wav", Buffer.from("RIFF\0\0\0\0AVI ", "latin1"))).toBe(false);
  });
});

describe("POST /api/meetings", () => {
  it("accepts a valid tiny WAV: 201, QUEUED meeting, PENDING job, file on disk", async () => {
    const wav = tinyWav();
    const res = await upload(
      { title: "  Weekly sync  ", language: "az", summaryLanguage: "en", analyze: "false" },
      { name: "rec.wav", data: wav },
    );
    expect(res.status).toBe(201);
    const m = await res.json();
    expect(m.status).toBe("QUEUED");
    expect(m.processingStage).toBe("QUEUED");
    expect(m.title).toBe("Weekly sync");
    expect(m.audioMimeType).toBe("audio/wav");
    expect(m.fileSize).toBe(wav.length);
    expect(m.hasAudio).toBe(true);
    expect(m.workspaceId).toBe(u.workspaceId);
    expect(m.activeJob).toMatchObject({ jobType: "TRANSCRIPTION", status: "PENDING", cancelRequested: false });
    expect(m.canCancel).toBe(true);

    const job = await prisma.processingJob.findFirstOrThrow({ where: { meetingId: m.id } });
    expect(job.status).toBe("PENDING");
    expect(job.payload).toEqual({ language: "az", analyze: false, summaryLanguage: "en" });
    const row = await prisma.meeting.findUniqueOrThrow({ where: { id: m.id } });
    expect(row.audioFilePath).toBe(`${u.workspaceId}/${m.id}.wav`);
    const onDisk = path.join(env.audioStorageRoot, row.audioFilePath!);
    expect(fs.readFileSync(onDisk).equals(wav)).toBe(true);
    expect(tmpFiles()).toHaveLength(0);

    // Audio streaming with Range
    const p = ctx({ id: m.id });
    const full = await audioGET(makeReq("GET", "/x", { cookie: u.cookie }), p);
    expect(full.status).toBe(200);
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await full.arrayBuffer()).equals(wav)).toBe(true);
    const part = await audioGET(makeReq("GET", "/x", { cookie: u.cookie, headers: { range: "bytes=4-11" } }), p);
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 4-11/${wav.length}`);
    expect(Buffer.from(await part.arrayBuffer()).toString("latin1")).toBe(wav.subarray(4, 12).toString("latin1"));
    const bad = await audioGET(makeReq("GET", "/x", { cookie: u.cookie, headers: { range: "bytes=9999-" } }), p);
    expect(bad.status).toBe(416);
    expect(bad.headers.get("content-range")).toBe(`bytes */${wav.length}`);
  });

  it("defaults analyze/language from user preferences", async () => {
    await prisma.user.update({ where: { id: u.id }, data: { autoAnalyze: true, defaultTranscriptionLanguage: "ru", defaultSummaryLanguage: "az" } });
    const res = await upload({ title: "Defaults" }, { name: "x.WAV", data: tinyWav() });
    expect(res.status).toBe(201);
    const m = await res.json();
    const job = await prisma.processingJob.findFirstOrThrow({ where: { meetingId: m.id } });
    expect(job.payload).toEqual({ language: "ru", analyze: true, summaryLanguage: "az" });
  });

  it("rejects a wrong extension with 415", async () => {
    const res = await upload({ title: "t" }, { name: "notes.txt", data: Buffer.from("hello world, plain text") });
    expect(res.status).toBe(415);
    expect((await res.json()).error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    expect(tmpFiles()).toHaveLength(0);
  });

  it("rejects a spoofed extension (bad magic bytes) with 415 and cleans up", async () => {
    const before = await prisma.meeting.count({ where: { userId: u.id } });
    const res = await upload({ title: "t" }, { name: "fake.mp3", data: Buffer.from("this is definitely not audio data") });
    expect(res.status).toBe(415);
    expect(tmpFiles()).toHaveLength(0);
    expect(await prisma.meeting.count({ where: { userId: u.id } })).toBe(before);
    const wavAsWebm = await upload({ title: "t" }, { name: "fake.webm", data: tinyWav() });
    expect(wavAsWebm.status).toBe(415);
  });

  it("rejects oversize files with 413 (Content-Length and streamed)", async () => {
    const big = Buffer.concat([tinyWav(), Buffer.alloc(env.MAX_UPLOAD_SIZE + 10)]);
    const byLength = await upload({ title: "big" }, { name: "big.wav", data: big });
    expect(byLength.status).toBe(413);
    // Lie about Content-Length → caught while streaming
    const streamed = await upload({ title: "big" }, { name: "big.wav", data: big }, { "content-length": "1000" });
    expect(streamed.status).toBe(413);
    expect((await streamed.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(tmpFiles()).toHaveLength(0);
  });

  it("validates fields, missing/empty file and non-multipart", async () => {
    expect((await upload({ title: "" }, { name: "a.wav", data: tinyWav() })).status).toBe(400);
    expect((await upload({ title: "x", language: "de" }, { name: "a.wav", data: tinyWav() })).status).toBe(400);
    expect((await upload({ title: "no file" })).status).toBe(400);
    expect((await upload({ title: "empty" }, { name: "a.wav", data: Buffer.alloc(0) })).status).toBe(400);
    const json = await uploadPOST(makeReq("POST", "/api/meetings", { cookie: u.cookie, body: { title: "x" } }));
    expect(json.status).toBe(415);
    const foreignWs = await upload({ title: "x", workspaceId: "not-mine" }, { name: "a.wav", data: tinyWav() });
    expect(foreignWs.status).toBe(404);
    expect(tmpFiles()).toHaveLength(0);
  });

  it("requires auth", async () => {
    const { body, contentType } = multipart({ title: "x" }, { name: "a.wav", data: tinyWav() });
    const res = await uploadPOST(makeReq("POST", "/api/meetings", { rawBody: new Uint8Array(body), headers: { "content-type": contentType } }));
    expect(res.status).toBe(401);
  });
});
