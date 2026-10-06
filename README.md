# OutDeck

Plataforma para transformar um briefing em apresentações editáveis (PPTX), PDF e prévias. Este repositório preserva a base existente e organiza as próximas mudanças por pull request.

## Mapa do código

| Caminho | Responsabilidade |
| --- | --- |
| `api/` | API atual em TypeScript, projetos, apresentações, jobs, assets e callbacks do n8n. |
| `pptx-studio/apps/web/` | Dashboard React/Vite e questionário de briefing. |
| `ops/reference-v4/processor/` | Fonte do processador usado na release atual: PPTX, LibreOffice, PDF, imagens e SVGs. |
| `ops/reference-v5/` | Prompt editorial, contratos e compositor determinístico das dez famílias visuais. |
| `shared/` | Catálogos e regras compartilhados de tipografia, paleta e compatibilidade visual. |
| `ops/incidents/20261006/` | Correção das respostas e retentativas do Workers AI. |
| `ops/guided-briefing/`, `ops/palette-adaptation/` | Ferramentas e relatórios das últimas validações. |

`pptx-studio/apps/api/` e `pptx-studio/apps/processor/` também preservam versões anteriores. Para a release atual, use os caminhos da tabela; as cópias antigas não devem substituir a API ou o processador atual.

## Desenvolvimento

- API: `cd api`, `npm ci`, `npm run build`. Configure um arquivo `.env` local a partir do exemplo, com credenciais próprias.
- Dashboard: `cd pptx-studio/apps/web`, `npm ci`, `npm run dev`.
- Processador: `cd ops/reference-v4/processor`, `npm ci`, `npm run build`. A imagem Docker inclui LibreOffice, Poppler e fontes para exportação.
- Paleta: `shared/palette.mjs` é a fonte compartilhada pelo frontend e pelo compositor.

## Workflows e publicação

O workflow Reference v5 contém alterações operacionais posteriores ao export local, incluindo a recuperação de falhas do Workers AI. Faça um export privado atualizado da VPS antes de aplicar patches. Os scripts históricos que constroem um workflow inteiro não devem ser executados sobre a produção sem incorporar essas alterações.

Os PRs não publicam automaticamente na VPS. O repositório mantém o código; credenciais, exports completos de workflows, arquivos de usuários e resultados de renderização permanecem nos ambientes apropriados e são excluídos do Git.

## Próximas mudanças

1. Escolha contextual de fontes por apresentação.
2. Hierarquia adaptável da paleta do briefing.
3. Combinações coerentes entre módulos de famílias visuais compatíveis.

Cada frente começa com um PR em rascunho contendo escopo e critérios de aceitação; a implementação será adicionada depois da abertura desses PRs.

## Organização no GitHub

- Repositório privado: `soulucasmacedo/outdeck`.
- `main` preserva a importação inicial; a tag `baseline-20261006` identifica essa base.
- PR #1: `feat/project-typography`, baseado em `main`.
- PR #2: `feat/palette-hierarchy`, baseado no PR #1.
- PR #3: `feat/coherent-style-mixing`, baseado no PR #2.
- Ordem de integração: fontes, paleta, combinação de estilos. Ao integrar uma etapa, atualize a base da próxima para `main`.

Os três PRs foram abertos antes da implementação. O status, as evidências realizadas e as limitações estão em `docs/changes/`.
