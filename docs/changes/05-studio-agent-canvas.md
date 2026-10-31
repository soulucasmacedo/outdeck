# 05 · Estúdio: agente conversacional + canvas WASM (sprint A–D)

Branch: `feat/security-hardening-auth`. Plano de referência: [docs/plans/outdeck-studio-agente-canvas.md](../plans/outdeck-studio-agente-canvas.md).
Publicado na VPS em 2026-10-31: API `outdeck-api:studio-20261031`, front `index-CxghdE6K.js`, migração `api/migrations/001_documents_chat.sql`.

## A · Fundação

- `packages/deck-model`: documento v2 (geometria em EMU inteiros, ids de slide estáveis, `locked`/`user_edited`), migração das revisões v1 e volta para o formato do processor, registro de 14 comandos com inversas, validação com mensagens em português e mapeamento para a cena do motor. Testes: `npm test` (7 casos). Validado contra as 28 revisões reais: 424 elementos, diferença máxima de frame 4,8e-7.
- Banco: `documents` (estado atual), `document_ops` (log por turno com inversas, desfazer/refazer), `chat_sessions`, `chat_messages`.
- API (`api/src/routes/documents.ts`, `services/documents.ts`):
  - `GET /api/v1/presentations/:id/document` cria o documento a partir da revisão atual no primeiro acesso;
  - `POST …/document/ops` com `base_version` (409 em conflito, 422 em comando inválido);
  - `POST …/document/undo`, `…/redo`, `GET …/document/history`;
  - `POST …/document/export` renderiza o documento no processor sem IA (job `rerender_pptx`) e grava revisão e arquivos pelo callback existente;
  - `GET /api/v1/design/svg` serve ícones Phosphor recoloridos como no processor.
- CI: `.github/workflows/ci.yml` (deck-model, API, web, motor Rust/wasm, processor).
- Ainda não feito: extrair o compositor do n8n; a criação inicial continua pelo pipeline Reference v5.

## B · Agente

- `services/agent.ts` + `services/llm.ts`: Workers AI `gpt-oss-120b` com novas tentativas para 429/5xx e mensagens de cota/acesso.
- Modo criação (deck sem versão): conversa até ter objetivo, público, mensagem e conteúdo, e dispara `POST /presentations/:id/generate`.
- Modo edição: recebe o deck resumido (slide em foco detalhado), responde `{reply, summary, commands}`; os comandos são aplicados como um turno (`actor = agent`), respeitando travas; até 2 tentativas de correção quando um comando é recusado.
- `POST /api/v1/presentations/:id/chat` responde por SSE (`session`, `status`, `document`, `job`, `message`, `error`, `done`); `GET …/chat` devolve o histórico.
- Medido: pedido de edição aplicado em ~7 s.

## C · Motor WASM (`engine/`)

- Rust sem nenhuma crate e sem wasm-bindgen (191 KB): parser JSON, TrueType (glifos compostos, kern, GPOS), rasterizador de cobertura, quebra de linha, formas com antialias, imagens, câmera, hit test com rotação, seleção com alças, nível de detalhe. Contrato em `engine/CONTRACT.md`.
- `engine/build.mjs` gera `public/engine/outdeck_engine.wasm` e copia as 10 fontes do catálogo para `public/fonts/` (arquivos gerados, fora do git).
- Testes: `cargo test` (29). No Windows sem Build Tools use `cargo +stable-x86_64-pc-windows-gnu test`.
- Limitações: gráficos, D3 e 3D aparecem como áreas reservadas; sem posicionamento subpixel de glifos; Flowbite aparece como "Ícone".

## D · Edição manual (`pptx-studio/apps/web/src/studio/`)

- Rota `#/studio/<id>`; botões "Abrir no estúdio" (página da apresentação) e "Criar com o agente" (início).
- Canvas: clique seleciona, arrastar move (com encaixe nas bordas e no centro do slide), alças redimensionam, setas empurram, Delete apaga, Ctrl+Z / Ctrl+Shift+Z, duplo clique em texto abre a edição.
- Inspector: texto, fonte do catálogo, tamanho, negrito, alinhamento, cores da paleta, posição/tamanho em %, rotação, opacidade, camadas, travar, apagar; no slide: fundo, título, notas, duplicar, novo, apagar.
- Faixa de slides: navegar, reordenar, adicionar.
- Edições são aplicadas na hora e salvas em fila; conflito de versão recarrega o deck mais recente.
- Verificado em Chrome headless contra a API de produção: carregar, focar slide, selecionar, arrastar (versão 4→5), pedido ao agente (→6), desfazer (→7).

## Operação

- Deck de teste: projeto "Estúdio · testes", apresentação "Estúdio · deck de teste" (cópia de uma revisão existente).
- Rollback da API: container `pptx-api-before-studio-20261031` (versão de segurança) e `pptx-api-previous`. Rollback do front: `/root/outdeck-release-20261031/index.html.before-studio`. Nginx: `nginx-outdeck.before-studio`.
- Variáveis novas da API: `WORKERS_AI_ACCOUNT_ID`, `WORKERS_AI_API_TOKEN`, `WORKERS_AI_MODEL`, `PROCESSOR_URL`, `PROCESSOR_TOKEN`; a API agora também está na rede `studio-internal-net`.

## Próximos passos

Atualização de 31/10/2026: gráficos já são renderizados no canvas; planos persistidos, retomada, conflitos, exportação durável e proteções adicionais foram implementados no [pacote de confiabilidade](06-studio-reliability.md). A extração do compositor permanece uma etapa futura.

1. Extrair o compositor do n8n para `compose_deck`/`compose_slide` como ferramentas do agente.
2. Edição de texto direto no canvas (IME), guias entre elementos, multisseleção.
3. Render nativo de gráficos e visuais de dados no motor; texto do motor compilado para o composer no servidor.
4. Comparação automática canvas × LibreOffice no CI.
5. Avaliação do modelo do agente com um conjunto fixo de briefings e pedidos de edição.
