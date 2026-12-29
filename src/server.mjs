import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createClodClient, validateVideoRequest, pickVideoModels,
  ClodError, mapError, approxBase64Bytes, MAX_VIDEO_BYTES, DEFAULT_VIDEO_MODEL,
} from "./clod.mjs";

const ROOT = fileURLToPath(new URL("../public/", import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const clod = createClodClient();
import { createPollinationsClient } from "./pollinations.mjs";
const pollinations = createPollinationsClient();
import { checkKeyFormat } from "./keyutil.mjs";
import { createProviders, PROVIDER_CATALOG, CATALOG_VERIFIED_AT, catalogEntry, serverKeysFromEnv, serverKeysStatus } from "./providers.mjs";
const providers = createProviders();
const VERSION = "0.2.3";

// Modo servidor opcional (desligado por padrão): rodízio em memória das
// chaves de ambiente, com cooldown por chave. Nunca expõe as chaves.
const serverKeyState = new Map(); // provedor -> [{key, cooldownAte}]
function pickServerKey(provider) {
  const { enabled, keys } = serverKeysFromEnv();
  if (!enabled || !keys[provider]?.length) return null;
  if (!serverKeyState.has(provider))
    serverKeyState.set(provider, keys[provider].map((key) => ({ key, cooldownAte: 0 })));
  const list = serverKeyState.get(provider);
  const now = Date.now();
  const entry = list.find((e) => now >= e.cooldownAte);
  return entry ? entry.key : null;
}
function coolServerKey(provider, key, ms) {
  const list = serverKeyState.get(provider) || [];
  const entry = list.find((e) => e.key === key);
  if (entry) entry.cooldownAte = Date.now() + ms;
}

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

// Rate limit simples por IP (protege o serviço gratuito; não guarda a chave).
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 120;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

async function readJson(req, limit = 12 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new ClodError(413, "request_too_large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new ClodError(400, "invalid_value", "Pedido inválido. Tente de novo."); }
}

function keyOf(req, body, provider = "clod") {
  const raw = String(req.headers["x-raelvid-key"] || body?.key || "");
  if (raw.trim()) {
    const checked = checkKeyFormat(raw); // limpa Bearer/aspas/espaços; detecta chave mascarada
    if (!checked.ok) throw new ClodError(400, checked.code, checked.message);
    return checked.key;
  }
  // Sem chave do aparelho: só usa chave do servidor se o modo estiver ligado
  // nas variáveis de ambiente E o pedido pedir explicitamente.
  if (req.headers["x-raelvid-server-key"] === "1") {
    const serverKey = pickServerKey(provider);
    if (serverKey) return serverKey;
  }
  throw new ClodError(401, "missing_key", "Cole sua chave grátis no Gerenciador de APIs para gerar vídeos.");
}

let modelsCache = { at: 0, data: null };
async function getModels() {
  if (!modelsCache.data || Date.now() - modelsCache.at > 10 * 60_000) {
    const catalog = await clod.listModels();
    modelsCache = { at: Date.now(), data: pickVideoModels(catalog) };
  }
  return modelsCache.data;
}
// Limits do modelo escolhido (catálogo ao vivo) para montar o payload
// dentro do que ele aceita; sem catálogo, o padrão usa os limits conhecidos.
async function modelInfoFor(id) {
  try {
    const { video } = await getModels();
    return video.find((m) => m.id === (id || DEFAULT_VIDEO_MODEL)) || null;
  } catch { return null; }
}

async function handleApi(req, res, url) {
  const ip = req.socket.remoteAddress || "?";
  if (rateLimited(ip)) return sendJson(res, 429, { error: "Muitos pedidos seguidos. Aguarde um minuto." });
  const path = url.pathname;

  if (path === "/api/health") return sendJson(res, 200, { ok: true, app: "RAELVID", version: VERSION });

  if (path === "/api/providers" && req.method === "GET")
    return sendJson(res, 200, { verifiedAt: CATALOG_VERIFIED_AT, providers: PROVIDER_CATALOG,
      serverKeys: serverKeysStatus() });

  if (path === "/api/models" && req.method === "GET") {
    // Cada modelo vem com limits (durations/sizes/aspects/resolutions)
    // para a tela restringir formato, qualidade e duração ao aceito.
    return sendJson(res, 200, { ...(await getModels()), defaultModel: DEFAULT_VIDEO_MODEL });
  }

  if (path === "/api/key/test" && req.method === "POST") {
    const body = await readJson(req, 10_000);
    const key = keyOf(req, body);
    const provider = body.provider || req.headers["x-raelvid-provider"] || "clod";
    const client = providers[provider];
    if (!client) throw new ClodError(400, "invalid_value", "Provedor desconhecido.");
    return sendJson(res, 200, { provider, ...(await client.testKey(key)) });
  }

  if (path === "/api/provider/models" && req.method === "GET") {
    const provider = url.searchParams.get("provider") || "clod";
    const client = providers[provider];
    if (!client) throw new ClodError(400, "invalid_value", "Provedor desconhecido.");
    const key = keyOf(req, {}, provider);
    return sendJson(res, 200, { provider, models: await client.listModels(key) });
  }

  // Geração unificada (camada única de provedores): cria job assíncrono.
  if (path === "/api/jobs" && req.method === "POST") {
    const body = await readJson(req);
    const provider = body.provider || "clod";
    const entry = catalogEntry(provider);
    const client = providers[provider];
    if (!entry || !client?.createVideo)
      throw new ClodError(400, "model_not_supported", "Esse provedor não gera vídeo por aqui.");
    const key = keyOf(req, body, provider);
    const v = validateVideoRequest(body);
    if (!v.ok) throw new ClodError(400, "invalid_value", v.errors[0]);
    if (body.image && !entry.capabilities.imageToVideo)
      throw new ClodError(400, "model_not_supported", `Foto→vídeo não funciona nas chaves ${entry.name} aqui. Use uma chave CLōD.`);
    try {
      const job = await client.createVideo(key, {
        model: provider === "clod" ? body.model : entry.defaultModel,
        prompt: v.prompt, seconds: v.seconds, aspect: v.aspect,
        resolution: body.resolution, image: body.image, size: body.size,
        modelInfo: provider === "clod" ? await modelInfoFor(body.model) : null,
      }, body.idempotencyKey);
      return sendJson(res, 202, { ...job, provider, model: job.model || (provider === "clod" ? body.model : entry.defaultModel) });
    } catch (e) {
      if (req.headers["x-raelvid-server-key"] === "1" && (e.status === 429 || e.status === 402))
        coolServerKey(provider, key, (e.retryAfter || 3600) * 1000);
      throw e;
    }
  }

  const jobMatch = path.match(/^\/api\/jobs\/([a-z]+)\/([^/]+)$/);
  if (jobMatch && req.method === "GET") {
    const [, provider, id] = jobMatch;
    const client = providers[provider];
    if (!client?.getVideo) throw new ClodError(400, "invalid_value", "Provedor desconhecido.");
    const key = keyOf(req, {}, provider);
    const job = await client.getVideo(key, decodeURIComponent(id));
    return sendJson(res, 200, { ...job, provider });
  }

  if (path === "/api/chat" && req.method === "POST") {
    const body = await readJson(req, 100_000);
    const key = keyOf(req, body);
    const messages = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
    if (!messages.length) throw new ClodError(400, "invalid_messages", "Escreva uma mensagem primeiro.");
    return sendJson(res, 200, await clod.chat(key, messages));
  }

  if (path === "/api/videos" && req.method === "POST") {
    const body = await readJson(req);
    const key = keyOf(req, body);
    const v = validateVideoRequest(body);
    if (!v.ok) throw new ClodError(400, "invalid_value", v.errors[0]);
    const job = await clod.createVideoSafe(key, {
      model: body.model, prompt: v.prompt, seconds: v.seconds,
      aspect: v.aspect, resolution: body.resolution, image: body.image, size: body.size,
      modelInfo: await modelInfoFor(body.model),
    }, body.idempotencyKey);
    return sendJson(res, 202, job);
  }

  const videoMatch = path.match(/^\/api\/videos\/([^/]+)(\/content|\/cancel)?$/);
  if (videoMatch) {
    const [, id, suffix] = videoMatch;
    const key = keyOf(req, {});
    if (!suffix && req.method === "GET") return sendJson(res, 200, await clod.getVideo(key, id));
    if (suffix === "/cancel" && req.method === "POST") return sendJson(res, 200, await clod.cancelVideo(key, id));
    if (suffix === "/content" && req.method === "GET") {
      const upstream = await clod.videoContent(key, id);
      if (!upstream.ok) throw new ClodError(upstream.status, "", mapError(upstream.status));
      res.writeHead(200, {
        "Content-Type": upstream.headers.get("content-type") || "video/mp4",
        "Content-Disposition": 'attachment; filename="raelvid.mp4"',
        "Cache-Control": "no-store",
      });
      for await (const chunk of upstream.body) res.write(chunk);
      return res.end();
    }
  }

  if (path === "/api/video-edits" && req.method === "POST") {
    const body = await readJson(req);
    const key = keyOf(req, body);
    if (!body.model) throw new ClodError(400, "model_not_supported", "Nenhum modelo de edição por IA disponível para sua chave agora. Use a edição local na aba Editar.");
    if (!/^data:video\/(mp4|webm|quicktime);base64,/.test(body.video || ""))
      throw new ClodError(400, "invalid_value", "Envie um vídeo MP4, WebM ou MOV.");
    if (approxBase64Bytes(body.video) > MAX_VIDEO_BYTES)
      throw new ClodError(413, "request_too_large", "O vídeo é grande demais para edição por IA (máximo 8 MB). Corte ele na edição local primeiro.");
    const prompt = String(body.prompt || "").trim();
    if (!prompt) throw new ClodError(400, "missing_prompt", "Escreva o que você quer mudar no vídeo.");
    const job = await clod.createVideoEdit(key, { model: body.model, video: body.video, prompt }, body.idempotencyKey);
    return sendJson(res, 202, job);
  }

  if (path === "/api/pollinations/video" && req.method === "POST") {
    const body = await readJson(req, 100_000);
    const key = keyOf(req, body);
    const v = validateVideoRequest(body);
    if (!v.ok) throw new ClodError(400, "invalid_value", v.errors[0]);
    if (body.image) throw new ClodError(400, "model_not_supported", "Foto→vídeo funciona nas chaves CLōD. Essa chave é Pollinations (só texto).");
    const upstream = await pollinations.generateVideo(key, {
      prompt: v.prompt, model: body.model, seconds: v.seconds, aspect: v.aspect,
    });
    res.writeHead(200, {
      "Content-Type": upstream.headers.get("content-type") || "video/mp4",
      "Content-Disposition": 'attachment; filename="raelvid.mp4"',
      "Cache-Control": "no-store",
    });
    for await (const chunk of upstream.body) res.write(chunk);
    return res.end();
  }

  return sendJson(res, 404, { error: "Não encontrado." });
}

async function serveStatic(res, url) {
  let file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  file = normalize(file).replace(/^(\.\.[/\\])+/, "");
  try {
    const data = await readFile(join(ROOT, file));
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] || "application/octet-stream",
      "Cache-Control": file === "index.html" ? "no-store" : "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(data);
  } catch {
    const data = await readFile(join(ROOT, "index.html"));
    res.writeHead(200, { "Content-Type": MIME[".html"], "Cache-Control": "no-store" });
    res.end(data);
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else await serveStatic(res, url);
  } catch (e) {
    if (e instanceof ClodError) sendJson(res, e.status || 502,
      { error: e.message, code: e.code, ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}) });
    else { console.error("erro interno", e?.message); sendJson(res, 500, { error: "Erro no servidor. Tente de novo." }); }
  }
});

if (process.env.NODE_ENV !== "test") {
  server.listen(PORT, () => console.log(`RAELVID ${VERSION} em http://localhost:${PORT}`));
}
export { server };
