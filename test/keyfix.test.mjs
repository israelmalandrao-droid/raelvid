import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeKey, checkKeyFormat } from "../src/keyutil.mjs";
import { createClodClient, mapError, classifyKeyError } from "../src/clod.mjs";
import { createProviders, PROVIDER_CATALOG } from "../src/providers.mjs";

const src = readFileSync(new URL("../public/keys.js", import.meta.url), "utf8");
const window = {};
new Function("window", src)(window);
const K = window.RaelvidKeys;

test("normalização: espaços, quebras, aspas e Bearer saem; chave fica limpa", () => {
  assert.equal(normalizeKey("  sk-abc123456789  \n"), "sk-abc123456789");
  assert.equal(normalizeKey('"sk-abc123456789"'), "sk-abc123456789");
  assert.equal(normalizeKey("'Bearer sk-abc123456789'"), "sk-abc123456789");
  assert.equal(normalizeKey("bearer   sk-abc123456789"), "sk-abc123456789");
  assert.equal(normalizeKey("“sk-abc123456789”"), "sk-abc123456789");
  assert.equal(K.normalizeKey(' Bearer "sk-abc123456789" '), "sk-abc123456789");
  // migração limpa chave já salva com Bearer/aspas
  const [k] = K.migrate([{ id: "1", provedor: "clod", chave: 'Bearer "sk-abc123456789"' }]);
  assert.equal(k.chave, "sk-abc123456789");
});

test("chave mascarada/curta/com espaço interno é detectada com aviso acionável", () => {
  for (const ruim of ["sk-••••1234", "sk-...1234", "sk-abc…", "curta", "sk-abc 123456789", "sk-abc\n123456789"]) {
    const r = checkKeyFormat(ruim);
    assert.equal(r.ok, false, ruim);
    assert.match(r.message, /copiou a chave escondida ou incompleta/);
    assert.match(r.message, /copie na hora em que ela aparece/);
    assert.equal(K.checkKey(ruim).ok, false, ruim);
  }
  assert.equal(checkKeyFormat(" Bearer sk-abc123456789 ").ok, true);
  assert.equal(checkKeyFormat("").code, "missing_key");
});

test("chave JWT longa (formato CLōD eyJ..., três partes) é aceita", () => {
  // JWT fictício: header.payload.assinatura em base64url, centenas de chars.
  const b64 = (s) => Buffer.from(s).toString("base64url");
  const jwt = [
    b64(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    b64(JSON.stringify({ sub: "fake-user", userId: "fake", teamId: "fake-team",
      projectId: "fake-project", jti: "apikey-fake", iat: 1, exp: 2, pad: "x".repeat(300) })),
    "f".repeat(43),
  ].join(".");
  assert.ok(jwt.startsWith("eyJ"), jwt.slice(0, 10));
  assert.equal(jwt.split(".").length, 3);
  assert.ok(jwt.length > 300 && jwt.length <= 2000, `len=${jwt.length}`);
  assert.deepEqual(checkKeyFormat(jwt), { ok: true, key: jwt });
  assert.deepEqual(K.checkKey(` Bearer "${jwt}" `), { ok: true, key: jwt });
  // Proteções continuam: mascarada, espaço interno e longa demais (>2000).
  assert.equal(checkKeyFormat(jwt.slice(0, 100) + "•••").ok, false);
  assert.equal(checkKeyFormat(jwt.slice(0, 100) + " " + jwt.slice(100)).ok, false);
  const gigante = "eyJ" + "a".repeat(2100) + ".bbb.ccc";
  assert.equal(checkKeyFormat(gigante).code, "key_too_long");
  assert.equal(K.checkKey(gigante).code, "key_too_long");
});

function fakeClod(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts });
    const r = handler(url, opts);
    return { ok: r.status >= 200 && r.status < 300, status: r.status,
      json: async () => r.body || {}, headers: { get: (h) => (r.headers || {})[h.toLowerCase()] ?? null } };
  };
  fn.calls = calls;
  return fn;
}

