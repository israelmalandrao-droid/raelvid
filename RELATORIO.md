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
