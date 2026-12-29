import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Carrega editor.js num contexto mínimo (sem navegador) para testar as funções puras.
const src = readFileSync(new URL("../public/editor.js", import.meta.url), "utf8");
const window = {};
new Function("window", src)(window);
const { canvasSize, clampTrim, pickMime, planChunks } = window.RaelvidEditor.pure;

test("formatos de exportação: 9:16, 16:9, 1:1 e original", () => {
  assert.deepEqual(canvasSize("9:16", 1920, 1080), { w: 720, h: 1280 });
  assert.deepEqual(canvasSize("16:9", 720, 1280), { w: 1280, h: 720 });
  assert.deepEqual(canvasSize("1:1", 800, 600), { w: 960, h: 960 });
  const orig = canvasSize("original", 1440, 1080);
  assert.equal(orig.w, 720); assert.equal(orig.h, 540);
});

test("corte local respeita início/fim e duração", () => {
  assert.deepEqual(clampTrim(2, 8, 20), { start: 2, end: 8, length: 6 });
  assert.deepEqual(clampTrim(0, 0, 12), { start: 0, end: 12, length: 12 });
  assert.equal(clampTrim(15, 5, 20).end > 15, true);
  assert.equal(clampTrim(-3, 99, 10).start, 0);
});

test("exportação prefere MP4 e cai para WebM", () => {
  assert.match(pickMime(() => true), /mp4/);
  assert.match(pickMime((m) => m.includes("webm")), /webm/);
  assert.equal(pickMime(() => false), "");
});

test("partes de até 20s", () => {
  assert.deepEqual(planChunks(20), [5, 5, 5, 5]);
  assert.deepEqual(planChunks(7), [5, 2]);
  assert.deepEqual(planChunks(99), [5, 5, 5, 5]);
});
