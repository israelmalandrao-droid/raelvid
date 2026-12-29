// Rodízio de chaves da RAELVID — lógica pura (testável) + estado salvo só no aparelho.
// Cada chave: {id, apelido, provedor: "clod"|"pollinations", chave, estado, usadosHoje, dia, ultimaUsada}
// estado: "ativa" | "esgotada" (limite do dia) | "invalida"
(function () {
  const hoje = () => new Date().toISOString().slice(0, 10);

  function classify(status, code) {
    const quota = ["free_requests_exhausted", "insufficient_quota", "budget_exceeded",
      "apikey_budget_exceeded", "project_budget_exceeded", "free_allowance_unavailable"];
    if (status === 429 || status === 402 || quota.includes(code || "")) return "quota";
    if (status === 401 || code === "invalid_api_key" || code === "insufficient_scope" || code === "ip_not_allowed") return "invalid";
    return "other";
  }

  // Zera contador/estado quando vira o dia (chave esgotada volta a valer).
  function refreshDay(keys, today = hoje()) {
    return keys.map((k) => k.dia === today ? k : {
      ...k, dia: today, usadosHoje: 0,
      estado: k.estado === "esgotada" ? "ativa" : k.estado,
    });
  }

  function available(keys, provider) {
    return refreshDay(keys).filter((k) => k.estado === "ativa" && (!provider || k.provedor === provider));
  }

  function mark(keys, id, estado) {
    return keys.map((k) => k.id === id ? { ...k, estado } : k);
  }
  function countUse(keys, id, today = hoje()) {
    return refreshDay(keys, today).map((k) => k.id === id
      ? { ...k, usadosHoje: (k.usadosHoje || 0) + 1, ultimaUsada: new Date().toISOString() } : k);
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

  // Tenta a operação com cada chave disponível, na ordem de prioridade.
  // attempt(key) resolve com o resultado ou lança erro com .status/.code.
  // onSwitch(fromKey, toKey, reason) avisa a troca; onKeysChange(keys) persiste o estado.
  async function rotate(keys, attempt, { provider, filter, onSwitch, onKeysChange } = {}) {
    let current = refreshDay(keys);
    const fila = current.filter((k) => k.estado === "ativa" && (!provider || k.provedor === provider) && (!filter || filter(k)));
    if (!fila.length) {
      const err = new Error("Todas as suas chaves acabaram o limite de hoje (ou estão inválidas). Espere o dia seguinte ou adicione outra chave na aba Chaves.");
      err.code = "all_keys_exhausted";
      throw err;
    }
    let lastErr;
    for (let i = 0; i < fila.length; i++) {
      const key = fila[i];
      try {
        const result = await attempt(key);
        current = countUse(current, key.id);
        onKeysChange && onKeysChange(current);
        return { result, key, keys: current };
      } catch (e) {
        lastErr = e;
        const kind = classify(e.status, e.code);
        if (kind === "other") throw e;
        current = mark(current, key.id, kind === "quota" ? "esgotada" : "invalida");
        onKeysChange && onKeysChange(current);
        const next = fila[i + 1];
        if (next && onSwitch) onSwitch(key, next, kind);
        if (!next) {
          const err = new Error(kind === "quota"
            ? "Todas as suas chaves acabaram o limite de hoje. Espere o dia seguinte ou adicione outra chave na aba Chaves."
            : "Suas chaves foram recusadas. Confira as chaves na aba Chaves e tente de novo.");
          err.code = "all_keys_exhausted"; err.cause = e;
          throw err;
        }
      }
    }
    throw lastErr;
  }

  window.RaelvidKeys = { classify, refreshDay, available, mark, countUse, move, mask, rotate, hoje };
})();
