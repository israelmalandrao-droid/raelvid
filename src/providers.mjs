// Camada única de provedores da RAELVID (Gerenciador de APIs).
// Para adicionar um provedor novo: crie o cliente em src/, registre aqui com a
// mesma interface (testKey, listModels, createVideo, getVideo) e adicione a
// ficha no catálogo com fonte oficial. Nada mais precisa mudar.
//
// Catálogo verificado em sites/documentações OFICIAIS em 2026-12-29.
// Só entra provedor confirmado; candidato sem confirmação fica fora.
import { createClodClient, buildVideoPayload, pickVideoModels, DEFAULT_VIDEO_MODEL } from "./clod.mjs";
import { createPollinationsClient, DEFAULT_POLLINATIONS_MODEL } from "./pollinations.mjs";
import { createAgnesClient, buildAgnesPayload, AGNES_MODEL } from "./agnes.mjs";
import { createMagicHourClient, buildMagicHourPayload, MAGICHOUR_MODEL } from "./magichour.mjs";
import { normalizeKey } from "./keyutil.mjs";

export const CATALOG_VERIFIED_AT = "2026-12-29";

export const PROVIDER_CATALOG = [
  {
    id: "clod", name: "CLōD", confirmed: true,
    signupUrl: "https://app.clod.io/user/api-keys",
    keyInstructions: "Link direto: app.clod.io/user/api-keys → Generate Key → preset API ou Full (NÃO Read-only/Billing) → não coloque budget zero → copie a chave inteira na hora em que ela aparece (depois ela fica escondida com ••• e não dá para copiar).",
    docsUrl: "https://api.clod.io/llms.txt",
    freeTier: "3 vídeos grátis por dia por conta, 5 imagens/dia e modelos de texto grátis (50 pedidos/dia). Sem cartão.",
    afterFree: "Depois da cota, créditos pré-pagos a partir de US$ 5 (sem assinatura). No limite, retorna erro — nunca cobra sozinho.",
    limits: "Renova à meia-noite UTC. Vídeo em partes consome 1 do limite por parte. Link de download vale 24h.",
    models: ["Wan 2.2 e outros 29 modelos de vídeo do catálogo ao vivo", "Modelos de edição por IA", "Texto grátis para o chat"],
    capabilities: { textToVideo: true, imageToVideo: true, videoEdit: true, chat: true, async: true },
    defaultModel: DEFAULT_VIDEO_MODEL, maxSecondsPerClip: 20,
  },
  {
    id: "agnes", name: "Agnes AI", confirmed: true,
    signupUrl: "https://platform.agnes-ai.com",
    docsUrl: "https://www.agnes-ai.com/en/docs/agnes-video-25-flash",
    freeTier: "Agnes Video 2.5 Flash a US$ 0/segundo em promoção por tempo limitado (preço de tabela US$ 0,025/s em 720P). Chave gratuita no painel, sem cartão na documentação.",
    afterFree: "Quando a promoção acabar, vale o preço de tabela (US$ 0,025/s em 720P) ou planos pagos. A RAELVID avisa pelo erro do provedor e troca de chave.",
    limits: "Clipes de 4 a 12s em 720P por geração (a RAELVID junta partes para chegar a 20s). Limites de pedidos por minuto no plano grátis. Foto→vídeo exige URL pública da foto, então aqui é só texto→vídeo.",
    models: [AGNES_MODEL + " (720P, 4–12s)"],
    capabilities: { textToVideo: true, imageToVideo: false, videoEdit: false, chat: false, async: true },
    defaultModel: AGNES_MODEL, maxSecondsPerClip: 12,
  },
  {
    id: "magichour", name: "Magic Hour", confirmed: true,
    signupUrl: "https://magichour.ai",
    docsUrl: "https://docs.magichour.ai/tools/video/text-to-video",
    freeTier: "Conta grátis sem cartão com créditos no cadastro (quantidade não publicada oficialmente). No Free: LTX 2.5 em 480p; clipe de 5s sem áudio custa 120 créditos; duração até 10s.",
    afterFree: "Planos a partir de US$ 19/mês ou pacotes de créditos. Sem saldo, a geração é recusada e a RAELVID troca de chave.",
    limits: "Créditos do cadastro são uma cota inicial, não renovam todo dia. 480p no plano grátis.",
    models: [MAGICHOUR_MODEL + " (480p no grátis, até 10s)"],
    capabilities: { textToVideo: true, imageToVideo: false, videoEdit: false, chat: false, async: true },
    defaultModel: MAGICHOUR_MODEL, maxSecondsPerClip: 10,
  },
  {
    id: "pollinations", name: "Pollinations", confirmed: true,
    signupUrl: "https://enter.pollinations.ai",
    docsUrl: "https://gen.pollinations.ai/video/models",
    freeTier: "Chave gratuita sem cartão; geração consome créditos Pollen, que dá para ganhar grátis em missões (Quest) no painel.",
    afterFree: "Sem saldo Pollen, retorna erro de cota e a RAELVID troca de chave. Recarga é opcional e paga.",
    limits: "Só texto→vídeo nesta integração. O saldo depende das missões/créditos da conta.",
    models: [DEFAULT_POLLINATIONS_MODEL],
    capabilities: { textToVideo: true, imageToVideo: false, videoEdit: false, chat: false, async: false },
    defaultModel: DEFAULT_POLLINATIONS_MODEL, maxSecondsPerClip: 20,
  },
];

