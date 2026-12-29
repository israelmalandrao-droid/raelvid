// Normalização e checagem de formato de chave colada pelo usuário.
// Corrige o que dá para corrigir (espaços, aspas, prefixo Bearer) e detecta
// o que não dá (chave mascarada/incompleta), com aviso acionável em pt-BR.

export function normalizeKey(raw) {
  let s = String(raw ?? "").trim();
  // Aspas coladas junto (simples, duplas ou tipográficas), possivelmente repetidas.
  for (let i = 0; i < 3; i++) {
    const antes = s;
    s = s.trim().replace(/^["'“”‘’]+/, "").replace(/["'“”‘’]+$/, "").trim();
    s = s.replace(/^bearer\s+/i, "").trim();
    if (s === antes) break;
  }
  return s;
}

// Chaves JWT (ex.: CLōD, formato eyJ... com três partes) têm centenas de
// caracteres; o teto é generoso e só barra colagem da página inteira.
export const MAX_KEY_LENGTH = 2000;

export const KEY_FORMAT_MESSAGE =
  "Parece que você copiou a chave escondida ou incompleta (com ••• ou faltando um pedaço). " +
  "Gere outra chave no painel do provedor e copie na hora em que ela aparece inteira na tela — depois ela fica escondida e não dá para copiar de novo.";

// Retorna { ok, key, code?, message? } — key já normalizada.
export function checkKeyFormat(raw) {
  const key = normalizeKey(raw);
  if (!key) return { ok: false, key, code: "missing_key", message: "Cole a chave primeiro." };
  if (/[•·*…]|\.\.\./.test(key))
    return { ok: false, key, code: "key_masked", message: KEY_FORMAT_MESSAGE };
  if (/\s/.test(key))
    return { ok: false, key, code: "key_masked", message: KEY_FORMAT_MESSAGE };
  if (key.length < 10)
    return { ok: false, key, code: "key_too_short", message: KEY_FORMAT_MESSAGE };
  if (key.length > MAX_KEY_LENGTH)
    return { ok: false, key, code: "key_too_long", message: "Isso que você colou é longo demais para ser uma chave. Copie só a chave, sem o resto da página." };
  return { ok: true, key };
}
