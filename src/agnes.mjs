// Agnes AI (https://apihub.agnes-ai.com/v1) — vídeo assíncrono OpenAI-compatível.
// Doc oficial: https://www.agnes-ai.com/en/docs/agnes-video-25-flash (verificado 2026-12-29)
// agnes-video-2.5-flash: 720P, 4–12s, preço de tabela US$0,025/s, promoção US$0/s por tempo limitado.
// Foto→vídeo exige URL pública da imagem (não aceita upload/data URI aqui), por isso só texto→vídeo.
import { ClodError, mapError } from "./clod.mjs";
import { normalizeKey } from "./keyutil.mjs";

export const AGNES_BASE = "https://apihub.agnes-ai.com";
export const AGNES_MODEL = "agnes-video-2.5-flash";

export function buildAgnesPayload({ prompt, seconds, aspect }) {
  const secs = Math.max(4, Math.min(12, Math.round(Number(seconds) || 5)));
  return {
    model: AGNES_MODEL, prompt, mode: "text",
    seconds: String(secs), size: "720P",
    aspect_ratio: aspect || "9:16", n: 1,
  };
}

export function normalizeAgnesJob(data = {}) {
  const status = data.status === "completed" ? "completed"
    : data.status === "failed" ? "failed"
    : data.status === "queued" || data.status === "pending" ? "queued" : "in_progress";
  return {
    id: data.video_id || data.id || data.task_id,
    task_id: data.task_id || data.id || null,
    status, progress: data.progress ?? null,
    seconds: Number(data.seconds) || null,
    download_url: data.url || null,
    model: AGNES_MODEL, provider: "agnes",
    error: data.error || null,
  };
}

export function createAgnesClient(fetchFn = fetch) {
  async function callJson(path, { key, method = "GET", body } = {}) {
    let res;
    try {
      res = await fetchFn(`${AGNES_BASE}${path}`, {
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
    // GET /v1/models valida a chave sem gerar nada (401 sem chave válida).
    testKey: async (key) => {
      const data = await callJson("/v1/models", { key });
      const list = Array.isArray(data?.data) ? data.data : [];
      return { ok: true, models: list.length };
    },
    listModels: async (key) => {
      const data = await callJson("/v1/models", { key });
      const list = Array.isArray(data?.data) ? data.data : [];
      return list.map((m) => ({ id: m.id, name: m.id })).filter((m) => /video/i.test(m.id));
    },
    createVideo: async (key, payload) => normalizeAgnesJob(await callJson("/v1/videos", { key, method: "POST", body: payload })),
    getVideo: async (key, videoId) => normalizeAgnesJob(await callJson(
      `/agnesapi?video_id=${encodeURIComponent(videoId)}&model_name=${AGNES_MODEL}`, { key })),
  };
}
