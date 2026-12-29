# RAELVID — relatório de construção (2026-12-29)

## Pedido
Site próprio (fora do Muse), nome RAELVID, IA acoplada à caixa de diálogo, gerador de vídeos até 20s por texto, foto→vídeo, editar vídeo, gratuito. Depois: várias chaves com passagem automática quando o limite de uma acaba.

## O que foi construído (v0.1.0, em ~/workspace/raelvid)
- Servidor Node sem dependências + `render.yaml` (Render free), mobile-first em pt-BR.
- Chat acoplado ao gerador: conversar/melhorar prompt (modelo de texto gratuito da CLōD), gerar com progresso (fila/gerando/pronto), player e baixar na conversa.
- Texto→vídeo e foto→vídeo via CLōD (`POST /v1/videos`, campo `image` para foto, polling `GET /v1/videos/{id}`, `download_url` assinado de 24h). Durações 5/10/15/20s, formatos 9:16/16:9/1:1, qualidade, seletor com os 29 modelos de vídeo do catálogo ao vivo.
- Se o modelo recusar a duração pedida, gera em partes de 5s e junta no aparelho (canvas + MediaRecorder), avisando que cada parte conta no limite do dia. Nunca finge duração.
- Editar: local no navegador (cortar, formato, texto, filtro, exportar WebM/MP4 conforme suporte) e por IA via `POST /v1/video-edits` com os modelos de edição do catálogo ao vivo (seedance-2-5-edit/extend etc.).
- **Várias chaves + rodízio**: tela Chaves (apelido, provedor, adicionar/testar/editar apelido/remover, prioridade ↑↓, estado, vídeos hoje, última usada, chave mascarada). Provedores confirmados na documentação pública: CLōD (app.clod.io) e Pollinations (enter.pollinations.ai, `GET gen.pollinations.ai/video/{prompt}` síncrono, teste em `/account/balance`). Limite/quota (429/402) marca a chave como esgotada hoje e continua na próxima sem pedir de novo, com aviso discreto na conversa; chave inválida (401) é marcada e pulada; todas esgotadas → erro claro em pt-BR. Foto→vídeo e edição por IA usam só chaves CLōD (Pollinations é só texto→vídeo aqui). Contador por chave zera no dia seguinte.
- Galeria Meus vídeos no aparelho; ajuda; erros em pt-BR com tentar de novo sem perder prompt/foto.
- Segurança: chaves só no aparelho, enviadas por pedido e nunca salvas/logadas no servidor; upstream fixo (anti-SSRF); limites de upload (foto 6 MB, vídeo p/ edição IA 8 MB); rate limit por IP.

## Verificação
- `npm test`: **18/18** com fakes (job/polling/download, foto→vídeo, partes de 20s, erro de chave, edição IA, catálogo, chat, editor local, rodízio limite→próxima, inválida pulada, todas esgotadas, Pollinations).
- Servidor local: `/api/health` ok; `/api/models` ao vivo retornou 29 modelos de vídeo + modelos de edição (campo `modality` do catálogo).
- Screenshots mobile (390×844) em `docs/tela-criar.png` e `docs/tela-chaves.png`, com chaves de exemplo mostrando estado esgotada/ativa e máscara.
- **Não testado com chave real** (nenhuma conta criada, nenhuma chave usada): a geração de verdade depende da chave gratuita do Israel.

## Limites reais do gratuito
- CLōD: 3 vídeos/dia por conta, sem cartão; renova à meia-noite UTC. Partes contam separadas. Pode pedir confirmação humana única na conta antes do uso grátis (a tela explica).
- Pollinations: consome créditos Pollen (Quest); sem saldo, retorna 402 e o rodízio pula para a próxima chave.
- Link de download do vídeo: 24h. Render free dorme (primeira abertura ~1 min). Exportação local em tempo real.

## Arquivos para upload no GitHub
Raiz: `package.json`, `render.yaml`, `.gitignore`, `README.md`, `RELATORIO.md`
`src/`: `server.mjs`, `clod.mjs`, `pollinations.mjs`
`public/`: `index.html`, `styles.css`, `app.js`, `editor.js`, `keys.js`
`test/`: `clod.test.mjs`, `editor.test.mjs`, `keys.test.mjs`
`docs/`: `tela-criar.png`, `tela-chaves.png`

