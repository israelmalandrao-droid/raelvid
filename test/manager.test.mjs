import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PROVIDER_CATALOG, NOT_CONFIRMED, createProviders, serverKeysFromEnv, serverKeysStatus } from "../src/providers.mjs";
import { buildAgnesPayload, normalizeAgnesJob } from "../src/agnes.mjs";
import { buildMagicHourPayload, normalizeMagicHourJob } from "../src/magichour.mjs";

const src = readFileSync(new URL("../public/keys.js", import.meta.url), "utf8");
const window = {};
new Function("window", src)(window);
const K = window.RaelvidKeys;
const hoje = K.hoje();
const mk = (id, provedor = "clod", extra = {}) => ({ id, apelido: "Chave " + id, provedor,
  chave: "segredo-" + id, estado: "ativa", ativa: true, usadosHoje: 0, dia: hoje,
  ultimaUsada: null, ultimoModelo: null, cooldownAte: null, falhasSeguidas: 0, ...extra });
const erro = (status, code, extra = {}) => Object.assign(new Error("x"), { status, code, ...extra });

test("catálogo: só provedores confirmados, com fonte oficial e limites", () => {
  assert.deepEqual(PROVIDER_CATALOG.map((p) => p.id), ["clod", "agnes", "magichour", "pollinations"]);
  for (const p of PROVIDER_CATALOG) {
    assert.equal(p.confirmed, true);
    assert.match(p.signupUrl, /^https:\/\//);
    assert.match(p.docsUrl, /^https:\/\//);
    assert.ok(p.freeTier.length > 20 && p.limits.length > 10 && p.models.length >= 1);
  }
  assert.ok(NOT_CONFIRMED.includes("google-veo"));
  assert.equal(PROVIDER_CATALOG.find((p) => p.id === "agnes").capabilities.imageToVideo, false);
});

test("camada única: testar conexão de cada provedor sem gerar vídeo", async () => {
  const calls = [];
  const fetchFn = async (u, opts) => {
    calls.push(u);
    if (u.includes("api.clod.io")) return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ data: [{ id: "m1" }] }) };
    if (u.includes("apihub.agnes-ai.com")) return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ data: [{ id: "agnes-video-2.5-flash" }] }) };
    if (u.includes("api.magichour.ai")) return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ credits: 400 }) };
    if (u.includes("pollinations")) return { ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ balance: 1 }) };
    throw new Error("url inesperada " + u);
  };
  const providers = createProviders(fetchFn);
  for (const id of ["clod", "agnes", "magichour", "pollinations"]) {
    const r = await providers[id].testKey("chave-fake");
    assert.equal(r.ok, true, id);
  }
  assert.ok(!calls.some((u) => u.includes("/videos") && !u.includes("estimate"))); // estimate não gera nem cobra
  const mh = await providers.magichour.testKey("chave-fake");
  assert.equal(mh.credits, 400);
});

test("Agnes e Magic Hour: payload e normalização do job", async () => {
  assert.deepEqual(buildAgnesPayload({ prompt: "oi", seconds: 20, aspect: "9:16" }),
    { model: "agnes-video-2.5-flash", prompt: "oi", mode: "text", seconds: "12", size: "720P", aspect_ratio: "9:16", n: 1 });
  const job = normalizeAgnesJob({ video_id: "v1", status: "completed", url: "https://x/v.mp4", seconds: "5", progress: 100 });
  assert.equal(job.status, "completed"); assert.equal(job.download_url, "https://x/v.mp4");

  const payload = buildMagicHourPayload({ prompt: "oi", seconds: 20, aspect: "16:9" });
  assert.equal(payload.end_seconds, 10); assert.equal(payload.resolution, "480p");
  const mhJob = normalizeMagicHourJob({ id: "p1", status: "complete", downloads: [{ url: "https://x/a.mp4" }] });
  assert.equal(mhJob.status, "completed"); assert.equal(mhJob.download_url, "https://x/a.mp4");

  // geração unificada via camada de provedores (fake)
  const fetchFn = async (u) => ({ ok: true, status: 200, headers: { get: () => null },
    json: async () => u.includes("agnes") ? { video_id: "v9", status: "queued" } : { id: "p9", status: "queued" } });
  const providers = createProviders(fetchFn);
  assert.equal((await providers.agnes.createVideo("k", { prompt: "oi", seconds: 5, aspect: "9:16" })).id, "v9");
  assert.equal((await providers.magichour.createVideo("k", { prompt: "oi", seconds: 5, aspect: "9:16" })).id, "p9");
});

