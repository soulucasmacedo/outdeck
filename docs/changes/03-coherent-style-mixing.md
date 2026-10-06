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

O prompt atual exige uma única família para todos os slides, e o compositor despacha pelo modelo do deck inteiro. Implementação e verificações serão adicionadas após a abertura deste terceiro PR.
