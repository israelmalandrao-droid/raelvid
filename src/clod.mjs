// Cliente da CLōD (https://api.clod.io/v1) — lógica pura + fetch injetável para testes.
// A chave do usuário só passa por aqui em memória: nunca é salva nem registrada em log.
import { normalizeKey } from "./keyutil.mjs";

export const CLOD_BASE = "https://api.clod.io/v1";

// Modelos de texto marcados como gratuitos no catálogo público (2026-12-29).
export const FREE_CHAT_MODELS = ["clod/gemma-4-31b-it"];

// Modelo de vídeo padrão: texto→vídeo e foto→vídeo (exemplo da documentação
// oficial). Decisão v0.2.3: mantido como padrão porque o catálogo ao vivo
// (2026-12-29) não marca NENHUM modelo de vídeo como free nem confirma outro
// modelo elegível ao free diário — trocar o padrão por um modelo 9:16
// (ex.: LTX 2.5) poderia queimar saldo/cota sem garantia de gratuidade.
// Em vez disso, a tela e o payload respeitam os limits dele (só 16:9).
export const DEFAULT_VIDEO_MODEL = "clod/wan2p2-ti2v-5b";

// Limits conhecidos do modelo padrão (catálogo ao vivo CLōD, 2026-12-29),
// usados se o catálogo não carregar: só 16:9, tamanho único, clipes de 1–5s.
export const DEFAULT_MODEL_LIMITS = {
  durations: [1, 2, 3, 4, 5], sizes: ["1280x704"], aspects: ["16:9"], startFrame: true,
};

export const DURATIONS = [5, 10, 15, 20];
export const ASPECTS = ["9:16", "16:9", "1:1"];
export const MAX_PROMPT = 4000; // limite documentado para vídeo
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 8 * 1024 * 1024;

export function planChunks(seconds, maxPerClip = 5) {
  const total = Math.max(1, Math.min(20, Math.round(Number(seconds) || 5)));
  const chunks = [];
  let rest = total;
  while (rest > 0) {
    const part = Math.min(maxPerClip, rest);
    chunks.push(part);
    rest -= part;
  }
  return chunks;
}

// ---- Limits do catálogo (v0.2.3) -------------------------------------------
// Cada modelo aceita só certos formatos/tamanhos/durações. Enviar
// aspect_ratio/resolution genéricos fora disso = invalid_aspect_ratio /
// invalid_resolution (foi o erro do Israel em todos os formatos: o Wan
// padrão só faz 16:9 em 1280x704, clipes de até 5s). A regra agora:
// montar o pedido a partir dos limits — size válido do modelo, sem
// aspect_ratio/resolution redundantes, segundos dentro do aceito.

export function normalizeLimits(m) {
  const lim = m?.limits || m || {};
  const durations = (lim.video_durations || lim.durations || []).filter((d) => d > 0);
  const sizes = (lim.video_sizes || lim.sizes || []).filter((x) => /^\d+x\d+$/.test(x));
  let aspects = lim.video_aspect_ratios || lim.aspects || [];
  if (!aspects.length && sizes.length) aspects = [...new Set(sizes.map(aspectOfSize).filter(Boolean))];
  return {
    durations, sizes, aspects,
    startFrame: !!(lim.supports_start_frame ?? lim.video_first_frame ?? lim.startFrame),
  };
}

