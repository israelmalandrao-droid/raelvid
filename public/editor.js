// Edição local no navegador: cortar, formato, texto, filtro, juntar partes e exportar.
// Funções puras ficam em RaelvidEditor.pure para teste; a exportação usa Canvas + MediaRecorder.
(function () {
  function canvasSize(aspect, srcW, srcH) {
    const base = 720;
    if (aspect === "9:16") return { w: 720, h: 1280 };
    if (aspect === "16:9") return { w: 1280, h: 720 };
    if (aspect === "1:1") return { w: 960, h: 960 };
    const scale = Math.min(1, base / Math.max(srcW || base, 1));
    return { w: Math.round((srcW || base) * scale) || base, h: Math.round((srcH || base) * scale) || base };
  }
  function clampTrim(start, end, duration) {
    const s = Math.max(0, Math.min(Number(start) || 0, Math.max(0, duration - 0.1)));
    let e = Number(end) || 0;
    if (!e || e > duration) e = duration;
    if (e <= s) e = Math.min(duration, s + 0.5);
    return { start: s, end: e, length: e - s };
  }
  function pickMime(supported) {
    const candidates = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
    return candidates.find((m) => supported(m)) || "";
  }
  function planChunks(seconds, maxPerClip = 5) {
    const total = Math.max(1, Math.min(20, Math.round(Number(seconds) || 5)));
    const chunks = []; let rest = total;
    while (rest > 0) { const p = Math.min(maxPerClip, rest); chunks.push(p); rest -= p; }
    return chunks;
  }

  function drawCover(ctx, video, w, h, filter, text) {
    ctx.filter = filter || "none";
    const vw = video.videoWidth || w, vh = video.videoHeight || h;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale, dh = vh * scale;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.filter = "none";
    if (text) {
      ctx.font = `bold ${Math.round(w / 14)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.lineWidth = Math.max(4, w / 120); ctx.strokeStyle = "rgba(0,0,0,.75)";
      const y = h - Math.round(h / 12);
      ctx.strokeText(text, w / 2, y); ctx.fillStyle = "#fff"; ctx.fillText(text, w / 2, y);
    }
  }

  // Exporta um ou vários vídeos (partes) em sequência para um arquivo só.
  async function exportVideos(sources, opts, onProgress) {
    const { aspect = "9:16", filter = "none", text = "", trimStart = 0, trimEnd = 0 } = opts || {};
    const mime = pickMime((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error("Este navegador não suporta exportar vídeo. Tente no Chrome do celular.");
    const first = sources[0];
    const { w, h } = canvasSize(aspect, first.videoWidth, first.videoHeight);
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    const stream = canvas.captureStream(30);
    // Áudio do vídeo original, quando o navegador permitir.
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        const ac = new AC(); const dest = ac.createMediaStreamDestination();
        sources.forEach((v) => { try { ac.createMediaElementSource(v).connect(dest); } catch {} });
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } catch {}
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
    const parts = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise((r) => (rec.onstop = r));
    rec.start(250);
    for (let i = 0; i < sources.length; i++) {
      const video = sources[i];
      const single = sources.length === 1;
      const trim = clampTrim(single ? trimStart : 0, single ? trimEnd : 0, video.duration || 0);
      video.currentTime = trim.start;
      await new Promise((r) => { video.onseeked = r; setTimeout(r, 800); });
      await video.play().catch(() => {});
      await new Promise((resolve) => {
        const tick = () => {
          drawCover(ctx, video, w, h, filter, text);
          onProgress && onProgress(i + 1, sources.length, Math.max(0, video.currentTime - trim.start), trim.length);
          if (video.currentTime >= trim.end || video.ended) { video.pause(); resolve(); }
          else requestAnimationFrame(tick);
        };
        tick();
      });
    }
    rec.stop(); await done;
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    return { blob: new Blob(parts, { type: mime.split(";")[0] }), ext };
  }

  window.RaelvidEditor = { exportVideos, pure: { canvasSize, clampTrim, pickMime, planChunks } };
})();
