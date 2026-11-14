# OutDeck

Estúdio para criar e editar apresentações com um agente conversacional e um canvas próprio em Rust/WASM. Exporta PPTX, PDF e prévias a partir de um documento versionado compartilhado pelo editor e pelo agente.

## Mapa do código

| Caminho | Responsabilidade |
| --- | --- |
| `api/` | API atual em TypeScript, projetos, apresentações, jobs, assets e callbacks do n8n. |
| `pptx-studio/apps/web/` | React/Vite: login Google/PocketBase, biblioteca, briefing e estúdio de edição. |
| `packages/deck-model/` | Documento v2, geometria EMU, comandos com inversas, famílias e adaptação para canvas/exportação. |
| `packages/design-model/` e `design-core/` | Contrato e núcleo transacional Rust do documento gráfico `outdeck.design/1`. |
| `design-renderer/` | Renderer nativo/WASM da cena, com composição WebGPU e alternativa CPU. |
| `design-export/` | Exportação da cena para formatos gráficos, PDF, PPTX e projeto editável. |
| `engine/` | Motor Rust/WASM, tipografia, cena, câmera, hit testing e integração WebGL2. |
| `ops/reference-v4/processor/` | Fonte do processador usado na release atual: PPTX, LibreOffice, PDF, imagens e SVGs. |
| `ops/reference-v5/` | Prompt editorial, contratos e compositor determinístico das dez famílias visuais. |
| `shared/` | Catálogos e regras compartilhados de tipografia, paleta e compatibilidade visual. |
| `api/migrations/` | Schema inicial e migrations aditivas de documentos, planos e exportações. |
| `ops/reliability/` | Staging isolado, testes de navegador, publicação com rollback e monitor de disco. |
| `ops/incidents/20261006/` | Correção das respostas e retentativas do Workers AI. |
| `ops/guided-briefing/`, `ops/palette-adaptation/` | Ferramentas e relatórios das últimas validações. |

`pptx-studio/apps/api/` e `pptx-studio/apps/processor/` também preservam versões anteriores. Para a release atual, use os caminhos da tabela; as cópias antigas não devem substituir a API ou o processador atual.

## Desenvolvimento

- Modelo: `cd packages/deck-model`, `npm ci`, `npm run build`.
- API: depois do modelo, `cd api`, `npm ci --install-links`, `npm run build`. Configure um arquivo `.env` local a partir do exemplo, com credenciais próprias.
- Dashboard: `cd pptx-studio/apps/web`, `npm ci`, `npm run dev`.
- Motor e fontes: instale o target Rust `wasm32-unknown-unknown` e execute `node engine/build.mjs` na raiz antes do build web. No Windows sem MSVC, use a toolchain GNU instalada. O bundle completo deve conter `engine/outdeck_engine.wasm` e as dez fontes TTF.
- Processador: `cd ops/reference-v4/processor`, `npm ci`, `npm run build`. A imagem Docker inclui LibreOffice, Poppler e fontes para exportação.
- Paleta: `shared/palette.mjs` é a fonte compartilhada pelo frontend e pelo compositor.

## Workflows e publicação

O workflow Reference v5 contém alterações operacionais posteriores ao export local, incluindo a recuperação de falhas do Workers AI. Faça um export privado atualizado da VPS antes de aplicar patches. Os scripts históricos que constroem um workflow inteiro não devem ser executados sobre a produção sem incorporar essas alterações.

Os PRs não publicam automaticamente na VPS. O repositório mantém o código; credenciais, exports completos de workflows, arquivos de usuários e resultados de renderização permanecem nos ambientes apropriados e são excluídos do Git.

## Estado atual

Estão implementados login, dez famílias visuais, tipografia e paleta contextual, documento v2, agente com edição por slide, canvas e exportação sem IA. O pacote de confiabilidade acrescenta travas efetivas, controle de versão, operações idempotentes, rascunho recuperável, planos persistidos e fila de exportação no Postgres.

Gráficos usam ECharts, com 21 tipos/variantes e três acabamentos. O modo desenhado incorpora PNG no PPTX; o modo nativo editável depende dos tipos suportados pelo PowerPoint. D3/3D ainda usam áreas reservadas no canvas.

O Design Studio é o caminho de edição gráfica independente de PPTX. Ele depende de `DESIGN_STUDIO_ENABLED=1`, migrations, binários e WASM; veja [ativação local](docs/plans/design-studio-local.md). Sua biblioteca de superfícies inclui uma seleção creditada de texturas do NotAbstract e permite aplicar padrões de arquivos locais. O [diagnóstico comparativo](docs/diagnostico-outdeck-notabstract-2026-11-14.md) descreve os limites, achados e prioridades de evolução.

O workspace interno mantém leitura compartilhada entre contas autorizadas. Alterações de projetos, apresentações e jobs são restritas ao responsável ou a administradores; a exclusão de assets compartilhados é administrativa. Não há isolamento entre empresas.

Detalhes, validações e situação de publicação: [confiabilidade do estúdio](docs/changes/06-studio-reliability.md), [agente conversacional com streaming](docs/changes/07-conversational-agent.md) e [redesign do workspace](docs/changes/08-workspace-redesign.md). O [roadmap](docs/plans/outdeck-diagnostico-roadmap-2026-10-31.md) separa a evolução futura do pacote atual.

## Banco e validação

Em banco novo, aplicar `api/migrations/000_baseline.sql`, `001_documents_chat.sql` e `002_reliability.sql`, nessa ordem. Em produção existente, aplicar somente migrations ainda não executadas, com backup anterior. O arquivo histórico em `pptx-studio/docs/04_DATABASE_SCHEMA.sql` aponta para a baseline canônica.

- Modelo: `npm test` em `packages/deck-model/`.
- Motor: `cargo test` em `engine/`.
- Ordenação de camadas e recursos visíveis do Design Studio: `npm run test:layers` em `pptx-studio/apps/web/`.
- Composição: `node ops/project-design/validate.mjs` na raiz, com 240 cenários.
- Gráficos: `npm run test:charts` no processor, com 126 combinações de tipo, acabamento e fundo.
- Integração: `npm run test:reliability` em `api/`, exclusivamente com um banco de teste cujo nome comece com `outdeck_reliability_test_`. A suíte rejeita nomes de produção e limpa somente os dados desse banco isolado.
- O CI executa tipos, testes e o empacotamento web completo com WASM e fontes.

## Histórico de branches no GitHub

- Repositório privado: `soulucasmacedo/outdeck`.
- `main` preserva a importação inicial; a tag `baseline-20261006` identifica essa base.
- PR #1: `feat/project-typography`, baseado em `main`.
- PR #2: `feat/palette-hierarchy`, baseado no PR #1.
- PR #3: `feat/coherent-style-mixing`, baseado no PR #2.
- Ordem de integração: fontes, paleta, combinação de estilos. Ao integrar uma etapa, atualize a base da próxima para `main`.

Os três PRs foram abertos antes da implementação. O status, as evidências realizadas e as limitações estão em `docs/changes/`.
