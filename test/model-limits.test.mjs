import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createClodClient, buildVideoPayload, safeVideoPayload, resolveVideoChoice,
  planChunksForLimits, pickVideoModels, DEFAULT_VIDEO_MODEL, DEFAULT_MODEL_LIMITS,
} from "../src/clod.mjs";

const src = readFileSync(new URL("../public/modelos.js", import.meta.url), "utf8");
const window = {};
new Function("window", src)(window);
const M = window.RaelvidModelos;

// Catálogo fake igual ao ao vivo (2026-12-29): Wan só 16:9/1280x704/1–5s;
// LTX 2.5 aceita 9:16.
const catalogo = { data: [
  { id: "clod/wan2p2-ti2v-5b", modality: "video", display_name: "Wan 2.2 TI2V 5B",
    limits: { video_durations: [1, 2, 3, 4, 5], video_sizes: ["1280x704"],
      video_aspect_ratios: ["16:9"], supports_start_frame: true } },
  { id: "clod/ltx-2p5", modality: "video", display_name: "LTX 2.5",
    limits: { video_durations: [3, 4, 5, 6, 8, 10],
      video_sizes: ["1280x704", "704x1280", "960x960"],
      video_aspect_ratios: ["16:9", "9:16", "1:1"], supports_start_frame: true } },
  { id: "clod/sem-limits", modality: "video", display_name: "Sem limits" },
] };
const { video } = pickVideoModels(catalogo);
const wan = video.find((m) => m.id === DEFAULT_VIDEO_MODEL);
const ltx = video.find((m) => m.id === "clod/ltx-2p5");

test("/api/models expõe limits: Wan só 16:9, 1280x704, 1–5s", () => {
  assert.deepEqual(wan.aspects, ["16:9"]);
  assert.deepEqual(wan.sizes, ["1280x704"]);
  assert.deepEqual(wan.durations, [1, 2, 3, 4, 5]);
  assert.deepEqual(wan.resolutions, ["720p"]);
  assert.deepEqual(wan.limits, { durations: [1, 2, 3, 4, 5], sizes: ["1280x704"], aspects: ["16:9"], startFrame: true });
  assert.deepEqual(DEFAULT_MODEL_LIMITS.sizes, ["1280x704"]);
});

test("payload do Wan: size válido, sem aspect_ratio/resolution inválidos, segundos no limite", () => {
  // O pedido do print: gato dançando, 10s, 1:1, 720p.
  const payload = buildVideoPayload({
    model: DEFAULT_VIDEO_MODEL, prompt: "um gato dançando", seconds: 10,
    aspect: "1:1", resolution: "720p", modelInfo: wan,
  });
  assert.deepEqual(payload, {
    model: DEFAULT_VIDEO_MODEL, prompt: "um gato dançando", seconds: 5, size: "1280x704",
  });
  // Mesmo sem modelInfo, o padrão usa os limits conhecidos.
  for (const aspect of ["9:16", "16:9", "1:1"]) {
    const p = buildVideoPayload({ prompt: "oi", seconds: 5, aspect, resolution: "1080p" });
    assert.equal(p.size, "1280x704");
    assert.equal("aspect_ratio" in p, false);
    assert.equal("resolution" in p, false);
  }
});

test("ajuste automático (servidor e tela): formato/qualidade/duração com aviso", () => {
  const escolha = resolveVideoChoice(wan, { aspect: "9:16", resolution: "1080p", seconds: 10 });
  assert.equal(escolha.aspect, "16:9");
  assert.equal(escolha.size, "1280x704");
  assert.equal(escolha.maxSecondsPerClip, 5);
  assert.match(escolha.adjustments.join(" "), /só faz 16:9; ajustei o formato para 16:9/);
  assert.match(escolha.adjustments.join(" "), /clipes de até 5s/);

  const tela = M.adjustChoice(wan, { aspect: "1:1", resolution: "1080p", seconds: 10 });
  assert.equal(tela.aspect, "16:9");
  assert.equal(tela.resolution, "720p");
  assert.equal(tela.size, "1280x704");
  assert.match(tela.adjustments.join(" "), /ajustei o formato para 16:9/);
  assert.deepEqual(M.DEFAULT_MODEL.aspects, ["16:9"]);
});

