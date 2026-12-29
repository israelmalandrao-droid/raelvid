const $ = (s) => document.querySelector(s);
const LS_KEY = "raelvid_chave", LS_CHAVES = "raelvid_chaves", LS_GALERIA = "raelvid_videos", LS_CHAT = "raelvid_chat";
let modo = "texto", fotoData = null, historico = [], gerando = false;

/* chaves (várias, com rodízio automático) */
let chaves = [];
try { chaves = JSON.parse(localStorage.getItem(LS_CHAVES) || "[]"); } catch { chaves = []; }
if (!chaves.length && localStorage.getItem(LS_KEY)) {
  chaves = [{ id: crypto.randomUUID(), apelido: "Minha chave CLōD", provedor: "clod",
    chave: localStorage.getItem(LS_KEY), estado: "ativa", usadosHoje: 0, dia: window.RaelvidKeys.hoje(), ultimaUsada: null }];
  localStorage.removeItem(LS_KEY);
}
chaves = window.RaelvidKeys.refreshDay(chaves);
function salvarChaves(novas) { if (novas) chaves = novas; localStorage.setItem(LS_CHAVES, JSON.stringify(chaves)); desenharChaves(); }
const temChave = () => chaves.some((k) => k.estado === "ativa");
const nomeChave = (k) => k.apelido || (k.provedor === "clod" ? "CLōD" : "Pollinations");
function avisoTroca(de, para, motivo) {
  msg(motivo === "quota"
    ? `Limite de hoje da chave “${nomeChave(de)}” acabou — usando a chave “${nomeChave(para)}” automaticamente.`
    : `A chave “${nomeChave(de)}” foi recusada (confira ela na aba Chaves) — usando a chave “${nomeChave(para)}”.`);
}
function rodiziar(attempt, opts = {}) {
  return window.RaelvidKeys.rotate(chaves, attempt, {
    ...opts, onSwitch: avisoTroca, onKeysChange: (novas) => salvarChaves(novas),
  }).then(({ result }) => result);
}
function api(path, opts = {}, chaveValor = "") {
  return fetch(path, {
    ...opts,
    headers: { "Content-Type": "application/json", "x-raelvid-key": chaveValor, ...(opts.headers || {}) },
  }).then(async (r) => {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || "Algo deu errado. Tente de novo."); e.status = r.status; e.code = data.code || ""; throw e; }
    return data;
  }).catch((e) => {
    if (e instanceof TypeError) throw new Error("Sem internet ou o site ainda está acordando. Aguarde um pouco e tente de novo — seu comando continua aqui.");
    throw e;
  });
}

/* navegação */
document.querySelectorAll(".nav-inferior button").forEach((b) => b.onclick = () => mostrarTela(b.dataset.tela));
$("#btnChaveTopo").onclick = () => mostrarTela("chave");
function mostrarTela(nome) {
  document.querySelectorAll(".tela").forEach((t) => t.classList.toggle("ativa", t.id === "tela-" + nome));
  document.querySelectorAll(".nav-inferior button").forEach((b) => b.classList.toggle("ativo", b.dataset.tela === nome));
  if (nome === "videos") desenharGaleria();
  window.scrollTo({ top: 0 });
}

/* conversa */
function msg(texto, tipo = "ia") {
  const div = document.createElement("div");
  div.className = "msg " + tipo; div.textContent = texto;
  $("#conversa").appendChild(div); div.scrollIntoView({ behavior: "smooth", block: "end" });
  return div;
}
function salvarChat() { localStorage.setItem(LS_CHAT, JSON.stringify(historico.slice(-20))); }
try { historico = JSON.parse(localStorage.getItem(LS_CHAT) || "[]"); } catch { historico = []; }
if (!historico.length) {
  msg("Oi! Eu sou a RAELVID 🎬 Descreva o vídeo que você quer (até 20 segundos), ou mande uma foto pra eu animar. Se quiser, converso com você antes pra deixar a ideia mais bonita.");
  if (!temChave()) msg("Primeiro passo: cadastre sua chave grátis (3 vídeos por dia, sem cartão) na aba 🔑 Chaves. Pode cadastrar várias: quando uma acabar o limite, eu passo pra próxima sozinha.");
} else historico.forEach((m) => msg(m.content, m.role === "user" ? "eu" : "ia"));

