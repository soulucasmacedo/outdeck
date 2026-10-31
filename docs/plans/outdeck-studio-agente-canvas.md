# OutDeck Studio: agente conversacional + canvas WASM

Plano para transformar o OutDeck de "questionário → arquivo" em um estúdio onde o usuário conversa com um agente, o agente cria o deck e depois os dois refinam página por página num canvas com viewport. Data: 2026-10-31.

## 1. Ponto de partida (o que já temos e serve)

| Peça atual | Onde | Como entra no novo produto |
|---|---|---|
| Grafo de cena por slide: `freeform` com `elements[]` (text, shape, svg_asset, image, texture, chart, d3_visual, three_scene), `frame` normalizado, z-index, rotação, opacidade, sombra | `ops/reference-v4/processor/src/schemas/render.schema.ts` | Vira o **documento único** (Deck Model v2). Canvas, agente e exportação leem e escrevem o mesmo JSON. |
| Revisões com o deck completo em `snapshot_spec` (≈17 KB por deck) | tabela `revisions` | Viram checkpoints nomeados do histórico ("Versão 3 – agente reescreveu o slide 4"). |
| Compositor determinístico com 10 famílias, paleta hierárquica, mistura de estilos, métricas reais das 6 fontes | `ops/reference-v5/*.js`, `shared/*.mjs` | Vira **ferramenta do agente** (`compose_deck`, `compose_slide`). Hoje está preso ao n8n (`$input`, `$items`) e precisa ser extraído para funções puras. |
| Processor PPTX/PDF/PNG | `ops/reference-v4/processor` | Continua sendo a exportação e o "oráculo" de fidelidade (PNG do LibreOffice comparado ao render do canvas). |
| Login Google (PocketBase), API com usuário real | `api/src/auth.ts` | Base para sessões de chat, autoria das edições e histórico por pessoa. |
| Questionário de 6 passos | `pptx-studio/apps/web/src/briefing.ts` | Vira o **roteiro de entrevista** do agente (campos que ele precisa preencher antes de criar). |

O que não serve como está: o pipeline monolítico de 45 nós no n8n (tudo-ou-nada, sem edição incremental) e o `App.tsx` monolítico.

## 2. Arquitetura alvo

```
┌──────────────────────── Navegador ────────────────────────┐
│ React (shell): chat · lista de páginas · inspector        │
│        │ comandos              ▲ estado                    │
│        ▼                       │                           │
│  Command Registry (TS) ── Document Store (imutável + undo) │
│        │                       │ snapshots                 │
│        ▼                       ▼                           │
│  OutDeck Engine (Rust → WASM, sem crates externos)         │
│  cena · viewport · hit-test · texto · WebGL2               │
└───────────────▲─────────────────────────┬─────────────────┘
       SSE: tokens + ops                  │ POST /ops (com versão)
┌───────────────┴─────────────────────────▼─────────────────┐
│ API Fastify                                                │
│  documents / document_ops / chat_sessions / chat_messages  │
│  Agent Runtime: loop LLM + ferramentas = MESMOS comandos   │
│  Composer (extraído do n8n) · Pexels/Cloudinary/SVG        │
│  MCP server (mesmos comandos, para Claude e outros agentes)│
└───────────────┬────────────────────────────────────────────┘
                ▼
        Processor (PPTX/PDF/PNG, oráculo de render)
```

Princípios, tirados dos projetos de referência (seção 7):

1. **Um documento, um registro de comandos.** Toda ação, venha do canvas, do chat ou do MCP, é um comando com id estável (`slide.add`, `element.move`, `text.set`, `theme.apply_palette`, `slide.regenerate`…). Cada comando produz uma operação e a sua inversa: isso dá undo/redo, histórico e auditoria de graça.
2. **O agente edita por operações, nunca reescreve o deck.** Ao refazer um slide, o agente recebe o JSON do slide, o tema e os elementos marcados `locked`/`user_edited`, e devolve operações. Ajustes manuais nunca são sobrescritos.
3. **Layout de texto único.** O mesmo código Rust de medição e quebra de linha roda no navegador (WASM) e no servidor (WASM em Node, dentro do composer). O composer grava tamanhos fixos e quebras explícitas; a exportação PPTX sai com autofit desligado. É assim que o canvas, o PDF e o PowerPoint ficam iguais.
4. **Unidades inteiras.** O Deck Model v2 guarda geometria em EMU (914400/polegada), não em frações; acaba o arredondamento entre canvas, pptxgenjs e OOXML.