Zip sem segredos/node_modules: `~/workspace/raelvid.zip`.
Não publicado ainda — próximo passo é o Israel confirmar para criar o repositório e publicar no Render free, depois cadastrar a(s) chave(s) dele e testar a primeira geração.

## v0.2.0 — Gerenciador de APIs inteligente (2026-12-29, não publicada)
Pedido do Israel: sistema que encontre provedores com API gratuita oficial, gerencie as chaves autorizadas dele e alterne automaticamente quando a cota acabar, sem inventar chaves/contas e sem burlar limites.

### Provedores confirmados em fontes oficiais (2026-12-29)
- **CLōD** (app.clod.io; doc api.clod.io/llms.txt): 3 vídeos/dia, 5 imagens/dia, texto grátis 50/dia, sem cartão; depois créditos a partir de US$ 5.
- **Agnes AI** (platform.agnes-ai.com; doc agnes-ai.com/en/docs/agnes-video-25-flash): agnes-video-2.5-flash 720P, 4–12s, US$ 0/s em promoção por tempo limitado (tabela US$ 0,025/s). Foto→vídeo exige URL pública, então aqui só texto→vídeo.
- **Magic Hour** (magichour.ai; doc docs.magichour.ai/tools/video/text-to-video): conta grátis sem cartão com créditos no cadastro (quantidade não publicada), LTX 2.5 480p no Free, até 10s, 5s = 120 créditos. Cota inicial, não renova diariamente.
- **Pollinations** (enter.pollinations.ai): chave grátis, créditos Pollen via missões Quest.
- Não incluídos (sem API de vídeo gratuita oficial): Google Veo/Gemini API, Runway, Kling, Pika, Luma, fal, Replicate.

### O que foi implementado
- **Gerenciador de APIs** (evolui a tela Chaves, dados da v0.1 migrados sem perda): cartões por provedor com "Pegar chave grátis", limites/modelos/preço após cota; adicionar chave com apelido, testar conexão real sem gastar vídeo (CLōD/Agnes via lista de modelos, Magic Hour via saldo, Pollinations via balance), estado válida/limite/indisponível/inválida/desativada, ativar/desativar, substituir, remover, prioridade, vídeos hoje, último uso/modelo e histórico de uso recente (sem segredos).
- **Rotação inteligente**: prioridade + saúde, Retry-After vira cooldown, circuit breaker em 5xx/rede com pausa crescente, limite de tentativas, mesma chave de idempotência em todas as tentativas (não duplica job/cobrança), erro comum não gasta outras chaves, mensagem clara com horário estimado de recuperação quando nenhuma chave está disponível.
- **Camada única de provedores** (`src/providers.mjs`): interface comum testar/modelos/gerar/status; CLōD, Agnes e Magic Hour geram pela rota unificada `/api/jobs`, Pollinations mantém a rota síncrona. Provedor novo entra sem reconstruir o programa.
- **Segurança das chaves**: padrão BYOK só no aparelho, explicado na tela (site público + chave no servidor = visitante queimando a cota dele). Modo servidor opcional via variáveis de ambiente (`RAELVID_SERVER_KEYS=1` + `RAELVID_*_KEYS`), desligado por padrão, com aviso de uso privado; status nunca expõe as chaves. Cadastro de conta/chave continua sendo ele, no site oficial — nada de contas em massa, e-mail temporário ou chave de terceiros.

### Verificação
- `npm test`: **27/27** (catálogo, teste de conexão dos 4 provedores, payload/job Agnes e Magic Hour, Retry-After/cooldown, circuit breaker, limite de tentativas, desativada, nenhuma disponível com dica, migração v0.1, uso sem segredo, modo servidor desligado por padrão + todos os testes da v0.1).
- Servidor local: `/api/health` v0.2.0, `/api/providers` com catálogo e modo servidor desligado, erro claro sem chave.
- Screenshot mobile do Gerenciador: `docs/tela-gerenciador.png` (+ `-2.png` com chaves de exemplo e uso recente).
- Geração real com Agnes/Magic Hour **não testada**: depende das chaves gratuitas do Israel.