/* modo texto/foto */
document.querySelectorAll(".modo").forEach((b) => b.onclick = () => {
  modo = b.dataset.modo;
  document.querySelectorAll(".modo").forEach((x) => x.classList.toggle("ativo", x === b));
  $("#caixaFoto").classList.toggle("escondido", modo !== "foto");
});
$("#inputFoto").onchange = (e) => {
  const file = e.target.files[0]; if (!file) return;
  if (file.size > 6 * 1024 * 1024) return msg("Essa foto é grande demais (máximo 6 MB). Escolha outra.", "erro");
  const reader = new FileReader();
  reader.onload = () => {
    fotoData = reader.result;
    $("#previaFoto").src = fotoData; $("#previaFoto").classList.remove("escondido");
    $("#btnRemoverFoto").classList.remove("escondido");
  };
  reader.readAsDataURL(file);
};
$("#btnRemoverFoto").onclick = () => {
  fotoData = null; $("#inputFoto").value = "";
  $("#previaFoto").classList.add("escondido"); $("#btnRemoverFoto").classList.add("escondido");
};

/* modelos */
api("/api/models").then(({ video, edit, defaultModel }) => {
  const sel = $("#selModelo");
  const lista = video && video.length ? video : [{ id: defaultModel, name: "Wan 2.2 (padrão)" }];
  sel.innerHTML = lista.map((m) => `<option value="${m.id}">${m.name}${m.free ? " · grátis" : ""}</option>`).join("");
  if (lista.some((m) => m.id === defaultModel)) sel.value = defaultModel;
  const selEd = $("#selModeloEdicao");
  selEd.innerHTML = edit && edit.length
    ? edit.map((m) => `<option value="${m.id}">${m.name}</option>`).join("")
    : `<option value="">Nenhum modelo de edição por IA agora — use a edição local</option>`;
}).catch(() => { $("#selModeloEdicao").innerHTML = `<option value="">Não consegui carregar os modelos de edição</option>`; });

/* conversar / melhorar prompt */
$("#btnConversar").onclick = async () => {
  const texto = $("#campoTexto").value.trim();
  if (!texto) return msg("Escreva sua ideia primeiro, aí eu ajudo a melhorar.", "erro");
  if (!temChave()) { mostrarTela("chave"); return msg("Pra conversar com a IA, cadastre uma chave grátis aqui 👇", "erro"); }
  msg(texto, "eu"); historico.push({ role: "user", content: texto }); salvarChat();
  const pensando = msg("Pensando…");
  try {
    const system = { role: "system", content: "Você é a RAELVID, assistente brasileira de vídeos curtos. Converse em pt-BR simples e curto. Quando o usuário descrever um vídeo, responda com uma versão melhorada do comando (detalhes de cena, luz, câmera, movimento), pronta para gerar, e pergunte se quer gerar. Não invente que o vídeo já foi gerado." };
    const { text } = await rodiziar((k) => api("/api/chat", { method: "POST", body: JSON.stringify({ messages: [system, ...historico.slice(-10)] }) }, k.chave), { provider: "clod" });
    pensando.textContent = text;
    historico.push({ role: "assistant", content: text }); salvarChat();
    const btn = document.createElement("button");
    btn.className = "btn-principal"; btn.textContent = "🎬 Usar essa ideia e gerar";
    btn.onclick = () => { $("#campoTexto").value = text.slice(0, 1500); gerar(); };
    pensando.appendChild(document.createElement("br")); pensando.appendChild(btn);
  } catch (e) { pensando.className = "msg erro"; pensando.textContent = e.message; }
};

/* gerar vídeo */
$("#formChat").onsubmit = (e) => { e.preventDefault(); gerar(); };

