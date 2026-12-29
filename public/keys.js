// Gerenciador de APIs da RAELVID — lógica pura (testável) + estado só no aparelho.
// Cada chave: {id, apelido, provedor, chave, estado, ativa, usadosHoje, dia,
//   ultimaUsada, ultimoModelo, cooldownAte, falhasSeguidas}
// estado: "ativa" | "esgotada" (limite) | "invalida" | "indisponivel" (5xx/cooldown)
// ativa=false = desativada pelo usuário (não entra no rodízio).
(function () {
  const hoje = () => new Date().toISOString().slice(0, 10);

  // Mesma normalização do servidor (src/keyutil.mjs): limpa espaços, aspas
  // e prefixo "Bearer "; detecta chave mascarada/incompleta.
  function normalizeKey(raw) {
    let s = String(raw ?? "").trim();
    for (let i = 0; i < 3; i++) {
      const antes = s;
      s = s.trim().replace(/^["'“”‘’]+/, "").replace(/["'“”‘’]+$/, "").trim();
      s = s.replace(/^bearer\s+/i, "").trim();
      if (s === antes) break;
    }
    return s;
  }
  const KEY_FORMAT_MESSAGE = "Parece que você copiou a chave escondida ou incompleta (com ••• ou faltando um pedaço). Gere outra chave no painel do provedor e copie na hora em que ela aparece inteira na tela — depois ela fica escondida e não dá para copiar de novo.";
  function checkKey(raw) {
    const key = normalizeKey(raw);
    if (!key) return { ok: false, key, code: "missing_key", message: "Cole a chave primeiro." };
    if (/[•·*…]|\.\.\./.test(key) || /\s/.test(key) || key.length < 10)
      return { ok: false, key, code: "key_masked", message: KEY_FORMAT_MESSAGE };
    // Chaves JWT (CLōD, eyJ... três partes) têm centenas de caracteres.
    if (key.length > 2000) return { ok: false, key, code: "key_too_long",
      message: "Isso que você colou é longo demais para ser uma chave. Copie só a chave, sem o resto da página." };
    return { ok: true, key };
  }

  function classify(status, code) {
    const quota = ["free_requests_exhausted", "insufficient_quota", "budget_exceeded",
      "apikey_budget_exceeded", "project_budget_exceeded", "free_allowance_unavailable"];
    if (status === 429 || status === 402 || quota.includes(code || "")) return "quota";
    if (status === 401 || code === "invalid_api_key" || code === "insufficient_scope" || code === "ip_not_allowed") return "invalid";
    if (status === 0 || (status >= 500 && status <= 599)) return "unavailable";
    return "other";
  }

  // Migração v0.1 → v0.2: preenche campos novos sem perder nenhuma chave.
  function migrate(keys) {
    return (Array.isArray(keys) ? keys : []).map((k) => ({
      estado: "ativa", usadosHoje: 0, dia: hoje(), ultimaUsada: null,
      ultimoModelo: null, cooldownAte: null, falhasSeguidas: 0, ativa: true,
      ...k,
      chave: normalizeKey(k.chave), // v0.2.1: limpa Bearer/aspas de chave já salva
      ativa: k.ativa !== false,
    }));
  }

  function refreshDay(keys, today = hoje(), now = Date.now()) {
    return migrate(keys).map((k) => {
      let out = k;
      if (out.dia !== today) out = { ...out, dia: today, usadosHoje: 0,
        estado: out.estado === "esgotada" ? "ativa" : out.estado };
      if (out.estado === "indisponivel" && out.cooldownAte && now >= out.cooldownAte)
        out = { ...out, estado: "ativa", cooldownAte: null, falhasSeguidas: 0 };
      return out;
    });
  }

  function isUsable(k, now = Date.now()) {
    return k.ativa !== false && k.estado === "ativa" && (!k.cooldownAte || now >= k.cooldownAte);
  }
  function available(keys, provider) {
    return refreshDay(keys).filter((k) => isUsable(k) && (!provider || k.provedor === provider));
  }
  function mark(keys, id, estado, extra = {}) {
    return keys.map((k) => k.id === id ? { ...k, estado, ...extra } : k);
  }
  function countUse(keys, id, { today = hoje(), model = null } = {}) {
    return refreshDay(keys, today).map((k) => k.id === id
      ? { ...k, usadosHoje: (k.usadosHoje || 0) + 1, ultimaUsada: new Date().toISOString(),
          ultimoModelo: model || k.ultimoModelo || null, falhasSeguidas: 0 } : k);
  }
  function move(keys, id, dir) {
    const i = keys.findIndex((k) => k.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= keys.length) return keys;
    const copy = [...keys]; [copy[i], copy[j]] = [copy[j], copy[i]];
    return copy;
  }
  function mask(chave) {
    const s = String(chave || "");
    return s.length <= 4 ? "••••" : "••••" + s.slice(-4);
  }

  function recoveryHint(keys, now = Date.now()) {
    const cooldowns = keys.filter((k) => k.cooldownAte && k.cooldownAte > now).map((k) => k.cooldownAte);
    if (cooldowns.length) {
      const t = new Date(Math.min(...cooldowns));
      return `A próxima chave volta por volta das ${t.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.`;
    }
    if (keys.some((k) => k.estado === "esgotada"))
      return "O limite diário renova à meia-noite (UTC) — tente amanhã ou adicione outra chave.";
    if (keys.length && keys.every((k) => k.ativa === false))
      return "Suas chaves estão desativadas. Ative uma no Gerenciador de APIs.";
    if (keys.some((k) => k.estado === "invalida"))
      return "Confira as chaves recusadas no Gerenciador de APIs ou adicione outra chave.";
    return "Adicione uma chave gratuita no Gerenciador de APIs.";
  }

  // Rotação inteligente: prioridade da lista + saúde da chave.
  // quota: esgotada (ou cooldown se vier Retry-After). inválida: pula.
  // indisponível (5xx/rede): circuit breaker com cooldown e próxima chave.
  // outro erro: para na hora. Limite de tentativas evita loop; o chamador
  // reusa a mesma idempotencyKey em todas as tentativas (anti-duplicação).
  async function rotate(keys, attempt, { provider, filter, onSwitch, onKeysChange, onUsage,
    maxAttempts = 6, now = () => Date.now() } = {}) {
    let current = refreshDay(keys, hoje(), now());
    const fila = current.filter((k) => isUsable(k, now()) &&
      (!provider || k.provedor === provider) && (!filter || filter(k)));
    const noneAvailable = (cause) => {
      const err = new Error("Nenhuma chave disponível agora. " + recoveryHint(current, now()));
      err.code = "all_keys_exhausted"; if (cause) err.cause = cause;
      return err;
    };
    if (!fila.length) throw noneAvailable();
    let lastErr, attempts = 0;
    for (let i = 0; i < fila.length && attempts < maxAttempts; i++) {
      const key = fila[i];
      attempts++;
      try {
        const result = await attempt(key, attempts);
        current = countUse(current, key.id, { model: result?.model || null });
        onKeysChange && onKeysChange(current);
        onUsage && onUsage({ provedor: key.provedor, apelido: key.apelido || null,
          modelo: result?.model || null, resultado: "ok", horario: new Date(now()).toISOString() });
        return { result, key, keys: current, attempts };
      } catch (e) {
        lastErr = e;
        const kind = classify(e.status, e.code);
        onUsage && onUsage({ provedor: key.provedor, apelido: key.apelido || null,
          modelo: null, resultado: kind, horario: new Date(now()).toISOString() });
        if (kind === "other") throw e;
        const retryMs = e.retryAfter ? Number(e.retryAfter) * 1000 : null;
        if (kind === "quota") {
          current = retryMs
            ? mark(current, key.id, "indisponivel", { cooldownAte: now() + retryMs })
            : mark(current, key.id, "esgotada", { cooldownAte: null });
        } else if (kind === "invalid") {
          current = mark(current, key.id, "invalida", { cooldownAte: null });
        } else {
          const falhas = (key.falhasSeguidas || 0) + 1;
          const cooldown = retryMs || Math.min(15, 2 ** (falhas - 1)) * 60_000;
          current = mark(current, key.id, "indisponivel",
            { cooldownAte: now() + cooldown, falhasSeguidas: falhas });
        }
        onKeysChange && onKeysChange(current);
        const next = fila[i + 1];
        if (next && attempts < maxAttempts && onSwitch) onSwitch(key, next, kind);
        if (!next || attempts >= maxAttempts) throw noneAvailable(e);
      }
    }
    throw lastErr || noneAvailable();
  }

  window.RaelvidKeys = { normalizeKey, checkKey, classify, migrate, refreshDay, available, isUsable, mark,
    countUse, move, mask, rotate, recoveryHint, hoje };
})();