### Arquivos alterados/novos na v0.2.0
Novos: `src/providers.mjs`, `src/agnes.mjs`, `src/magichour.mjs`, `test/manager.test.mjs`, `docs/tela-gerenciador.png`, `docs/tela-gerenciador-2.png`
Alterados: `package.json` (0.2.0), `src/server.mjs`, `src/clod.mjs`, `src/pollinations.mjs`, `public/index.html`, `public/app.js`, `public/keys.js`, `test/keys.test.mjs`, `README.md`, `RELATORIO.md`

## v0.2.1 — correção "chave não foi aceita" (2026-12-29, não publicada)
Relato do Israel: criou a chave CLōD, colou no site e foi recusada. Causas prováveis tratadas sem chave real:
- **Chave colada suja/mascarada**: nova normalização (`src/keyutil.mjs` + espelho em `public/keys.js`) remove espaços/quebras nas pontas, aspas e prefixo `Bearer ` ao adicionar, substituir, migrar chave já salva e em todo pedido (todos os provedores). Chave com •••/…/espaço interno/curta demais é recusada antes do teste com aviso: "parece que você copiou a chave escondida ou incompleta; gere outra e copie na hora em que ela aparece".
- **Teste de conexão CLōD autenticado**: antes era só `GET /models` (catálogo público sem chave — podia aprovar chave inválida e confundir). Agora: `GET /models` COM a chave (doc oficial: com chave lista o que ela pode usar; inválida = 401 `invalid_api_key` igual em toda rota /v1; headers `x-ratelimit-*-requests` só quando aceita) + `GET /videos/estimate` do modelo padrão (rota de geração que só precifica — não cria job nem cobra) para revelar `insufficient_scope`/`ip_not_allowed`/`model_not_allowed`. Budget zero e human check só surgem na geração e têm mensagem própria.
- **Erros específicos em pt-BR acionável** por código: `invalid_api_key`, `insufficient_scope` (recriar com preset API/Full), `budget_exceeded`/`apikey_budget_exceeded`/`project_budget_exceeded` (aumentar/remover budget), `human_check_required`, `free_allowance_unavailable`, `ip_not_allowed`, `model_not_allowed`; a tela mostra o código do provedor em letras pequenas, sem exibir a chave.
- **Gerenciador**: cartão CLōD com link direto https://app.clod.io/user/api-keys e instruções curtas (preset API/Full, sem budget zero, copiar na hora); botão "Pegar chave grátis" da CLōD aponta para o link direto.
- Verificação: `npm test` **34/34** (normalização Bearer/aspas/espaços, mascarada, teste autenticado com fakes, cada código, chave limpa nos outros provedores + testes anteriores). Geração real continua dependendo da chave dele.
- Arquivos alterados/novos: novos `src/keyutil.mjs`, `test/keyfix.test.mjs`; alterados `package.json` (0.2.1), `src/server.mjs`, `src/clod.mjs`, `src/providers.mjs`, `src/agnes.mjs`, `src/magichour.mjs`, `src/pollinations.mjs`, `public/app.js`, `public/keys.js`, `test/manager.test.mjs`, `README.md`, `RELATORIO.md`. Zip regenerado.

## v0.2.2 — correção urgente: chave JWT longa da CLōD (2026-12-29, não publicada)
Print do Israel na v0.2.1: "Isso que você colou é longo demais para ser uma chave." Causa: a chave real da CLōD é um JWT longo (começa com `eyJ`, três partes, centenas de caracteres) e a validação da v0.2.1 tinha teto de 300 caracteres.
- Limite máximo aceito aumentado para **2.000 caracteres** em `src/keyutil.mjs` (constante `MAX_KEY_LENGTH`) e no espelho `public/keys.js`. Demais proteções mantidas: chave mascarada (•••/…), espaço interno e curta demais continuam recusadas com o mesmo aviso acionável; acima de 2.000 continua `key_too_long`.
- Teste novo com JWT fictício longo no formato `eyJ...` de três partes (>300 e ≤2.000 chars), aceito no servidor e na tela (inclusive colado com `Bearer`/aspas), sem usar nenhuma chave real.
- Verificação: `npm test` **35/35**.
- Arquivos alterados: `package.json` (0.2.2), `src/server.mjs` (VERSION 0.2.2), `src/keyutil.mjs`, `public/keys.js`, `test/keyfix.test.mjs`, `README.md`, `RELATORIO.md`. Zip regenerado. Não publicada.