export function aspectOfSize(size) {
  const m = String(size).match(/^(\d+)x(\d+)$/);
  if (!m) return null;
  const ratio = Number(m[1]) / Number(m[2]);
  const known = [["16:9", 16 / 9], ["9:16", 9 / 16], ["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["21:9", 21 / 9]];
  const hit = known.find(([, r]) => Math.abs(ratio - r) < 0.06);
  return hit ? hit[0] : null;
}

const resolutionTarget = (resolution) =>
  ({ "480p": 480, "540p": 540, "720p": 720, "1080p": 1080, "2k": 1440, "4k": 2160 })[String(resolution || "").toLowerCase()] || 720;

// Escolhe um size válido do modelo para o formato/qualidade pedidos.
export function sizeForChoice(sizes, aspect, resolution) {
  if (!sizes?.length) return null;
  const target = resolutionTarget(resolution);
  const height = (s) => Number(s.split("x")[1]);
  const matching = sizes.filter((s) => aspectOfSize(s) === aspect);
  const pool = matching.length ? matching : sizes;
  return [...pool].sort((a, b) => Math.abs(height(a) - target) - Math.abs(height(b) - target))[0];
}

// Ajusta formato/qualidade/duração aos limits do modelo. Função pura
// (espelhada em public/modelos.js para a tela). Retorna a escolha segura
// + avisos em pt-BR do que foi ajustado automaticamente.
export function resolveVideoChoice(modelInfo, { aspect = "9:16", resolution = "", seconds = 5 } = {}) {
  const limits = normalizeLimits(modelInfo || {});
  const adjustments = [];
  let chosenAspect = aspect;
  if (limits.aspects.length && !limits.aspects.includes(aspect)) {
    chosenAspect = limits.aspects.includes("16:9") ? "16:9" : limits.aspects[0];
    adjustments.push(`Esse modelo só faz ${limits.aspects.join(", ")}; ajustei o formato para ${chosenAspect} pra você.`);
  }
  const size = sizeForChoice(limits.sizes, chosenAspect, resolution);
  if (size && resolution) {
    const h = Number(size.split("x")[1]);
    if (Math.abs(h - resolutionTarget(resolution)) > 80)
      adjustments.push(`Esse modelo gera em ${size}; ajustei a qualidade pra você.`);
  }
  const maxSecondsPerClip = limits.durations.length ? Math.max(...limits.durations) : 20;
  if (seconds > maxSecondsPerClip)
    adjustments.push(`Esse modelo faz clipes de até ${maxSecondsPerClip}s; vou gerar em partes e juntar num vídeo de ${seconds}s.`);
  return { aspect: chosenAspect, size, resolution: size ? null : (resolution || null),
    maxSecondsPerClip, durations: limits.durations, sizes: limits.sizes,
    aspects: limits.aspects, adjustments };
}

// Parte a duração total em clipes que o modelo aceita (ex.: 10s no Wan = 5+5).
export function planChunksForLimits(total, durations) {
  const secs = Math.max(1, Math.min(20, Math.round(Number(total) || 5)));
  const allowed = [...new Set((durations || []).filter((d) => d > 0))].sort((a, b) => b - a);
  if (!allowed.length) return planChunks(secs, 5);
  if (allowed.includes(secs)) return [secs];
  const chunks = [];
  let rest = secs;
  while (rest > 0) {
    const part = allowed.find((d) => d <= rest) || Math.min(...allowed);
    chunks.push(part);
    rest -= part;
    if (chunks.length > 10) break;
  }
  return chunks;
}

export function validateVideoRequest(body = {}) {
  const errors = [];
  const prompt = String(body.prompt || "").trim();
  if (!prompt) errors.push("Escreva o comando do vídeo.");
  if (prompt.length > MAX_PROMPT) errors.push("O comando ficou longo demais (máximo 4.000 letras).");
  const seconds = Number(body.seconds || 5);
  if (!DURATIONS.includes(seconds)) errors.push("A duração precisa ser 5, 10, 15 ou 20 segundos.");
  const aspect = body.aspect_ratio || "9:16";
  if (!ASPECTS.includes(aspect)) errors.push("Formato inválido. Use 9:16, 16:9 ou 1:1.");
  if (body.image) {
    if (!/^data:image\/(png|jpe?g|webp);base64,/.test(body.image)) {
      errors.push("A foto precisa ser PNG, JPG ou WebP.");
    } else if (approxBase64Bytes(body.image) > MAX_IMAGE_BYTES) {
      errors.push("A foto é grande demais (máximo 6 MB).");
    }
  }
  return { ok: errors.length === 0, errors, prompt, seconds, aspect };
}

export function approxBase64Bytes(dataUri) {
  const b64 = String(dataUri).split(",")[1] || "";
  return Math.floor((b64.length * 3) / 4);
}

export function buildVideoPayload({ model, prompt, seconds, aspect, resolution, image, limits, modelInfo, size }) {
  const info = modelInfo || (limits ? { limits } : null) ||
    (!model || model === DEFAULT_VIDEO_MODEL ? { limits: DEFAULT_MODEL_LIMITS } : null);
  const choice = resolveVideoChoice(info, { aspect: aspect || "9:16", resolution, seconds });
  // Segundos dentro do que o modelo aceita num clipe (a tela já parte em
  // pedaços; aqui é a última trava para nunca mandar duração recusada).
  const clipSeconds = choice.durations.length
    ? (choice.durations.includes(seconds) ? seconds
      : [...choice.durations].filter((d) => d <= seconds).sort((a, b) => b - a)[0] || Math.min(...choice.durations))
    : seconds;
  const payload = { model: model || DEFAULT_VIDEO_MODEL, prompt, seconds: clipSeconds };
  const chosenSize = size && choice.sizes.includes(size) ? size : choice.size;
  if (chosenSize) {
    // size válido do modelo manda no formato: aspect_ratio/resolution
    // genéricos fora dos limits são o que gerava invalid_aspect_ratio.
    payload.size = chosenSize;
  } else {
    if (choice.aspect) payload.aspect_ratio = choice.aspect;
    if (resolution) payload.resolution = resolution;
  }
  if (image) payload.image = image; // foto→vídeo: campo oficial "image" (URL ou data URI)
  return payload;
}

// Combinação segura: primeiro size/aspect válido do modelo, sem
// aspect_ratio/resolution, segundos dentro dos limits.
export function safeVideoPayload(req) {
  const info = req.modelInfo || (req.limits ? { limits: req.limits } : null) ||
    (!req.model || req.model === DEFAULT_VIDEO_MODEL ? { limits: DEFAULT_MODEL_LIMITS } : null);
  const limits = normalizeLimits(info || {});
  const payload = buildVideoPayload({ ...req, aspect: limits.aspects[0] || req.aspect, resolution: "" });
  if (limits.sizes.length) payload.size = limits.sizes[0];
  delete payload.aspect_ratio;
  delete payload.resolution;
  return payload;
}

export function mapError(status, code) {
  if (code === "insufficient_scope")
    return "Essa chave foi criada sem permissão para gerar (preset Read-only ou Billing). Crie outra em app.clod.io/user/api-keys escolhendo o preset API ou Full e cole a nova aqui.";
  if (code === "budget_exceeded" || code === "apikey_budget_exceeded" || code === "project_budget_exceeded")
    return "Essa chave está com orçamento (budget) zero ou esgotado no painel da CLōD. Abra app.clod.io/user/api-keys, aumente ou remova o budget da chave (não deixe zero) e tente de novo.";
  if (code === "human_check_required")
    return "A CLōD pede uma confirmação rápida na sua conta antes do primeiro uso grátis. Abra app.clod.io, faça a confirmação que aparecer e tente de novo.";
  if (code === "free_allowance_unavailable")
    return "A CLōD não liberou o uso gratuito para a sua conta agora (ela pede uma primeira compra de créditos para liberar). Nada foi cobrado. Tente outra chave/provedor no Gerenciador de APIs ou tente mais tarde.";
  if (code === "ip_not_allowed")
    return "Essa chave tem trava de IP (IP allow-list) e este endereço não está liberado. Remova a trava de IP da chave em app.clod.io/user/api-keys ou crie outra chave sem trava.";
  if (code === "model_not_allowed")
    return "Essa chave não tem permissão para esse modelo. Escolha outro modelo na lista ou crie a chave sem trava de modelos (preset API ou Full).";
  if (status === 401 || code === "invalid_api_key")
    return "Sua chave não foi aceita. Confira se copiou a chave inteira, na hora em que ela apareceu — depois ela fica escondida (•••) e copiar de novo não funciona. Se precisar, gere outra em app.clod.io/user/api-keys (preset API ou Full) e cole aqui.";
  if (code === "free_requests_exhausted" || status === 429)
    return "Você usou os vídeos grátis de hoje. O limite renova à meia-noite (UTC) — tente amanhã ou use outra chave no Gerenciador de APIs.";
  if (code === "insufficient_quota" || status === 402)
    return "Essa conta está sem saldo/cota para gerar agora. Nada foi cobrado. Tente outra chave ou aguarde a cota renovar.";
  if (code === "model_at_capacity" || status === 503)
    return "Esse modelo está ocupado agora. Nada foi cobrado do seu limite — tente de novo em alguns minutos ou troque o modelo.";
  if (code === "model_not_found" || code === "model_not_supported")
    return "Esse modelo não está disponível para a sua chave. Escolha outro modelo na lista.";
  if (code === "prompt_too_long") return "O comando ficou longo demais. Encurte um pouco e tente de novo.";
  if (code === "invalid_aspect_ratio") return "Esse modelo não aceita esse formato. Troque o formato (9:16, 16:9 ou 1:1).";
  if (code === "invalid_resolution") return "Esse modelo não aceita essa qualidade. Troque a qualidade e tente de novo.";
  if (status === 413 || code === "request_too_large") return "O arquivo é grande demais para enviar.";
  if (status === 0) return "Sem internet ou o serviço não respondeu. Seu comando continua aqui — tente de novo.";
  return "Algo deu errado na geração. Seu comando continua aqui — tente de novo.";
}

export class ClodError extends Error {
  constructor(status, code, message) {
    super(message || mapError(status, code));
    this.status = status;
    this.code = code || "";
  }
}

async function call(fetchFn, path, { key, method = "GET", body, headers = {} } = {}) {
  let res;
  try {
    res = await fetchFn(`${CLOD_BASE}${path}`, {
      method,
      headers: {
        ...(key ? { Authorization: `Bearer ${normalizeKey(key)}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ClodError(0, "network");
  }
  return res;
}

async function callJson(fetchFn, path, opts) {
  const res = await call(fetchFn, path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new ClodError(res.status, data?.error?.code, mapError(res.status, data?.error?.code));
    const ra = res.headers?.get?.("retry-after");
    if (ra) e.retryAfter = Number(ra) || null;
    throw e;
  }
  return data;
}

export function createClodClient(fetchFn = fetch) {
  return {
    listModels: (key) => callJson(fetchFn, "/models", { key }),
    // Teste autenticado sem gerar vídeo nem gastar cota (doc oficial
    // api.clod.io/llms.txt): /models é catálogo público sem chave, mas COM
    // chave lista o que ela pode usar e chave inválida responde 401
    // invalid_api_key (igual em toda rota /v1; headers x-ratelimit-*-requests
    // só aparecem quando a chave é aceita). Em seguida, GET
    // /videos/estimate (rota de geração, só preço — não cria job nem cobra)
    // valida escopo/modelo: insufficient_scope, ip_not_allowed e
    // model_not_allowed aparecem aqui. Budget zero/human check só surgem na
    // geração de verdade e têm mensagem própria em mapError.
    testKey: async (key) => {
      const res = await call(fetchFn, "/models", { key });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const e = new ClodError(res.status, data?.error?.code, mapError(res.status, data?.error?.code));
        const ra = res.headers?.get?.("retry-after");
        if (ra) e.retryAfter = Number(ra) || null;
        throw e;
      }
      const accepted = !!(res.headers?.get?.("x-ratelimit-limit-requests") ||
        res.headers?.get?.("x-ratelimit-remaining-requests"));
      const estimate = await callJson(fetchFn,
        `/videos/estimate?model=${encodeURIComponent(DEFAULT_VIDEO_MODEL)}&seconds=5`, { key });
      return { ok: true, authenticated: true, acceptedHeaders: accepted,
        models: Array.isArray(data?.data) ? data.data.length : 0,
        estimate: estimate?.estimated_cost ?? estimate?.cost ?? null };
    },
    chat: async (key, messages, models = FREE_CHAT_MODELS) => {
      let lastErr;
      for (const model of models) {
        try {
          const data = await callJson(fetchFn, "/chat/completions", {
            key, method: "POST",
            body: { model, messages, max_tokens: 700 },
          });
          const text = data?.choices?.[0]?.message?.content || "";
          if (text) return { text, model };
        } catch (e) { lastErr = e; if (e.status === 401) throw e; }
      }
      throw lastErr || new ClodError(503, "model_at_capacity");
    },
    createVideo: (key, payload, idempotencyKey) =>
      callJson(fetchFn, "/videos", {
        key, method: "POST", body: payload,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
      }),
    // Gera já montando o payload pelos limits; se mesmo assim o provedor
    // recusar formato/qualidade, tenta UMA vez com a combinação segura do
    // modelo antes de mostrar erro. A 1ª tentativa recusada não cria job
    // nem cobra; a 2ª usa idempotência derivada ("-seguro") porque a CLōD
    // responde 409 se a mesma Idempotency-Key vier com corpo diferente —
    // assim continua sendo um job só, sem duplicar cobrança.
    createVideoSafe: async (key, req, idempotencyKey) => {
      const payload = buildVideoPayload(req);
      try {
        return await callJson(fetchFn, "/videos", {
          key, method: "POST", body: payload,
          headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
        });
      } catch (e) {
        if (e.code !== "invalid_aspect_ratio" && e.code !== "invalid_resolution") throw e;
        const safe = safeVideoPayload(req);
        if (JSON.stringify(safe) === JSON.stringify(payload)) throw e;
        const job = await callJson(fetchFn, "/videos", {
          key, method: "POST", body: safe,
          headers: idempotencyKey ? { "Idempotency-Key": `${idempotencyKey}-seguro` } : {},
        });
        return { ...job, avisoAjuste: `Esse modelo não aceitou aquele formato/qualidade, então ajustei automaticamente para ${safe.size || "o formato dele"} e gerei assim.` };
      }
    },
    getVideo: (key, id) => callJson(fetchFn, `/videos/${encodeURIComponent(id)}`, { key }),
    cancelVideo: (key, id) => callJson(fetchFn, `/videos/${encodeURIComponent(id)}/cancel`, { key, method: "POST", body: {} }),
    createVideoEdit: (key, payload, idempotencyKey) =>
      callJson(fetchFn, "/video-edits", {
        key, method: "POST", body: payload,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {},
      }),
    videoContent: (key, id) => call(fetchFn, `/videos/${encodeURIComponent(id)}/content`, { key }),
    estimate: (key, model, seconds) =>
      callJson(fetchFn, `/videos/estimate?model=${encodeURIComponent(model)}&seconds=${seconds}`, { key }),
  };
}

// Filtra o catálogo para modelos de vídeo (texto→vídeo / foto→vídeo) e de edição.
// O catálogo ao vivo usa o campo "modality" (video | video_edit | chat | ...).
export function pickVideoModels(catalog) {
  const list = Array.isArray(catalog?.data) ? catalog.data : Array.isArray(catalog?.models) ? catalog.models : [];
  const kindOf = (m) => String(m.modality || m.kind || m.type || (m.types || []).map((t) => t.key).join(" ") || "");
  const video = list.filter((m) => kindOf(m) === "video" || (/video/.test(kindOf(m)) && !/edit/.test(kindOf(m))));
  const edit = list.filter((m) => kindOf(m) === "video_edit" || /video_edit|video-edit/.test(kindOf(m)));
  const slim = (m) => {
    const limits = normalizeLimits(m);
    const resolutions = [...new Set(limits.sizes.map((s) => {
      const h = Number(s.split("x")[1]);
      return h <= 540 ? "480p" : h <= 800 ? "720p" : h <= 1200 ? "1080p" : h <= 1600 ? "2k" : "4k";
    }))];
    return {
      id: m.id, name: m.display_name || m.name || m.id, free: !!m.free,
      durations: limits.durations, aspects: limits.aspects, sizes: limits.sizes,
      resolutions, startFrame: limits.startFrame, limits,
    };
  };
  return { video: video.map(slim), edit: edit.map(slim) };
}

// Classifica o erro para o rodízio de chaves: "quota" (troca de chave), "invalid" (pula e avisa) ou "other".
export function classifyKeyError(status, code = "") {
  const quotaCodes = ["free_requests_exhausted", "insufficient_quota", "budget_exceeded",
    "apikey_budget_exceeded", "project_budget_exceeded", "free_allowance_unavailable"];
  if (status === 429 || status === 402 || quotaCodes.includes(code)) return "quota";
  if (status === 401 || code === "invalid_api_key" || code === "insufficient_scope" || code === "ip_not_allowed") return "invalid";
  return "other";
}
