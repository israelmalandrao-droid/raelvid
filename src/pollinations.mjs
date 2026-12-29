// Pollinations (https://gen.pollinations.ai) — segundo provedor, chave em enter.pollinations.ai.
// Vídeo síncrono: GET /video/{prompt}?model=&duration=&aspectRatio= retorna MP4.
// A chave só passa em memória; nunca é salva nem registrada.
import { ClodError, mapError } from "./clod.mjs";
import { normalizeKey } from "./keyutil.mjs";

export const POLLINATIONS_BASE = "https://gen.pollinations.ai";
export const DEFAULT_POLLINATIONS_MODEL = "alibaba/wan-2.2-fast";

export function buildPollinationsVideoUrl({ prompt, model, seconds, aspect }) {
  const params = new URLSearchParams({
    model: model || DEFAULT_POLLINATIONS_MODEL,
    duration: String(seconds || 5),
  });
  if (aspect) params.set("aspectRatio", aspect);
  return `${POLLINATIONS_BASE}/video/${encodeURIComponent(prompt)}?${params}`;
}

export function createPollinationsClient(fetchFn = fetch) {
  async function call(path, key) {
    let res;
    try {
      res = await fetchFn(path.startsWith("http") ? path : `${POLLINATIONS_BASE}${path}`, {
        headers: { Authorization: `Bearer ${normalizeKey(key)}` },
      });
    } catch { throw new ClodError(0, "network"); }
    return res;
  }
  return {
    // GET /account/balance valida a chave (401 se inválida; 403 se faltar permissão de conta).
    testKey: async (key) => {
      const res = await call("/account/balance", key);
      if (res.status === 401) throw new ClodError(401, "invalid_api_key");
      if (res.ok || res.status === 403) return { ok: true };
      throw new ClodError(res.status, "", mapError(res.status));
    },
    // Retorna a resposta MP4 (stream) ou lança ClodError com status/código para o rodízio.
    generateVideo: async (key, opts) => {
      const res = await call(buildPollinationsVideoUrl(opts), key);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const code = data?.error?.code || (typeof data?.error === "string" ? data.error : "") || (res.status === 402 ? "insufficient_quota" : "");
        const e = new ClodError(res.status, code, mapError(res.status, code));
        const ra = res.headers?.get?.("retry-after");
        if (ra) e.retryAfter = Number(ra) || null;
        throw e;
      }
      return res;
    },
  };
}