test("partes pelos limits: 10s no Wan = 5+5; 20s = 4 partes; LTX 10s num clipe", () => {
  assert.deepEqual(planChunksForLimits(10, wan.durations), [5, 5]);
  assert.deepEqual(planChunksForLimits(20, wan.durations), [5, 5, 5, 5]);
  assert.deepEqual(planChunksForLimits(10, ltx.durations), [10]);
  assert.deepEqual(M.planChunks(10, wan.durations), [5, 5]);
  assert.deepEqual(M.planChunks(15, ltx.durations), [10, 5]);
});

test("modelo com 9:16: formato de celular é respeitado e size é vertical", () => {
  const payload = buildVideoPayload({
    model: "clod/ltx-2p5", prompt: "gato dançando", seconds: 10,
    aspect: "9:16", resolution: "720p", modelInfo: ltx,
  });
  assert.equal(payload.size, "704x1280");
  assert.equal(payload.seconds, 10);
  const tela = M.adjustChoice(ltx, { aspect: "9:16", resolution: "720p", seconds: 10 });
  assert.equal(tela.aspect, "9:16");
  assert.equal(tela.size, "704x1280");
  assert.deepEqual(tela.adjustments, []);
});

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const r = handler(url, opts, calls.length);
    return { ok: r.status >= 200 && r.status < 300, status: r.status,
      json: async () => r.body, headers: new Map() };
  };
  fn.calls = calls;
  return fn;
}

test("retry seguro único: invalid_aspect_ratio → combinação segura, um job só", async () => {
  const fetchFn = fakeFetch((url, opts, n) => n === 1
    ? { status: 400, body: { error: { code: "invalid_aspect_ratio" } } }
    : { status: 202, body: { id: "video_ok", status: "queued" } });
  const clod = createClodClient(fetchFn);
  // Limits do catálogo desatualizados: a 1ª tentativa (size vertical) é
  // recusada e o retry usa a combinação segura (primeiro size válido).
  const job = await clod.createVideoSafe("k", {
    model: "clod/sem-limits", prompt: "gato", seconds: 10, aspect: "9:16",
    resolution: "720p", modelInfo: { id: "clod/sem-limits", limits: { durations: [5], sizes: ["1280x720", "720x1280"], aspects: ["16:9", "9:16"] } },
  }, "idem-1");
  assert.equal(job.id, "video_ok");
  assert.match(job.avisoAjuste, /ajustei automaticamente para 1280x720/);
  assert.equal(fetchFn.calls.length, 2);
  const segundo = JSON.parse(fetchFn.calls[1].opts.body);
  assert.equal(segundo.size, "1280x720");
  assert.equal(segundo.seconds, 5);
  assert.equal("aspect_ratio" in segundo, false);
  assert.equal("resolution" in segundo, false);
  // Idempotência derivada: mesma chave com corpo diferente daria 409 na CLōD;
  // a 1ª tentativa recusada não criou job, então continua um job só.
  assert.equal(fetchFn.calls[0].opts.headers["Idempotency-Key"], "idem-1");
  assert.equal(fetchFn.calls[1].opts.headers["Idempotency-Key"], "idem-1-seguro");
});

test("retry seguro não repete em outro erro nem quando já era a combinação segura", async () => {
  const fetchQuota = fakeFetch(() => ({ status: 429, body: { error: { code: "free_requests_exhausted" } } }));
  await assert.rejects(
    () => createClodClient(fetchQuota).createVideoSafe("k", { prompt: "gato", seconds: 5, aspect: "16:9" }, "i"),
    /vídeos grátis de hoje/);
  assert.equal(fetchQuota.calls.length, 1);

  const fetchSafe = fakeFetch(() => ({ status: 400, body: { error: { code: "invalid_resolution" } } }));
  await assert.rejects(
    () => createClodClient(fetchSafe).createVideoSafe("k", { prompt: "gato", seconds: 5, aspect: "16:9", resolution: "720p" }, "i"),
    /não aceita essa qualidade/);
  assert.equal(fetchSafe.calls.length, 1); // payload já era o seguro (1280x704)
  assert.deepEqual(safeVideoPayload({ prompt: "gato", seconds: 5 }),
    { model: DEFAULT_VIDEO_MODEL, prompt: "gato", seconds: 5, size: "1280x704" });
});