test("teste CLōD é autenticado: /models com chave + estimate, sem gerar vídeo", async () => {
  const fetchFn = fakeClod((url) => url.includes("/videos/estimate")
    ? { status: 200, body: { estimated_cost: 0 } }
    : { status: 200, body: { data: [{ id: "m1" }, { id: "m2" }] },
        headers: { "x-ratelimit-limit-requests": "600" } });
  const clod = createClodClient(fetchFn);
  const r = await clod.testKey(' Bearer "sk-abc123456789" ');
  assert.equal(r.ok, true); assert.equal(r.authenticated, true); assert.equal(r.models, 2);
  assert.equal(fetchFn.calls.length, 2);
  assert.match(fetchFn.calls[0].url, /\/models$/);
  assert.match(fetchFn.calls[1].url, /\/videos\/estimate\?model=/);
  assert.ok(fetchFn.calls.every((c) => c.opts.headers.Authorization === "Bearer sk-abc123456789"));
  assert.ok(!fetchFn.calls.some((c) => c.opts.method === "POST"));
});

test("teste CLōD recusa chave inválida e escopo errado com mensagem específica", async () => {
  const invalida = createClodClient(fakeClod(() =>
    ({ status: 401, body: { error: { code: "invalid_api_key" } } })));
  await assert.rejects(() => invalida.testKey("sk-errada123456"),
    (e) => e.code === "invalid_api_key" && /preset API ou Full/.test(e.message));

  const semEscopo = createClodClient(fakeClod((url) => url.includes("estimate")
    ? { status: 403, body: { error: { code: "insufficient_scope" } } }
    : { status: 200, body: { data: [] }, headers: { "x-ratelimit-limit-requests": "600" } }));
  await assert.rejects(() => semEscopo.testKey("sk-abc123456789"),
    (e) => e.code === "insufficient_scope" && /Read-only ou Billing/.test(e.message) && /API ou Full/.test(e.message));
});

test("mensagens específicas por código do provedor", () => {
  assert.match(mapError(403, "insufficient_scope"), /preset API ou Full/);
  assert.match(mapError(402, "budget_exceeded"), /budget.*zero ou esgotado/);
  assert.match(mapError(403, "apikey_budget_exceeded"), /não deixe zero/);
  assert.match(mapError(403, "project_budget_exceeded"), /budget/);
  assert.match(mapError(402, "human_check_required"), /confirmação rápida/);
  assert.match(mapError(402, "free_allowance_unavailable"), /não liberou o uso gratuito/);
  assert.match(mapError(403, "ip_not_allowed"), /trava de IP/);
  assert.match(mapError(403, "model_not_allowed"), /não tem permissão para esse modelo/);
  assert.match(mapError(401, "invalid_api_key"), /app\.clod\.io\/user\/api-keys/);
  // classificação para rodízio continua coerente
  assert.equal(classifyKeyError(403, "insufficient_scope"), "invalid");
  assert.equal(classifyKeyError(402, "budget_exceeded"), "quota");
});

test("outros provedores também recebem a chave limpa", async () => {
  const seen = [];
  const fetchFn = async (u, opts) => { seen.push([u, opts.headers.Authorization]);
    return { ok: true, status: 200, headers: { get: () => null },
      json: async () => u.includes("magichour") ? { credits: 10 } : { data: [], balance: 1 } }; };
  const providers = createProviders(fetchFn);
  for (const id of ["agnes", "magichour", "pollinations"])
    await providers[id].testKey(' "Bearer sk-abc123456789" ');
  assert.ok(seen.every(([, auth]) => auth === "Bearer sk-abc123456789"));
});

test("catálogo CLōD: link direto e instruções de criação correta", () => {
  const clod = PROVIDER_CATALOG.find((p) => p.id === "clod");
  assert.equal(clod.signupUrl, "https://app.clod.io/user/api-keys");
  assert.match(clod.keyInstructions, /preset API ou Full/);
  assert.match(clod.keyInstructions, /budget zero/);
  assert.match(clod.keyInstructions, /copie a chave inteira na hora/);
});