async function gerar() {
  if (gerando) return;
  const prompt = $("#campoTexto").value.trim();
  if (!prompt) return msg("Descreva o vídeo primeiro.", "erro");
  if (modo === "foto" && !fotoData) return msg("Escolha uma foto primeiro, ou volte pro modo Texto.", "erro");
  if (!temChave()) { mostrarTela("chave"); return msg("Cadastre uma chave grátis aqui pra gerar 👇", "erro"); }
  gerando = true; $("#btnGerar").disabled = true;
  msg((modo === "foto" ? "🖼️ Animar minha foto: " : "🎬 ") + prompt, "eu");
  const seconds = Number($("#selDuracao").value);
  const base = {
    model: $("#selModelo").value, prompt, aspect_ratio: $("#selFormato").value,
    resolution: $("#selQualidade").value || undefined,
    image: modo === "foto" ? fotoData : undefined,
  };
  try {
    let partes;
    try {
      partes = [await gerarParte({ ...base, seconds }, `Gerando seu vídeo de ${seconds}s… pode levar alguns minutos.`)];
    } catch (e) {
      // Modelo gratuito pode limitar a duração por clipe: gera em partes de 5s e junta.
      if (seconds > 5 && /dura|seconds|invalid|valor/i.test(e.message)) {
        const chunks = window.RaelvidEditor.pure.planChunks(seconds, 5);
        msg(`Esse modelo faz clipes de até 5s, então vou gerar em ${chunks.length} partes e juntar num vídeo de ${seconds}s. Cada parte conta nos 3 vídeos grátis do dia.`);
        partes = [];
        for (let i = 0; i < chunks.length; i++)
          partes.push(await gerarParte({ ...base, seconds: chunks[i], prompt: `${prompt} (parte ${i + 1} de ${chunks.length}, continuação da mesma cena)` }, `Gerando parte ${i + 1} de ${chunks.length}…`));
      } else throw e;
    }
    if (partes.length === 1) mostrarVideo(partes[0], prompt, seconds);
    else await juntarPartes(partes, prompt, seconds);
  } catch (e) {
    const div = msg(e.message, "erro");
    const btn = document.createElement("button");
    btn.className = "btn-secundario"; btn.textContent = "↻ Tentar de novo";
    btn.onclick = gerar; div.appendChild(document.createElement("br")); div.appendChild(btn);
  } finally { gerando = false; $("#btnGerar").disabled = false; }
}

async function gerarParte(payload, aviso) {
  const div = msg(aviso);
  const barra = document.createElement("div"); barra.className = "barra"; barra.innerHTML = "<i></i>";
  div.appendChild(barra);
  const status = document.createElement("div"); div.appendChild(status);
  try {
    const job = await rodiziar(async (k) => {
      if (k.provedor === "pollinations") {
        status.textContent = `Gerando na Pollinations (chave “${nomeChave(k)}”)… pode levar alguns minutos.`;
        const r = await fetch("/api/pollinations/video", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-raelvid-key": k.chave },
          body: JSON.stringify({ prompt: payload.prompt, seconds: payload.seconds, aspect_ratio: payload.aspect_ratio }),
        });
        if (!r.ok) {
          const data = await r.json().catch(() => ({}));
          const e = new Error(data.error || "Algo deu errado. Tente de novo.");
          e.status = r.status; e.code = data.code || ""; throw e;
        }
        const blob = await r.blob();
        return { id: "pollinations-" + Date.now(), seconds: payload.seconds, download_url: URL.createObjectURL(blob), local: true };
      }
      const criado = await api("/api/videos", {
        method: "POST",
        body: JSON.stringify({ ...payload, idempotencyKey: crypto.randomUUID() }),
      }, k.chave);
      const inicio = Date.now();
      while (true) {
        const atual = await api(`/api/videos/${encodeURIComponent(criado.id)}`, {}, k.chave);
        const seg = Math.round((Date.now() - inicio) / 1000);
        if (atual.status === "completed") return atual;
        if (atual.status === "failed" || atual.status === "cancelled")
          throw new Error(atual.error?.message ? "A geração falhou: " + atual.error.message : "A geração falhou. Tente de novo ou troque o modelo.");
        status.textContent = (atual.status === "queued" ? "Na fila…" : "Gerando…") + ` ${seg}s` + (atual.progress ? ` · ${atual.progress}%` : "");
        if (Date.now() - inicio > 15 * 60_000) throw new Error("Demorou demais e eu parei de esperar. O vídeo pode ainda ficar pronto na CLōD; tente gerar de novo.");
        await new Promise((r) => setTimeout(r, 4000));
      }
    }, { filter: (k) => modo !== "foto" || k.provedor === "clod" });
    div.remove();
    return job;
  } catch (e) { div.remove(); throw e; }
}

