import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createClodClient, validateVideoRequest, buildVideoPayload, planChunks,
  mapError, pickVideoModels, ClodError,
} from "../src/clod.mjs";

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const r = handler(url, opts, calls.length);
    return {
      ok: r.status >= 200 && r.status < 300, status: r.status,
      json: async () => r.body, headers: new Map(),
    };
  };
  fn.calls = calls;
  return fn;
}

test("criar job de texto→vídeo usa POST /videos com campos oficiais", async () => {
  const fetchFn = fakeFetch(() => ({ status: 202, body: { id: "video_1", status: "queued" } }));
  const clod = createClodClient(fetchFn);
  const job = await clod.createVideo("chave-teste", buildVideoPayload({
    model: "clod/wan2p2-ti2v-5b", prompt: "um barco de papel", seconds: 5, aspect: "9:16", resolution: "720p",
  }), "idem-1");
  assert.equal(job.id, "video_1");
  const call = fetchFn.calls[0];
  assert.match(call.url, /api\.clod\.io\/v1\/videos$/);
  assert.equal(call.opts.headers.Authorization, "Bearer chave-teste");
  assert.equal(call.opts.headers["Idempotency-Key"], "idem-1");
  const body = JSON.parse(call.opts.body);
  // v0.2.3: payload pelos limits do Wan (só 16:9/1280x704) — size válido,
  // sem aspect_ratio/resolution genéricos que o modelo recusa.
  assert.deepEqual(body, { model: "clod/wan2p2-ti2v-5b", prompt: "um barco de papel", seconds: 5, size: "1280x704" });
});

test("foto→vídeo manda a foto no campo image (data URI)", async () => {
  const fetchFn = fakeFetch(() => ({ status: 202, body: { id: "video_2", status: "queued" } }));
  const clod = createClodClient(fetchFn);
  const foto = "data:image/jpeg;base64," + Buffer.from("foto-fake").toString("base64");
  await clod.createVideo("k", buildVideoPayload({ prompt: "animar", seconds: 5, aspect: "9:16", image: foto }));
  assert.equal(JSON.parse(fetchFn.calls[0].opts.body).image, foto);
});

test("polling até completar e baixar conteúdo", async () => {
  let polls = 0;
  const fetchFn = fakeFetch((url) => {
    if (url.endsWith("/content")) return { status: 200, body: {} };
    polls++;
    return polls < 3
      ? { status: 200, body: { id: "video_1", status: polls === 1 ? "queued" : "in_progress", progress: 50 } }
      : { status: 200, body: { id: "video_1", status: "completed", seconds: "10", download_url: "https://api.clod.io/v1/videos/video_1/content?sig=x" } };
  });
  const clod = createClodClient(fetchFn);
  let job;
  do { job = await clod.getVideo("k", "video_1"); } while (job.status !== "completed");
  assert.equal(job.seconds, "10");
  assert.match(job.download_url, /content/);
  const res = await clod.videoContent("k", "video_1");
  assert.equal(res.ok, true);
});

test("duração: 20s vira partes de 5s; validação aceita 5/10/15/20 e recusa fora disso", () => {
  assert.deepEqual(planChunks(20), [5, 5, 5, 5]);
  assert.deepEqual(planChunks(15), [5, 5, 5]);
  assert.deepEqual(planChunks(10), [5, 5]);
  assert.equal(validateVideoRequest({ prompt: "oi", seconds: 20 }).ok, true);
  assert.equal(validateVideoRequest({ prompt: "oi", seconds: 30 }).ok, false);
  assert.equal(validateVideoRequest({ prompt: "", seconds: 5 }).ok, false);
  assert.equal(validateVideoRequest({ prompt: "oi", seconds: 5, aspect_ratio: "4:3" }).ok, false);
  assert.equal(validateVideoRequest({ prompt: "oi", seconds: 5, image: "data:text/html;base64,PGI+" }).ok, false);
});

test("erro de chave e limite do dia viram pt-BR claro", async () => {
  const fetchFn = fakeFetch(() => ({ status: 401, body: { error: { code: "invalid_api_key" } } }));
  const clod = createClodClient(fetchFn);
  await assert.rejects(() => clod.testKey("errada"), (e) => e instanceof ClodError && /chave não foi aceita/.test(e.message));
  assert.match(mapError(429, "free_requests_exhausted"), /vídeos grátis de hoje/);
  assert.match(mapError(503, "model_at_capacity"), /ocupado/);
  assert.match(mapError(402, "human_check_required"), /confirmação/);
});

test("edição por IA usa POST /video-edits com video+prompt", async () => {
  const fetchFn = fakeFetch(() => ({ status: 202, body: { id: "video_9", status: "queued" } }));
  const clod = createClodClient(fetchFn);
  await clod.createVideoEdit("k", { model: "clod/x-edit", video: "data:video/mp4;base64,AAAA", prompt: "deixar de noite" });
  assert.match(fetchFn.calls[0].url, /\/video-edits$/);
  assert.equal(JSON.parse(fetchFn.calls[0].opts.body).prompt, "deixar de noite");
});

test("catálogo: separa modelos de vídeo e de edição", () => {
  const catalog = { data: [
    { id: "clod/wan2p2-ti2v-5b", modality: "video", limits: { video_durations: [1, 2, 3, 4, 5], video_sizes: ["1280x704"], video_aspect_ratios: ["16:9"], supports_start_frame: true } },
    { id: "clod/seedance-2-5-edit", modality: "video_edit" },
    { id: "clod/gemma-4-31b-it", modality: "chat", free: true },
  ] };
  const { video, edit } = pickVideoModels(catalog);
  assert.deepEqual(video.map((m) => m.id), ["clod/wan2p2-ti2v-5b"]);
  assert.deepEqual(edit.map((m) => m.id), ["clod/seedance-2-5-edit"]);
  assert.deepEqual(video[0].durations, [1, 2, 3, 4, 5]);
  assert.deepEqual(video[0].sizes, ["1280x704"]);
  assert.deepEqual(video[0].aspects, ["16:9"]);
});

test("chat usa modelo de texto gratuito e devolve o texto", async () => {
  const fetchFn = fakeFetch(() => ({ status: 200, body: { choices: [{ message: { content: "Ideia melhorada!" } }] } }));
  const clod = createClodClient(fetchFn);
  const r = await clod.chat("k", [{ role: "user", content: "um gato" }]);
  assert.equal(r.text, "Ideia melhorada!");
  assert.match(fetchFn.calls[0].url, /chat\/completions$/);
});