// Candidatos pesquisados e NÃO incluídos (sem API de vídeo gratuita oficial
// confirmada em 2026-12-29): Google Veo/Gemini API (vídeo pago, sem free tier),
// Runway, Kling, Pika, Luma, fal, Replicate (APIs pagas por uso).
export const NOT_CONFIRMED = ["google-veo", "runway", "kling", "pika", "luma", "fal", "replicate"];

export function catalogEntry(id) {
  return PROVIDER_CATALOG.find((p) => p.id === id) || null;
}

// Interface comum de provedor:
// { id, testKey(key), listModels(key), createVideo(key, req, idempotencyKey),
//   getVideo(key, jobId), chat?(key, messages), createVideoEdit?(...) }
// req = { prompt, seconds, aspect, resolution, image, model }
export function createProviders(fetchFn = fetch) {
  const clod = createClodClient(fetchFn);
  const pollinations = createPollinationsClient(fetchFn);
  const agnes = createAgnesClient(fetchFn);
  const magichour = createMagicHourClient(fetchFn);
  return {
    clod: {
      id: "clod",
      testKey: (key) => clod.testKey(key),
      listModels: async (key) => pickVideoModels(await clod.listModels(key)).video,
      createVideo: (key, req, idem) => clod.createVideo(key, buildVideoPayload(req), idem),
      getVideo: (key, id) => clod.getVideo(key, id),
      cancelVideo: (key, id) => clod.cancelVideo(key, id),
      videoContent: (key, id) => clod.videoContent(key, id),
      chat: (key, messages) => clod.chat(key, messages),
      createVideoEdit: (key, payload, idem) => clod.createVideoEdit(key, payload, idem),
    },
    agnes: {
      id: "agnes",
      testKey: (key) => agnes.testKey(key),
      listModels: (key) => agnes.listModels(key),
      createVideo: (key, req) => agnes.createVideo(key, buildAgnesPayload(req)),
      getVideo: (key, id) => agnes.getVideo(key, id),
    },
    magichour: {
      id: "magichour",
      testKey: (key) => magichour.testKey(key),
      listModels: (key) => magichour.listModels(key),
      createVideo: (key, req) => magichour.createVideo(key, buildMagicHourPayload(req)),
      getVideo: (key, id) => magichour.getVideo(key, id),
    },
    pollinations: {
      id: "pollinations",
      testKey: (key) => pollinations.testKey(key),
      listModels: async () => [{ id: DEFAULT_POLLINATIONS_MODEL, name: "Wan 2.2 Fast" }],
      // Síncrono: retorna a resposta MP4 (stream), tratada à parte no servidor.
      generateVideoStream: (key, req) => pollinations.generateVideo(key, req),
    },
  };
}

// Modo servidor OPCIONAL (desligado por padrão): chaves em variáveis de
// ambiente, só para uso privado. Num site público, qualquer visitante usaria
// a cota do dono — por isso o padrão é a chave ficar só no aparelho (BYOK).
// Ativar: RAELVID_SERVER_KEYS=1 e RAELVID_CLOD_KEYS=chave1,chave2 (idem
// RAELVID_AGNES_KEYS, RAELVID_MAGICHOUR_KEYS, RAELVID_POLLINATIONS_KEYS).
export function serverKeysFromEnv(env = process.env) {
  if (String(env.RAELVID_SERVER_KEYS || "") !== "1") return { enabled: false, keys: {} };
  const parse = (v) => String(v || "").split(",").map((s) => normalizeKey(s)).filter(Boolean);
  const keys = {
    clod: parse(env.RAELVID_CLOD_KEYS),
    agnes: parse(env.RAELVID_AGNES_KEYS),
    magichour: parse(env.RAELVID_MAGICHOUR_KEYS),
    pollinations: parse(env.RAELVID_POLLINATIONS_KEYS),
  };
  const enabled = Object.values(keys).some((list) => list.length);
  return { enabled, keys };
}

export function serverKeysStatus(env = process.env) {
  const { enabled, keys } = serverKeysFromEnv(env);
  const counts = {};
  for (const [id, list] of Object.entries(keys)) counts[id] = list.length;
  return { enabled, counts }; // nunca expõe as chaves
}