function mostrarVideo(job, prompt, seconds) {
  const div = msg(`Pronto! 🎉 Vídeo de ${job.seconds || seconds}s gerado. Baixe logo: o link vale 24 horas.`);
  const video = document.createElement("video");
  video.controls = true; video.playsInline = true;
  video.src = job.download_url || "";
  div.appendChild(video);
  const a = document.createElement("a");
  a.className = "btn-baixar"; a.textContent = "⬇️ Baixar vídeo";
  a.href = job.download_url || "#"; a.download = "raelvid.mp4"; a.target = "_blank"; a.rel = "noopener";
  div.appendChild(a);
  salvarNaGaleria({ id: job.id, prompt, seconds: job.seconds || seconds, download_url: job.local ? "" : (job.download_url || ""), data: new Date().toISOString() });
}

async function juntarPartes(partes, prompt, seconds) {
  const div = msg(`Partes prontas! Juntando num vídeo só de ${seconds}s no seu aparelho…`);
  try {
    const videos = await Promise.all(partes.map((p) => carregarVideo(p.download_url)));
    const { blob, ext } = await window.RaelvidEditor.exportVideos(videos, { aspect: $("#selFormato").value },
      (i, total) => div.textContent = `Juntando parte ${i} de ${total}… (em tempo real)`);
    div.textContent = `Pronto! 🎉 Vídeo de ${seconds}s juntado.`;
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video"); video.controls = true; video.playsInline = true; video.src = url;
    div.appendChild(video);
    const a = document.createElement("a");
    a.className = "btn-baixar"; a.textContent = "⬇️ Baixar vídeo completo"; a.href = url; a.download = "raelvid." + ext;
    div.appendChild(a);
  } catch {
    div.textContent = "Não consegui juntar no seu navegador, mas as partes estão aqui:";
    partes.forEach((p, i) => mostrarVideo(p, `${prompt} (parte ${i + 1})`, p.seconds));
  }
  partes.forEach((p, i) => salvarNaGaleria({ id: p.id, prompt: `${prompt} (parte ${i + 1}/${partes.length})`, seconds: p.seconds, download_url: p.download_url || "", data: new Date().toISOString() }));
}
function carregarVideo(src) {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous"; v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = src;
    v.onloadedmetadata = () => resolve(v); v.onerror = reject;
    setTimeout(() => reject(new Error("tempo esgotado")), 60000);
  });
}

/* galeria */
function galeria() { try { return JSON.parse(localStorage.getItem(LS_GALERIA) || "[]"); } catch { return []; } }
function salvarNaGaleria(item) {
  const lista = [item, ...galeria().filter((x) => x.id !== item.id)].slice(0, 50);
  localStorage.setItem(LS_GALERIA, JSON.stringify(lista));
}
function desenharGaleria() {
  const box = $("#galeria"); const lista = galeria();
  box.innerHTML = lista.length ? "" : "<p class='dica'>Nenhum vídeo ainda. Gere o primeiro na aba Criar 🎬</p>";
  lista.forEach((item) => {
    const card = document.createElement("div"); card.className = "cartao-video";
    const titulo = document.createElement("p");
    titulo.textContent = `${item.prompt} · ${item.seconds || "?"}s · ${new Date(item.data).toLocaleString("pt-BR")}`;
    card.appendChild(titulo);
    if (item.download_url) {
      const v = document.createElement("video"); v.controls = true; v.playsInline = true; v.src = item.download_url; card.appendChild(v);
      const a = document.createElement("a"); a.className = "btn-baixar"; a.textContent = "⬇️ Baixar";
      a.href = item.download_url; a.download = "raelvid.mp4"; a.target = "_blank"; a.rel = "noopener"; card.appendChild(a);
    }
    const del = document.createElement("button"); del.className = "btn-mini"; del.textContent = "Excluir da lista";
    del.onclick = () => { localStorage.setItem(LS_GALERIA, JSON.stringify(galeria().filter((x) => x.id !== item.id))); desenharGaleria(); };
    card.appendChild(del); box.appendChild(card);
  });
}

