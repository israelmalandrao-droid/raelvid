// Limites de modelo da RAELVID — lógica pura (testável), espelho de
// src/clod.mjs. A tela usa isto para nunca deixar escolher uma combinação
// de formato/qualidade/duração que o modelo recusa (v0.2.3).
(function () {
  // Limits do modelo padrão (Wan 2.2) se o catálogo não carregar:
  // só 16:9, tamanho único 1280x704, clipes de 1–5s.
  const DEFAULT_MODEL = {
    id: "clod/wan2p2-ti2v-5b", name: "Wan 2.2 (padrão)",
    durations: [1, 2, 3, 4, 5], sizes: ["1280x704"], aspects: ["16:9"],
    resolutions: ["720p"], startFrame: true,
    limits: { durations: [1, 2, 3, 4, 5], sizes: ["1280x704"], aspects: ["16:9"], startFrame: true },
  };

  function aspectOfSize(size) {
    const m = String(size).match(/^(\d+)x(\d+)$/);
    if (!m) return null;
    const ratio = Number(m[1]) / Number(m[2]);
    const known = [["16:9", 16 / 9], ["9:16", 9 / 16], ["1:1", 1], ["4:3", 4 / 3], ["3:4", 3 / 4], ["21:9", 21 / 9]];
    const hit = known.find(([, r]) => Math.abs(ratio - r) < 0.06);
    return hit ? hit[0] : null;
  }

  function normalize(model) {
    const lim = model?.limits || model || {};
    const durations = (lim.durations || lim.video_durations || []).filter((d) => d > 0);
    const sizes = (lim.sizes || lim.video_sizes || []).filter((x) => /^\d+x\d+$/.test(x));
    let aspects = lim.aspects || lim.video_aspect_ratios || [];
    if (!aspects.length && sizes.length) aspects = [...new Set(sizes.map(aspectOfSize).filter(Boolean))];
    const resolutions = model?.resolutions?.length ? model.resolutions
      : [...new Set(sizes.map((s) => {
          const h = Number(s.split("x")[1]);
          return h <= 540 ? "480p" : h <= 800 ? "720p" : h <= 1200 ? "1080p" : h <= 1600 ? "2k" : "4k";
        }))];
    return { durations, sizes, aspects, resolutions };
  }

  const resolutionTarget = (r) =>
    ({ "480p": 480, "540p": 540, "720p": 720, "1080p": 1080, "2k": 1440, "4k": 2160 })[String(r || "").toLowerCase()] || 720;

  function sizeForChoice(sizes, aspect, resolution) {
    if (!sizes?.length) return null;
    const target = resolutionTarget(resolution);
    const height = (s) => Number(s.split("x")[1]);
    const matching = sizes.filter((s) => aspectOfSize(s) === aspect);
    const pool = matching.length ? matching : sizes;
    return [...pool].sort((a, b) => Math.abs(height(a) - target) - Math.abs(height(b) - target))[0];
  }

  // Ajusta a escolha do usuário aos limits do modelo, com avisos em pt-BR.
  function adjustChoice(model, { aspect = "9:16", resolution = "", seconds = 5 } = {}) {
    const limits = normalize(model);
    const adjustments = [];
    let chosenAspect = aspect;
    if (limits.aspects.length && !limits.aspects.includes(aspect)) {
      chosenAspect = limits.aspects.includes("16:9") ? "16:9" : limits.aspects[0];
      adjustments.push(`Esse modelo só faz ${limits.aspects.join(", ")}; ajustei o formato para ${chosenAspect} pra você.`);
    }
    let chosenResolution = resolution;
    if (limits.resolutions.length && resolution && !limits.resolutions.includes(resolution)) {
      chosenResolution = limits.resolutions.includes("720p") ? "720p" : limits.resolutions[0];
      adjustments.push(`Esse modelo gera em ${limits.sizes.join(", ") || chosenResolution}; ajustei a qualidade pra você.`);
    }
    const size = sizeForChoice(limits.sizes, chosenAspect, chosenResolution || resolution);
    const maxSecondsPerClip = limits.durations.length ? Math.max(...limits.durations) : 20;
    if (seconds > maxSecondsPerClip)
      adjustments.push(`Esse modelo faz clipes de até ${maxSecondsPerClip}s; vou gerar em partes e juntar num vídeo de ${seconds}s.`);
    return {
      aspect: chosenAspect, resolution: chosenResolution, size,
      maxSecondsPerClip, durations: limits.durations, sizes: limits.sizes,
      aspects: limits.aspects, resolutions: limits.resolutions, adjustments,
    };
  }

  // Parte a duração total em clipes aceitos pelo modelo (10s no Wan = 5+5).
  function planChunks(total, durations) {
    const secs = Math.max(1, Math.min(20, Math.round(Number(total) || 5)));
    const allowed = [...new Set((durations || []).filter((d) => d > 0))].sort((a, b) => b - a);
    if (!allowed.length) {
      const chunks = []; let rest = secs;
      while (rest > 0) { const part = Math.min(5, rest); chunks.push(part); rest -= part; }
      return chunks;
    }
    if (allowed.includes(secs)) return [secs];
    const chunks = []; let rest = secs;
    while (rest > 0 && chunks.length <= 10) {
      const part = allowed.find((d) => d <= rest) || Math.min(...allowed);
      chunks.push(part); rest -= part;
    }
    return chunks;
  }

  window.RaelvidModelos = { DEFAULT_MODEL, aspectOfSize, normalize, sizeForChoice, adjustChoice, planChunks };
})();