## v0.2.3 — correção "esse modelo não aceita esse formato" (2026-12-29, não publicada)
Print do Israel: chave aceita, mas gerar "um gato dançando" (10s) retornava "Esse modelo não aceita esse formato" em 9:16, 16:9 e 1:1. Causa confirmada no catálogo ao vivo da CLōD: o modelo padrão `clod/wan2p2-ti2v-5b` só aceita aspect **16:9**, tamanho único **1280x704** e durações **1–5s** — e a RAELVID enviava `aspect_ratio` + `resolution: "720p"` genéricos e 10s de uma vez, combinação que o modelo recusa (`invalid_aspect_ratio`/`invalid_resolution`) mesmo em 16:9.
- **`/api/models` expõe os limits** de cada modelo (`durations`, `sizes`, `aspects`, `resolutions`, `limits`), lidos do catálogo ao vivo.
- **Tela guiada pelo modelo** (`public/modelos.js`, lógica pura testável): Formato e Qualidade só mostram o que o modelo aceita; ao trocar de modelo, ajusta automaticamente com aviso ("Esse modelo só faz 16:9; ajustei o formato para 16:9 pra você") e nota fixa dos limits. Duração total continua 5/10/15/20s, gerada em partes pelos limits (10s no Wan = 5+5) sem gastar tentativa recusada.
- **Payload pelos limits** (`src/clod.mjs`): envia `size` válido do modelo (ex.: `1280x704`), omite `aspect_ratio`/`resolution` redundantes/conflitantes e trava os segundos de cada clipe no aceito. Servidor busca os limits do modelo escolhido no catálogo (cache 10 min); sem catálogo, o padrão usa os limits conhecidos.
- **Retry seguro único**: se mesmo assim vier `invalid_aspect_ratio`/`invalid_resolution`, tenta uma vez com a combinação segura (primeiro size válido, sem aspect/resolution, segundos no limite) antes de mostrar erro, avisando na conversa (`avisoAjuste`). A tentativa recusada não cria job nem cobra; a segunda usa idempotência derivada (`-seguro`) porque a CLōD responde 409 para a mesma `Idempotency-Key` com corpo diferente — continua um job só, sem duplicar cobrança.
- **Modelo padrão mantido (Wan 2.2)**: o catálogo ao vivo não marca nenhum modelo de vídeo como free nem confirma outro modelo (ex.: LTX 2.5, que aceita 9:16 e foto→vídeo) elegível ao free diário. Trocar o padrão sem essa confirmação poderia queimar saldo/cota do Israel; em vez disso a tela se ajusta ao Wan e libera 9:16 quando ele escolher um modelo que aceita.
- Verificação: `npm test` **42/42** (limits do Wan, payload sem campos inválidos nos 3 formatos, ajuste automático servidor+tela, partes 5+5/4×5, modelo 9:16 com size vertical, retry seguro único sem duplicar, sem retry em quota/já-seguro + testes anteriores). Servidor local: `/api/health` 0.2.3 e `/api/models` ao vivo com limits do padrão. Geração real continua dependendo da chave dele — reteste: mesmo pedido "gato dançando" 10s deve ajustar para 16:9, gerar 2 partes de 5s e juntar.
- Arquivos alterados/novos: novos `public/modelos.js`, `test/model-limits.test.mjs`; alterados `package.json` (0.2.3), `src/server.mjs`, `src/clod.mjs`, `src/providers.mjs`, `public/index.html`, `public/app.js`, `test/clod.test.mjs`, `README.md`, `RELATORIO.md`. Zip regenerado. Não publicada.