/* tela de chaves */
const DICAS_PROVEDOR = {
  clod: 'Pegue em <a href="https://app.clod.io" target="_blank" rel="noopener">app.clod.io</a> → API keys. Grátis, sem cartão: 3 vídeos/dia por conta. Texto→vídeo, foto→vídeo e edição por IA.',
  pollinations: 'Pegue em <a href="https://enter.pollinations.ai" target="_blank" rel="noopener">enter.pollinations.ai</a>. Usa créditos Pollen (Quest grátis). Só texto→vídeo.',
};
function atualizarDicaProvedor() { $("#dicaProvedor").innerHTML = DICAS_PROVEDOR[$("#novaProvedor").value]; }
$("#novaProvedor").onchange = atualizarDicaProvedor; atualizarDicaProvedor();

function desenharChaves() {
  const box = $("#listaChaves"); if (!box) return;
  chaves = window.RaelvidKeys.refreshDay(chaves);
  box.innerHTML = chaves.length ? "" : "<p class='dica'>Nenhuma chave ainda. Adicione a primeira aqui embaixo 👇</p>";
  const rotulo = { ativa: "✅ ativa", esgotada: "⏳ limite de hoje acabou", invalida: "❌ recusada — confira a chave" };
  chaves.forEach((k, i) => {
    const card = document.createElement("div"); card.className = "cartao-video";
    const titulo = document.createElement("p");
    titulo.textContent = `${i + 1}. ${nomeChave(k)} · ${k.provedor === "clod" ? "CLōD" : "Pollinations"} · ${window.RaelvidKeys.mask(k.chave)}`;
    const info = document.createElement("p"); info.className = "dica";
    info.textContent = `${rotulo[k.estado] || k.estado} · vídeos hoje: ${k.usadosHoje || 0}` +
      (k.ultimaUsada ? ` · última usada ${new Date(k.ultimaUsada).toLocaleString("pt-BR")}` : " · ainda não usada");
    card.append(titulo, info);
    const botoes = document.createElement("div"); botoes.className = "composer-botoes";
    const mk = (txt, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn-mini"; b.textContent = txt; b.onclick = fn; return b; };
    botoes.append(
      mk("↑ prioridade", () => salvarChaves(window.RaelvidKeys.move(chaves, k.id, -1))),
      mk("↓", () => salvarChaves(window.RaelvidKeys.move(chaves, k.id, 1))),
      mk("Testar", async () => {
        info.textContent = "Testando…";
        try {
          await api("/api/key/test", { method: "POST", body: JSON.stringify({ provider: k.provedor }) }, k.chave);
          salvarChaves(window.RaelvidKeys.mark(chaves, k.id, "ativa"));
          $("#statusChave").textContent = `✅ Chave “${nomeChave(k)}” funcionando.`;
        } catch (e) {
          if (window.RaelvidKeys.classify(e.status, e.code) === "invalid")
            salvarChaves(window.RaelvidKeys.mark(chaves, k.id, "invalida"));
          $("#statusChave").textContent = "❌ " + e.message;
        }
      }),
      mk("Editar apelido", () => {
        const novo = prompt("Novo apelido:", k.apelido || "");
        if (novo !== null) salvarChaves(chaves.map((x) => x.id === k.id ? { ...x, apelido: novo.trim() } : x));
      }),
      mk("Remover", () => salvarChaves(chaves.filter((x) => x.id !== k.id))),
    );
    card.appendChild(botoes); box.appendChild(card);
  });
}
desenharChaves();

$("#btnAdicionarChave").onclick = async () => {
  const valor = $("#novaChave").value.trim();
  const provedor = $("#novaProvedor").value;
  if (!valor) return $("#statusChave").textContent = "Cole a chave primeiro.";
  if (chaves.some((k) => k.chave === valor)) return $("#statusChave").textContent = "Essa chave já está cadastrada.";
  $("#statusChave").textContent = "Testando a chave…";
  try {
    await api("/api/key/test", { method: "POST", body: JSON.stringify({ provider: provedor }) }, valor);
    const apelido = $("#novaApelido").value.trim() || `Chave ${chaves.length + 1}`;
    salvarChaves([...chaves, { id: crypto.randomUUID(), apelido, provedor, chave: valor,
      estado: "ativa", usadosHoje: 0, dia: window.RaelvidKeys.hoje(), ultimaUsada: null }]);
    $("#novaChave").value = ""; $("#novaApelido").value = "";
    $("#statusChave").textContent = `✅ Chave “${apelido}” salva e funcionando. Ela entra no rodízio automaticamente.`;
    msg(`Chave “${apelido}” cadastrada ✅ Agora descreva seu vídeo e toque em Gerar.`);
  } catch (e) { $("#statusChave").textContent = "❌ " + e.message; }
};

/* editar */
let videoArquivo = null, videoDataUrl = null;
$("#inputVideo").onchange = (e) => {
  const file = e.target.files[0]; if (!file) return;
  videoArquivo = file;
  const previa = $("#previaVideo");
  previa.src = URL.createObjectURL(file); previa.classList.remove("escondido");
  $("#editorLocal").classList.remove("escondido");
  const reader = new FileReader(); reader.onload = () => videoDataUrl = reader.result; reader.readAsDataURL(file);
};
$("#btnExportar").onclick = async () => {
  const previa = $("#previaVideo");
  if (!videoArquivo) return;
  $("#btnExportar").disabled = true;
  $("#edStatus").textContent = "Exportando no seu aparelho, em tempo real… não feche a tela.";
  try {
    const { blob, ext } = await window.RaelvidEditor.exportVideos([previa], {
      aspect: $("#edFormato").value, filter: $("#edFiltro").value, text: $("#edTexto").value.trim(),
      trimStart: Number($("#corteInicio").value), trimEnd: Number($("#corteFim").value),
    }, (i, total, atual, dur) => $("#edStatus").textContent = `Exportando… ${Math.round(atual)}s de ${Math.round(dur)}s`);
    const url = URL.createObjectURL(blob);
    $("#edResultado").innerHTML = "";
    const v = document.createElement("video"); v.controls = true; v.playsInline = true; v.src = url; v.className = "previa-video";
    const a = document.createElement("a"); a.className = "btn-baixar"; a.textContent = "⬇️ Baixar editado"; a.href = url; a.download = "raelvid-editado." + ext;
    $("#edResultado").append(v, a);
    $("#edStatus").textContent = "Pronto! 🎉";
  } catch (e) { $("#edStatus").textContent = "❌ " + e.message; }
  $("#btnExportar").disabled = false;
};
$("#btnEditarIA").onclick = async () => {
  const modelo = $("#selModeloEdicao").value;
  const prompt = $("#edPromptIA").value.trim();
  const box = $("#edIaResultado");
  if (!temChave()) { mostrarTela("chave"); return; }
  if (!modelo) return box.textContent = "Nenhum modelo de edição por IA disponível agora. A edição local acima funciona sem limite.";
  if (!prompt || !videoDataUrl) return box.textContent = "Escolha o vídeo e escreva o que mudar.";
  box.textContent = "Enviando pra IA editar… pode levar alguns minutos.";
  try {
    const atual = await rodiziar(async (k) => {
      const job = await api("/api/video-edits", { method: "POST", body: JSON.stringify({ model: modelo, video: videoDataUrl, prompt, idempotencyKey: crypto.randomUUID() }) }, k.chave);
      while (true) {
        const st = await api(`/api/videos/${encodeURIComponent(job.id)}`, {}, k.chave);
        if (st.status === "completed") return st;
        if (st.status === "failed") throw new Error("A edição por IA falhou. Tente de novo ou use a edição local.");
        box.textContent = st.status === "queued" ? "Na fila…" : "Editando com IA…";
        await new Promise((r) => setTimeout(r, 4000));
      }
    }, { provider: "clod" });
    box.innerHTML = "";
    const v = document.createElement("video"); v.controls = true; v.playsInline = true; v.src = atual.download_url; v.className = "previa-video";
    const a = document.createElement("a"); a.className = "btn-baixar"; a.textContent = "⬇️ Baixar"; a.href = atual.download_url; a.download = "raelvid.mp4";
    box.append(v, a);
    salvarNaGaleria({ id: atual.id, prompt: "Edição IA: " + prompt, seconds: atual.seconds, download_url: atual.download_url || "", data: new Date().toISOString() });
  } catch (e) { box.textContent = "❌ " + e.message; }
};
