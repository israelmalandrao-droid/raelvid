# RAELVID 🎬

Gerador de vídeos com IA, gratuito e sem cartão, feito para celular. Roda como site próprio (fora do Muse), igual à RAEL.AI.

## O que faz
- **Texto → Vídeo** e **Foto → Vídeo** (a foto vira o primeiro quadro e a IA anima), até **20 segundos** (5/10/15/20s). Se o modelo gratuito fizer clipes curtos, gera em partes e junta num vídeo só.
- **Caixa de diálogo acoplada**: conversa com a IA para melhorar a ideia antes de gerar; o vídeo aparece na conversa com player e botão de baixar.
- **Editar vídeo**: edição local no aparelho (cortar, formato 9:16/16:9/1:1, texto na tela, filtro, exportar WebM/MP4) sem limite; e edição por IA quando há modelo de edição disponível na chave.
- **Várias chaves com rodízio automático**: cadastre quantas chaves quiser (CLōD e Pollinations). Quando o limite de uma acaba, a RAELVID passa para a próxima sozinha e avisa na conversa. Chave recusada é marcada e pulada.
- **Meus vídeos**: histórico no aparelho com prompt, data e baixar.

## Chaves gratuitas
- **CLōD** (principal): conta em https://app.clod.io → API keys. Sem cartão, 3 vídeos grátis/dia por conta, modelos de texto grátis. Texto→vídeo, foto→vídeo e edição por IA.
- **Pollinations**: chave em https://enter.pollinations.ai, usa créditos Pollen (Quest). Texto→vídeo.

As chaves ficam salvas **só no aparelho** (localStorage), nunca no servidor nem em logs, e depois de salvas só aparecem os últimos 4 caracteres.

## Limites honestos do gratuito
- CLōD: 3 vídeos/dia por conta (renova à meia-noite UTC). Vídeo em partes consome 1 do limite por parte.
- O link de baixar do vídeo gerado vale 24 horas — baixe logo.
- Hospedagem gratuita (Render) dorme sem uso: a primeira abertura pode levar ~1 minuto.
- Exportação da edição local acontece em tempo real no navegador.

## Rodar local
```bash
npm start        # http://localhost:3000
npm test         # 18 testes com provedores fake
```

## Publicar (Render free)
1. Suba esta pasta para um repositório no GitHub.
2. No Render: New → Blueprint → escolha o repositório (usa o `render.yaml`). Plano free, sem cartão.

## Estrutura
- `src/server.mjs` — servidor Node sem dependências; serve o site e repassa pedidos aos provedores (chave só em memória, upstream fixo, anti-SSRF, rate limit).
- `src/clod.mjs` — cliente CLōD (vídeo assíncrono, foto→vídeo via campo `image`, edição via `/video-edits`, chat).
- `src/pollinations.mjs` — cliente Pollinations (`GET /video/{prompt}`, teste via `/account/balance`).
- `public/` — telas (Criar/chat, Meus vídeos, Editar, Chaves, Ajuda), editor local e rodízio de chaves.
- `test/` — testes com fakes. `docs/` — screenshots mobile.
