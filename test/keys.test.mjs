import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPollinationsClient, buildPollinationsVideoUrl } from "../src/pollinations.mjs";
import { classifyKeyError } from "../src/clod.mjs";

const src = readFileSync(new URL("../public/keys.js", import.meta.url), "utf8");
const window = {};
new Function("window", src)(window);
const K = window.RaelvidKeys;
const hoje = K.hoje();
const mk = (id, provedor = "clod") => ({ id, apelido: "Chave " + id, provedor, chave: "segredo-" + id, estado: "ativa", usadosHoje: 0, dia: hoje, ultimaUsada: null });
const erro = (status, code) => Object.assign(new Error("x"), { status, code });

test("limite na chave 1 → usa chave 2 automaticamente e conclui", async () => {
  const tentativas = [], trocas = [];
  const { result, key, keys } = await K.rotate([mk("1"), mk("2")], async (k) => {
    tentativas.push(k.id);
    if (k.id === "1") throw erro(429, "free_requests_exhausted");
    return { id: "video_ok" };
  }, { onSwitch: (de, para, motivo) => trocas.push([de.id, para.id, motivo]) });
  assert.deepEqual(tentativas, ["1", "2"]);
  assert.equal(result.id, "video_ok");
  assert.equal(key.id, "2");
  assert.deepEqual(trocas, [["1", "2", "quota"]]);
  assert.equal(keys.find((k) => k.id === "1").estado, "esgotada");
  assert.equal(keys.find((k) => k.id === "2").usadosHoje, 1);
});

test("chave inválida é marcada e pulada", async () => {
  const { result, keys } = await K.rotate([mk("1"), mk("2")], async (k) => {
    if (k.id === "1") throw erro(401, "invalid_api_key");
    return "ok";
  });
  assert.equal(result, "ok");
  assert.equal(keys.find((k) => k.id === "1").estado, "invalida");
});

test("todas esgotadas → erro claro em pt-BR", async () => {
  await assert.rejects(
    () => K.rotate([mk("1"), mk("2", "pollinations")], async () => { throw erro(402, "insufficient_quota"); }),
    (e) => e.code === "all_keys_exhausted" && /Nenhuma chave disponível/.test(e.message) && /adicione outra chave/.test(e.message),
  );
  await assert.rejects(
    () => K.rotate([{ ...mk("1"), estado: "esgotada" }], async () => "nunca"),
    (e) => e.code === "all_keys_exhausted",
  );
});

test("erro comum não troca de chave; foto→vídeo só usa CLōD (filtro)", async () => {
  let n = 0;
  await assert.rejects(() => K.rotate([mk("1"), mk("2")], async () => { n++; throw erro(400, "invalid_value"); }));
  assert.equal(n, 1);
  const { key } = await K.rotate([mk("1", "pollinations"), mk("2", "clod")], async () => "ok",
    { filter: (k) => k.provedor === "clod" });
  assert.equal(key.id, "2");
});

test("dia novo reativa chave esgotada e zera contador; máscara e prioridade", () => {
  const ontem = [{ ...mk("1"), estado: "esgotada", usadosHoje: 3, dia: "2000-01-01" }];
  const [k] = K.refreshDay(ontem);
  assert.equal(k.estado, "ativa"); assert.equal(k.usadosHoje, 0);
  assert.equal(K.mask("sk-abcdef1234"), "••••1234");
  assert.deepEqual(K.move([mk("1"), mk("2"), mk("3")], "3", -1).map((x) => x.id), ["1", "3", "2"]);
  assert.equal(classifyKeyError(429, ""), "quota");
  assert.equal(classifyKeyError(401, ""), "invalid");
  assert.equal(classifyKeyError(503, "model_at_capacity"), "other"); // servidor; no aparelho 5xx é circuit breaker
});

test("Pollinations: URL oficial de vídeo e teste de chave", async () => {
  const url = buildPollinationsVideoUrl({ prompt: "pôr do sol", seconds: 10, aspect: "9:16" });
  assert.match(url, /^https:\/\/gen\.pollinations\.ai\/video\//);
  assert.match(url, /model=alibaba%2Fwan-2\.2-fast/);
  assert.match(url, /duration=10/);
  assert.match(url, /aspectRatio=9%3A16/);

  const calls = [];
  const fetchFn = async (u, opts) => {
    calls.push([u, opts]);
    if (u.endsWith("/account/balance")) return { ok: true, status: 200, json: async () => ({ balance: 1 }) };
    return { ok: false, status: 402, json: async () => ({ error: { code: "insufficient_quota" } }) };
  };
  const client = createPollinationsClient(fetchFn);
  assert.deepEqual(await client.testKey("pk-teste"), { ok: true });
  assert.equal(calls[0][1].headers.Authorization, "Bearer pk-teste");
  await assert.rejects(() => client.generateVideo("pk-teste", { prompt: "oi", seconds: 5 }),
    (e) => e.status === 402 && classifyKeyError(e.status, e.code) === "quota");
});
