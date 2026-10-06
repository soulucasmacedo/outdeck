# Combinações coerentes entre famílias visuais

PR em rascunho aberto antes da implementação, conforme solicitado.

## Escopo

- Manter uma família principal para a identidade do projeto.
- Permitir ao agente uma família complementar quando houver justificativa relacionada ao conteúdo e compatibilidade entre as gramáticas visuais.
- Usar a família complementar em papéis específicos de slide, com limite de participação e sem substituir abertura e encerramento.
- Preservar paleta, tipografia e hierarquia globais mesmo quando o módulo de layout for de outra família.
- Normalizar escolhas inválidas para a família principal e explicar essa decisão na auditoria.
- Preservar o workflow existente, incluindo retentativas do Workers AI e revisão da copy.

## Critérios de aceitação

- A combinação é opcional: um deck inteiramente coerente com uma família continua válido.
- O agente seleciona os módulos de acordo com a informação apresentada, sem alternância aleatória.
- Pares incompatíveis, papéis indisponíveis e ausência de justificativa não geram módulos inesperados.
- O manifesto identifica a família principal, a complementar e o módulo efetivamente utilizado em cada slide.
- Todos os módulos respeitam as mesmas escolhas cromáticas e tipográficas do projeto.

## Dependências e publicação

Depende dos PRs de tipografia e de paleta. A base deste PR é `feat/palette-hierarchy`. Sem merge nem deploy automático; patches de produção devem partir do export privado atualizado.

## Evidências

O prompt anterior exigia uma única família para todos os slides.

Implementado após abrir os três PRs: catálogo de compatibilidade, justificativa obrigatória para o complemento, decisão por papel ou índice, limite de participação, preservação de abertura/fechamento e dispatcher por módulo. Os dois motores compartilham fontes, paleta e orçamento de fotos. Escolhas incompatíveis retornam à identidade principal com registro no manifesto.

O pacote dos seis nós passou pela compilação de sintaxe e o processador compilou com o catálogo atualizado. Foi incluído um preparador de patch que exige export atualizado com recuperação do Workers AI, guarda o resultado em pasta privada e confere a preservação dos demais nós e conexões. Este PR não foi publicado na VPS; a renderização final ainda precisa ser avaliada antes de sair do rascunho.