## 3. Deck Model v2 e comandos

Pacote novo `packages/deck-model` (TypeScript + Zod, exporta JSON Schema para o Rust):

- `Deck { id, version, theme, slides[], assets{} }`, `Slide { id, name, background, elements[], notes, locked }`, `Element { id, type, frame_emu{x,y,w,h}, rotation, z, opacity, locked, user_edited, ...por tipo }`.
- Texto como `runs[]` (fonte, peso, tamanho, cor) + `paragraphs[]`, com `layout` calculado pelo engine (linhas explícitas).
- Migração automática v1 → v2 para as revisões existentes.

Comandos iniciais (≈40): slide (`add`, `duplicate`, `delete`, `reorder`, `set_background`, `regenerate`), elemento (`add`, `delete`, `move`, `resize`, `rotate`, `set_z`, `group`, `align`, `distribute`, `lock`), texto (`set`, `set_runs`, `set_style`), mídia (`replace_image`, `search_image`, `set_icon`), tema (`apply_family`, `apply_palette`, `set_fonts`), documento (`checkpoint`, `restore`).

Banco (migrations com dbmate ou node-pg-migrate):

- `documents (presentation_id, version, doc jsonb, updated_at)`: estado atual.
- `document_ops (id, presentation_id, version, actor_kind user|agent, actor_id, turn_id, command, payload, inverse, created_at)`.
- `chat_sessions`, `chat_messages (role, content, tool_calls, turn_id)`.
- `revisions` passa a ser checkpoint nomeado + vínculo com os arquivos exportados.

Concorrência: fila serial por documento com verificação de `version` (409 em conflito). Multiusuário em tempo real fica para depois, com last-writer-wins por propriedade e ordem do servidor (o modelo do Figma), sem CRDT.

## 4. Agente

- **Runtime na API** (TypeScript), substituindo o workflow n8n por etapas: entrevista → outline → `compose_deck` → refinamento. Streaming por SSE (texto do agente + operações aplicadas ao vivo no canvas).
- **Entrevista guiada:** o agente conduz a conversa usando o roteiro do `briefing.ts` como checklist (objetivo, público, tom, marca, paleta, material de referência). Mostra no chat cartões estruturados quando faz sentido (escolha de família visual, paleta) em vez de formulário fixo.
- **Ferramentas:** os comandos da seção 3 + `get_deck`, `get_slide`, `compose_deck`, `compose_slide`, `search_photos`, `search_icons`, `render_preview(slide_id)`, `validate_slide` (contraste, overflow, densidade de texto).
- **Validação antes de aplicar:** toda operação passa pelo schema e pelos validadores existentes (`copy-validation`, `asset-validator`, contraste da paleta). Erro volta para o agente como resultado da ferramenta, não como falha do job.
- **Modelo:** camada de provedor plugável. Hoje Workers AI `gpt-oss-120b`; um agente com muitas ferramentas e edição incremental exige um modelo forte em tool use. Avaliar com um conjunto fixo de 20 briefings e 30 pedidos de edição antes de escolher.
- **Escopo do turno:** "mude o slide 4" afeta só o slide 4; o agente anuncia o que vai mudar, aplica como uma transação (`turn_id`) e o usuário desfaz o turno inteiro com um clique.

## 5. OutDeck Engine (canvas em WASM)

### Por que dá para fazer sem bibliotecas externas, no caso do OutDeck

Um editor genérico (Figma) precisa de shaping complexo, milhares de fontes e cenas enormes. O OutDeck não: são dezenas de slides, ≤120 elementos por slide, **6 fontes TrueType latinas de catálogo fechado** e texto em português (acentos já vêm pré-compostos no `cmap`). Isso reduz o problema mais difícil, que é o texto, a algo que um time pequeno escreve e controla:

| Módulo (Rust `no_std` + `alloc`, ABI `extern "C"`, sem crates) | Conteúdo |
|---|---|
| `font` | Parser TrueType: `cmap`, `hmtx`, `glyf` (curvas quadráticas), `kern` e pares de kerning do `GPOS`. |
| `text` | Medição, quebra de linha (subconjunto UAX#14 suficiente para pt-BR: espaços, hífen, barra), alinhamento, caret e seleção por índice. **Compilado também para Node**, usado pelo composer. |
| `raster` | Rasterizador de cobertura (scanline com antialias) para glifos → atlas de glifos por tamanho/zoom. |
| `geom` | Matrizes afins, retângulos, cantos arredondados, elipse, linha, `cut_rect`, parser de path SVG (M L C Q A Z) e tesselação para os ícones Phosphor/Flowbite. |
| `scene` | Árvore de slides/elementos, dirty flags, índice espacial simples para hit-test. |
| `viewport` | Pan, zoom infinito, todos os slides lado a lado, culling, níveis de detalhe. |
| `gpu` | Lote de quads e triângulos para WebGL2 através de um shim JS de ~300 linhas (o navegador é a plataforma, não uma biblioteca). |
| `interact` | Seleção, alças de resize/rotate, snapping a guias e entre elementos, régua. |

O que fica com o navegador (APIs nativas, não bibliotecas): decodificação de imagem (`createImageBitmap`), entrada de texto e IME (um `textarea` invisível sobre o caret, como o Figma faz), clipboard, acessibilidade (árvore ARIA espelhando os elementos).

Gráficos, D3 e Three continuam renderizados no servidor pelo processor e entram no canvas como textura até ganharem render nativo.

### Custo honesto

- Engine que **mostra** slides com fidelidade: 8–12 semanas para 1 dev.
- Engine que **edita** (seleção, transformações, edição de texto com IME, snapping): mais 10–14 semanas.
- Teste de regressão visual obrigatório desde o primeiro dia: renderizar o mesmo deck no engine (modo CPU de referência) e no LibreOffice e comparar por diferença de pixels no CI. É o "oráculo" que o PhotoCraft usa.

Para o produto não ficar parado esperando o engine, o engine entra em degraus (fase B usa o viewport WASM mostrando o PNG de cada slide; fase C troca pelo render nativo).

## 6. Novo frontend

O React continua como casca (painéis, chat, formulários); o canvas é um `<canvas>` controlado pelo engine. Sem bibliotecas de UI ou de estado novas: store próprio com `useSyncExternalStore`.

Telas:

1. **Início:** projetos e decks recentes, botão "Novo deck" que abre o estúdio já no chat.
2. **Estúdio:**
   - à esquerda o chat do agente (mensagens, cartões de escolha, ações aplicadas com "desfazer turno");
   - no centro o canvas com todos os slides e viewport (zoom em slide, visão geral, foco);
   - à direita o inspector do elemento selecionado (texto, cor da paleta, fonte do catálogo, posição, travar);
   - embaixo a faixa de páginas (reordenar, duplicar, "refazer este slide com o agente").
3. **Histórico:** checkpoints, diff visual entre versões, restaurar.
4. **Exportar:** PPTX, PDF, PNG, com aviso de fidelidade.

Reaproveitamento: `AssetPicker` vira o painel de mídia do inspector; `Files` vira o painel de exportação; `Wizard` sai, e seu conteúdo vira roteiro do agente; `App.tsx` é quebrado em `shell/`, `studio/`, `chat/`, `canvas/`, `inspector/`.

## 7. O que aproveitar dos projetos de engenharia reversa

| Projeto | Licença | O que levar | O que não levar |
|---|---|---|---|
| storytold **DeckCraft** (PowerPoint em Rust) | MIT/Apache-2.0 | Registro único de comandos com id estável, usado por UI, CLI e MCP; leitura/gravação de PPTX como referência de OOXML (masters, placeholders, autofit). | Dependência direta: alpha (~55% pelos próprios autores), gerado em massa com IA. |
| storytold **FigCraft** (Figma em Rust) | MIT/Apache-2.0 | Documento "pure data" em mapa imutável (undo barato), engine separado da UI, recálculo só do que mudou, comandos protegidos (falha uma ação, não a sessão). | Import de `.fig` (não testado), stack de crates. |
| storytold **PhotoCraft** (Photoshop) | MIT/Apache-2.0 | Renderizador CPU de referência como oráculo para testar o render GPU. | O resto (escopo de edição de imagem). |
| **OpenPencil** | MIT | Chat com ferramentas sobre nós do documento, servidor MCP. | CanvasKit/Vue/Yjs (contraria a meta de engine próprio). |
| **Figma** (posts de engenharia) | — | Render em tiles na GPU, LWW por propriedade para multiplayer, mesmo engine no navegador e no servidor. | — |

Licenças MIT/Apache permitem estudar e copiar trechos num SaaS fechado mantendo os avisos de copyright. Penpot (`render-wasm`, MPL-2.0) só como leitura.

## 8. Fases

| Fase | Entrega | Critério de aceite | Duração (1–2 devs) |
|---|---|---|---|
| **A. Fundação** | `packages/deck-model` v2 + migração v1→v2; registro de comandos com inversas; tabelas `documents`/`document_ops`; composer extraído do n8n com a matriz de 240 decks como teste; CI (tipos, testes, build). | Revisões atuais abrem como v2 e reexportam PPTX igual (diff de pixels ≤ 1%). | 3–4 semanas |
| **B. Agente + estúdio v0** | Agent runtime com SSE; chat com entrevista guiada; criação de deck via `compose_deck`; edição por slide via chat; viewport WASM v0 (pan/zoom/seleção de slide sobre PNGs); histórico por turno. | Criar um deck conversando e mudar o slide 4 sem tocar nos outros; desfazer o turno. | 5–7 semanas |
| **C. Engine de render** | Fonte, texto, raster, geometria e WebGL2 em Rust; render nativo de text/shape/image/svg/texture; `text` compilado para Node e usado pelo composer; oráculo CPU no CI. | Diferença de pixels canvas × LibreOffice ≤ 2% nos 240 decks; 60 fps no pan/zoom com 30 slides. | 8–12 semanas |
| **D. Edição manual** | Seleção, mover/redimensionar/girar, snapping, edição de texto com IME, inspector, multisseleção, alinhar/distribuir, copiar/colar, travas que o agente respeita. | Todas as ações por comandos; undo/redo misturando ações do usuário e do agente. | 10–14 semanas |
| **E. Acabamento** | Exportar a partir do documento; comentários ancorados em elementos (o agente responde a eles); MCP público; desligar o n8n do OutDeck. | Nenhuma geração passando pelo n8n; MCP criando e editando um deck. | 4–6 semanas |

Primeira versão útil para usuários (fim da fase B): ~2 a 2,5 meses. Visão completa: ~7 a 9 meses com 1–2 pessoas.

## 9. Riscos e decisões em aberto

- **Engine sem bibliotecas:** viável pelo escopo estreito, mas é a parte mais cara. Manter a interface `Renderer` permite trocar por outro backend se o prazo apertar, sem mexer no resto.
- **Fontes fora do catálogo:** o modelo de texto assume TrueType latino; aceitar fontes de marca do cliente exige suporte a CFF (OTF) e, para outros idiomas, shaping de verdade.
- **Qualidade do modelo em tool use:** decidir com o conjunto de avaliação da fase B, não por preferência.
- **PPTX editável em outra máquina:** as fontes do catálogo precisam estar instaladas no PowerPoint do cliente; o PDF é o artefato fiel.
- **Infra:** a VPS tem 1 vCPU e 3,8 GB compartilhados com outros projetos; o agente com streaming e renders por slide pede um servidor dedicado ao OutDeck ou, no mínimo, limites de CPU/memória por container.
