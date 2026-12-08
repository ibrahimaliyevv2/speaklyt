import "server-only";
import type { SystemStatusDTO } from "@/lib/api/types";
import { prisma } from "../db";
import { env } from "../env";

interface WorkerHealth {
  status?: string;
  workerId?: string;
  version?: string;
  currentJobId?: string | null;
  stt?: { model?: string; azModel?: string | null; device?: string; computeType?: string; loaded?: boolean } | null;
  llm?: { model?: string | null; reachable?: boolean; modelAvailable?: boolean } | null;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

async function fetchWorkerHealth(): Promise<WorkerHealth | null> {
  try {
    const res = await fetch(new URL("/health", env.AI_WORKER_URL), {
      signal: AbortSignal.timeout(2000),
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    return body && typeof body === "object" ? (body as WorkerHealth) : null;
  } catch {
    return null;
  }
}

export async function getQueueDepth(): Promise<{ pending: number; running: number }> {
  const [row] = await prisma.$queryRaw<{ pending: bigint; running: bigint }[]>`
    SELECT count(*) FILTER (WHERE status = 'PENDING') AS pending,
           count(*) FILTER (WHERE status = 'RUNNING') AS running
    FROM processing_jobs WHERE status IN ('PENDING', 'RUNNING')`;
  return { pending: Number(row?.pending ?? 0), running: Number(row?.running ?? 0) };
}

export async function getSystemStatus(): Promise<SystemStatusDTO> {
  const [health, queue] = await Promise.all([fetchWorkerHealth(), getQueueDepth()]);
  const base = { queue, maxUploadBytes: env.MAX_UPLOAD_SIZE, checkedAt: new Date().toISOString() };
  if (!health) {
    return {
      worker: "offline",
      workerId: null,
      version: null,
      currentJobId: null,
      stt: null,
      llm: { model: null, status: "unknown" },
      ...base,
    };
  }
  const llm = health.llm ?? null;
  const llmStatus: SystemStatusDTO["llm"]["status"] = !llm
    ? "unknown"
    : llm.reachable === false
      ? "unreachable"
      : llm.modelAvailable === false
        ? "model_missing"
        : llm.reachable === true
          ? "available"
          : "unknown";
  const stt = health.stt;
  return {
    worker: "online",
    workerId: str(health.workerId),
    version: str(health.version),
    currentJobId: str(health.currentJobId),
    stt: stt
      ? {
          model: str(stt.model) ?? "unknown",
          azModel: str(stt.azModel),
          device: str(stt.device) ?? "unknown",
          computeType: str(stt.computeType) ?? "unknown",
          loaded: stt.loaded === true,
        }
      : null,
    llm: { model: str(llm?.model), status: llmStatus },
    ...base,
  };
}
