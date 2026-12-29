// Magic Hour (https://api.magichour.ai) — texto→vídeo assíncrono por créditos.
// Doc oficial: https://docs.magichour.ai/tools/video/text-to-video e
// https://magichour.ai/api/text-to-video (verificado 2026-12-29):
// conta grátis sem cartão com créditos no cadastro; no Free, LTX 2.5 em 480p,
// clipe de 5s sem áudio = 120 créditos, duração até 10s no Free.
import { ClodError, mapError } from "./clod.mjs";
import { normalizeKey } from "./keyutil.mjs";

export const MAGICHOUR_BASE = "https://api.magichour.ai";
export const MAGICHOUR_MODEL = "ltx-2.5";

export function buildMagicHourPayload({ prompt, seconds, aspect }) {
  return {
    end_seconds: Math.max(1, Math.min(10, Math.round(Number(seconds) || 5))),
    style: { prompt },
    aspect_ratio: aspect || "9:16",
    model: MAGICHOUR_MODEL,
    resolution: "480p",
    audio: false,
    name: "RAELVID",
  };
}

export function normalizeMagicHourJob(data = {}) {
  const raw = String(data.status || "").toLowerCase();
  const status = ["complete", "completed", "succeeded"].includes(raw) ? "completed"
    : ["failed", "error", "cancelled", "canceled"].includes(raw) ? "failed"
    : ["queued", "pending"].includes(raw) ? "queued" : "in_progress";
  const dl = Array.isArray(data.downloads) ? data.downloads[0] : null;
  return {
    id: data.id, status,
    progress: data.progress ?? null,
    seconds: data.end_seconds ?? null,
    download_url: dl?.url || data.download_url || null,
    model: MAGICHOUR_MODEL, provider: "magichour",
    credits_charged: data.credits_charged ?? null,
    error: data.error || null,
  };
}

export function createMagicHourClient(fetchFn = fetch) {
  async function callJson(path, { key, method = "GET", body } = {}) {
    let res;
    try {
      res = await fetchFn(`${MAGICHOUR_BASE}${path}`, {
        method,
        headers: { Authorization: `Bearer ${normalizeKey(key)}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw new ClodError(0, "network"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code || (typeof data?.error === "string" ? data.error : "") || (res.status === 402 ? "insufficient_quota" : "");
      const e = new ClodError(res.status, code, mapError(res.status, code));
      const ra = res.headers?.get?.("retry-after");
      if (ra) e.retryAfter = Number(ra) || null;
      throw e;
    }
    return data;
  }
  return {
    // GET /v1/account confere a chave e o saldo sem gastar créditos (doc oficial).
    testKey: async (key) => {
      const data = await callJson("/v1/account", { key });
      return { ok: true, credits: data?.credits ?? data?.credit_balance ?? null };
    },
    listModels: async () => [{ id: MAGICHOUR_MODEL, name: "LTX 2.5 (480p no grátis)" }],
    createVideo: async (key, payload) => normalizeMagicHourJob(
      await callJson("/v1/text-to-video", { key, method: "POST", body: payload })),
    getVideo: async (key, id) => normalizeMagicHourJob(
      await callJson(`/v1/video-projects/${encodeURIComponent(id)}`, { key })),
  };
}