test("rotação: Retry-After vira cooldown e próxima chave conclui", async () => {
  const agora = Date.now();
  const { result, keys } = await K.rotate([mk("1"), mk("2", "agnes")], async (k) => {
    if (k.id === "1") throw erro(429, "", { retryAfter: 120 });
    return { id: "ok", model: "agnes-video-2.5-flash" };
  }, { now: () => agora });
  assert.equal(result.id, "ok");
  const k1 = keys.find((k) => k.id === "1");
  assert.equal(k1.estado, "indisponivel");
  assert.equal(k1.cooldownAte, agora + 120_000);
  assert.equal(keys.find((k) => k.id === "2").ultimoModelo, "agnes-video-2.5-flash");
  // cooldown vencido reativa
  assert.equal(K.refreshDay(keys, hoje, agora + 121_000).find((k) => k.id === "1").estado, "ativa");
});

test("rotação: 5xx abre circuit breaker e troca; erro comum não gasta chave", async () => {
  const trocas = [];
  const { result, keys } = await K.rotate([mk("1"), mk("2")], async (k) => {
    if (k.id === "1") throw erro(503, "model_at_capacity");
    return "ok";
  }, { onSwitch: (de, para, motivo) => trocas.push(motivo) });
  assert.equal(result, "ok");
  assert.deepEqual(trocas, ["unavailable"]);
  assert.equal(keys.find((k) => k.id === "1").estado, "indisponivel");
  assert.equal(keys.find((k) => k.id === "1").falhasSeguidas, 1);

  let n = 0;
  await assert.rejects(() => K.rotate([mk("1"), mk("2")], async () => { n++; throw erro(400, "invalid_value"); }));
  assert.equal(n, 1);
});

test("rotação: limite de tentativas, desativada fora, nenhuma disponível com dica", async () => {
  let n = 0;
  await assert.rejects(
    () => K.rotate([mk("1"), mk("2"), mk("3"), mk("4")],
      async () => { n++; throw erro(429, "free_requests_exhausted"); }, { maxAttempts: 2 }),
    (e) => e.code === "all_keys_exhausted" && /meia-noite/.test(e.message));
  assert.equal(n, 2);

  const { key } = await K.rotate([mk("1", "clod", { ativa: false }), mk("2", "agnes")], async () => "ok");
  assert.equal(key.id, "2");

  await assert.rejects(
    () => K.rotate([mk("1", "clod", { ativa: false })], async () => "nunca"),
    (e) => /desativadas/.test(e.message));
  await assert.rejects(
    () => K.rotate([mk("1", "clod", { estado: "indisponivel", cooldownAte: Date.now() + 600_000 })], async () => "nunca"),
    (e) => /volta por volta/.test(e.message));
});

test("migração v0.1: chaves antigas ganham campos novos sem perder nada", () => {
  const antigas = [{ id: "a", apelido: "Minha chave", provedor: "clod", chave: "sk-1234",
    estado: "esgotada", usadosHoje: 3, dia: "2000-01-01", ultimaUsada: null }];
  const [k] = K.migrate(antigas);
  assert.equal(k.chave, "sk-1234"); assert.equal(k.ativa, true);
  assert.equal(k.cooldownAte, null); assert.equal(k.falhasSeguidas, 0);
  const [renovada] = K.refreshDay(antigas);
  assert.equal(renovada.estado, "ativa"); assert.equal(renovada.usadosHoje, 0);
});

test("registro de uso não contém a chave", async () => {
  const usos = [];
  await K.rotate([mk("1"), mk("2", "agnes")], async (k) => {
    if (k.id === "1") throw erro(402, "insufficient_quota");
    return { model: "agnes-video-2.5-flash" };
  }, { onUsage: (u) => usos.push(u) });
  assert.equal(usos.length, 2);
  assert.ok(!JSON.stringify(usos).includes("segredo"));
  assert.equal(usos[1].provedor, "agnes"); assert.equal(usos[1].resultado, "ok");
});

test("modo servidor desligado por padrão; ligado só com env explícita", () => {
  assert.equal(serverKeysFromEnv({}).enabled, false);
  assert.equal(serverKeysFromEnv({ RAELVID_CLOD_KEYS: "a,b" }).enabled, false);
  const on = serverKeysFromEnv({ RAELVID_SERVER_KEYS: "1", RAELVID_CLOD_KEYS: "a, b", RAELVID_AGNES_KEYS: "c" });
  assert.equal(on.enabled, true);
  assert.deepEqual(on.keys.clod, ["a", "b"]);
  const status = serverKeysStatus({ RAELVID_SERVER_KEYS: "1", RAELVID_CLOD_KEYS: "segredo1" });
  assert.equal(status.counts.clod, 1);
  assert.ok(!JSON.stringify(status).includes("segredo1"));
});
