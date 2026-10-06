# Tipografia contextual por apresentação

PR em rascunho aberto antes da implementação, conforme solicitado.

## Escopo

- Separar a escolha de fontes da escolha da família de layout.
- Oferecer ao agente um catálogo de fontes disponíveis, com personalidade, funções, pesos e compatibilidade com as famílias visuais.
- Resolver de duas a três famílias por projeto e manter a mesma hierarquia ao longo do deck.
- Persistir a escolha e a justificativa no manifesto; preservar esses dados no reparo editorial.
- Fazer o compositor e o processador respeitarem os papéis tipográficos escolhidos, com fallback validado quando o agente omitir ou devolver valores inválidos.
- Preparar a curadoria futura sem habilitar downloads arbitrários de fontes durante a geração.

## Critérios de aceitação

- Briefings diferentes podem receber combinações diferentes de fontes; a decisão deve explicar sua relação com público, conteúdo e gramática visual.
- Fontes decorativas não ocupam o papel de texto corrido.
- Nenhuma fonte escolhida é silenciosamente substituída por outra no renderer.
- As escolhas mantêm acentos do português, limites de duas a três famílias, legibilidade e integridade da copy.
- O fluxo existente de recuperação do Workers AI é preservado.

## Dependências e publicação

Base: `main`. A importação inicial é preservada como referência. Alterações do workflow serão aplicadas sobre um export privado atualizado, com comparação dos nós afetados; este PR não ativa deploy automático.

## Evidências

Leitura inicial: seis fontes Google instaladas no processador; pares fixos nas dez famílias e Manrope presente no texto de todas.

Implementado após abrir os três PRs: catálogo contextual compartilhado, escolha independente de display/heading/body, fallback por briefing, persistência no manifesto e adaptação dos dois compositores. O catálogo do processador contém arquivos estáticos, licenças e checksums; Poppins e Barlow Condensed foram incluídas no build, que confere as seis famílias.

O pacote `ops/project-design/build-code.cjs` compila apenas os nós de código afetados, preservando configurações de HTTP e retentativas. A compilação de sintaxe dos nós e o build TypeScript do processador foram concluídos; renderização final e publicação na VPS ainda não foram executadas neste PR.
