# RAELVID 🎬

Gerador de vídeos com IA, gratuito e sem cartão, feito para celular. Roda como site próprio (fora do Muse), igual à RAEL.AI.

## O que faz
- **Texto → Vídeo** e **Foto → Vídeo** (a foto vira o primeiro quadro e a IA anima), até **20 segundos** (5/10/15/20s). Se o modelo gratuito fizer clipes curtos, gera em partes e junta num vídeo só.
- **Formato guiado pelo modelo (v0.2.3)**: a tela só oferece formato/qualidade que o modelo escolhido aceita (limits do catálogo ao vivo) e avisa quando ajusta sozinha. O modelo padrão (Wan 2.2) só faz **16:9 em 1280x704, clipes de até 5s** — vídeo de 10s sai em 2 partes de 5s juntadas. Modelos com 9:16 (ex.: LTX 2.5) liberam o formato celular. O padrão continua o Wan porque o catálogo não confirma outro modelo elegível ao free diário; trocar poderia queimar saldo.
- **Caixa de diálogo acoplada**: conversa com a IA para melhorar a ideia antes de gerar; o vídeo aparece na conversa com player e botão de baixar.
- **Editar vídeo**: edição local no aparelho (cortar, formato 9:16/16:9/1:1, texto na tela, filtro, exportar WebM/MP4) sem limite; e edição por IA quando há modelo de edição disponível na chave.
- **Gerenciador de APIs inteligente**: catálogo de provedores gratuitos confirmados em documentação oficial (CLōD, Agnes AI, Magic Hour, Pollinations) com limites, modelos e botão "Pegar chave grátis". Cadastre várias chaves, teste a conexão sem gastar vídeo, ative/desative/substitua/remova, mude a prioridade e veja estado, vídeos de hoje e uso recente. A rotação é automática: limite acabou ou provedor caiu, ela passa pra próxima chave sozinha (respeitando Retry-After e com pausa temporária em erro do provedor), sem duplicar geração.
- **Meus vídeos**: histórico no aparelho com prompt, data e baixar.

## Chaves gratuitas (verificado em fontes oficiais em 2026-12-29)
- **CLōD** (principal): link direto https://app.clod.io/user/api-keys → Generate Key → preset **API** ou **Full** (não Read-only/Billing), sem budget zero, e copie a chave inteira na hora em que ela aparece (depois fica escondida com ••• e não dá para copiar de novo). Sem cartão, 3 vídeos grátis/dia por conta, texto grátis. Texto→vídeo, foto→vídeo, edição por IA e chat. Doc: https://api.clod.io/llms.txt
- **Agnes AI**: https://platform.agnes-ai.com → API Keys. Agnes Video 2.5 Flash 720P a US$ 0/s em promoção por tempo limitado (tabela US$ 0,025/s), clipes de 4–12s. Texto→vídeo. Doc: https://www.agnes-ai.com/en/docs/agnes-video-25-flash
- **Magic Hour**: https://magichour.ai → Developer Hub → API Keys. Conta grátis sem cartão com créditos no cadastro; LTX 2.5 em 480p, até 10s (5s = 120 créditos). Texto→vídeo. Doc: https://docs.magichour.ai/tools/video/text-to-video
- **Pollinations**: https://enter.pollinations.ai, créditos Pollen (missões Quest grátis). Texto→vídeo.

Pesquisados e **não** incluídos por não terem API de vídeo gratuita oficial: Google Veo/Gemini API, Runway, Kling, Pika, Luma, fal, Replicate.

As chaves ficam salvas **só no aparelho** (localStorage), nunca no servidor nem em logs, e depois de salvas só aparecem os últimos 4 caracteres. Isso é de propósito: o site é público e chave no servidor seria usada por qualquer visitante, queimando a cota do dono.

### Modo servidor (opcional, desligado por padrão, só uso privado)
Para uma cópia privada, dá para ligar chaves por variáveis de ambiente:
`RAELVID_SERVER_KEYS=1` e `RAELVID_CLOD_KEYS=chave1,chave2` (idem `RAELVID_AGNES_KEYS`, `RAELVID_MAGICHOUR_KEYS`, `RAELVID_POLLINATIONS_KEYS`).
O servidor roda o rodízio entre elas com pausa em limite. **Não ligue num site público**: qualquer visitante consome a cota.

## Limites honestos do gratuito
- CLōD: 3 vídeos/dia por conta (renova à meia-noite UTC). Vídeo em partes consome 1 do limite por parte.
- O link de baixar do vídeo gerado vale 24 horas — baixe logo.
- Hospedagem gratuita (Render) dorme sem uso: a primeira abertura pode levar ~1 minuto.
- Exportação da edição local acontece em tempo real no navegador.

## Rodar local
```bash
npm start        # http://localhost:3000
npm test         # 42 testes com provedores fake
```

## Publicar (Render free)
1. Suba esta pasta para um repositório no GitHub.
2. No Render: New → Blueprint → escolha o repositório (usa o `render.yaml`). Plano free, sem cartão.

## Estrutura
- `src/server.mjs` — servidor Node sem dependências; serve o site e repassa pedidos aos provedores (chave só em memória, upstream fixo, anti-SSRF, rate limit).
- `src/clod.mjs` — cliente CLōD (vídeo assíncrono, foto→vídeo via campo `image`, edição via `/video-edits`, chat) + payload montado pelos limits do modelo (`size` válido, sem `aspect_ratio`/`resolution` genéricos) e retry seguro único em `invalid_aspect_ratio`/`invalid_resolution`.
- `public/modelos.js` — lógica pura da tela que restringe/ajusta formato, qualidade e partes de duração aos limits do modelo, com aviso em pt-BR.
- `src/pollinations.mjs` — cliente Pollinations (`GET /video/{prompt}`, teste via `/account/balance`).
- `src/agnes.mjs` / `src/magichour.mjs` — clientes Agnes (job assíncrono) e Magic Hour (créditos, teste via `/v1/account`).
- `src/keyutil.mjs` — normalização da chave colada (espaços/aspas/Bearer) e detecção de chave mascarada/incompleta. Aceita chaves JWT longas (CLōD, formato `eyJ...` com três partes) até 2.000 caracteres.
- `src/providers.mjs` — camada única de provedores + catálogo oficial + modo servidor opcional. Provedor novo entra aqui sem reconstruir o resto.
- `public/` — telas (Criar/chat, Meus vídeos, Editar, Gerenciador de APIs, Ajuda), editor local e rotação inteligente de chaves.
- `test/` — testes com fakes. `docs/` — screenshots mobile.
