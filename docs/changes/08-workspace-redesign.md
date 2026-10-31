# 08 · Redesign do workspace

Data: 31/10/2026. Direção baseada nas três referências MainFlow fornecidas pelo usuário.

## Direção visual

Navegação em carvão, superfícies de papel em marfim, verde oliva nas ações e detalhes sálvia. O conteúdo passa a ocupar uma área arredondada dentro da moldura escura. A identidade continua sendo OutDeck, com símbolo de lâminas e movimento; não foram copiados o nome ou os dados do projeto de referência.

- Sidebar recolhível, com preferência preservada no navegador; navegação inferior no celular.
- Painel sem o banner promocional: resumo real do workspace, duas apresentações recentes, filtro por projeto, busca, atalhos e atividade.
- Biblioteca, projetos, detalhes, briefing guiado e login seguem a mesma linguagem.
- Fontes locais do catálogo existente, sem carregamento de Google Fonts para a interface.

## Estúdio

Trilho lateral escuro e área principal arredondada; chat e propriedades podem recolher independentemente. O canvas usa fundo escuro pontilhado e controles de zoom/enquadramento. No celular, Agente, Canvas e Ajustes são painéis alternáveis.

A abertura foca o primeiro slide; mudanças de tamanho do canvas reenquadram o slide selecionado. O roteiro usa miniaturas estruturais do conteúdo. Elas não substituem as prévias renderizadas do processor.

O motor deixa transparente apenas o espaço fora dos slides, permitindo que o host desenhe o workspace. Os fundos de slide continuam opacos e suas cores/textos/dados vêm do documento. O URL do WASM recebe versão para evitar que o cache mantenha o antigo fundo. Não houve mudança nas rotas de geração, no provedor, nas credenciais ou no formato do documento.

A busca mantém o campo montado e com foco enquanto atualiza os resultados, em vez de substituir a tela pelo estado inicial de carregamento.

## Verificação

- TypeScript e build web aprovados, incluindo compilação do WASM e cópia das dez fontes.
- 29 testes Rust passaram. O teste de render confirma transparência fora do slide e opacidade/cor do fundo interno.
- Quatro testes de SSE/reconciliação; smoke do chat preservou streaming, recibo único, Conversar, interrupção, resposta parcial e Markdown seguro.
- Smoke visual com serviços sintéticos: painel, sidebar expandida/recolhida e persistência, filtro por projeto, foco durante busca, biblioteca, projetos/detalhes, apresentação/arquivos, confirmação de exclusão, briefing e login.
- Chrome em 1600 × 1000 e 390 × 844; canvas WASM com PNG de gráfico carregado; alternância dos três painéis móveis; sem overflow horizontal.
- Capturas em tmp/redesign-qa foram inspecionadas. Os dados e a autenticação desse teste são sintéticos; não representam uma nova execução de OAuth Google.

## Publicação

Pacote frontend preparado em ops/workspace-redesign/publish.sh. Usa o artefato web completo do CI, backup integral do frontend e troca atômica do index, preservando os assets anteriores. Falhas de verificação restauram o index, WASM e fontes. Não troca containers, não reinicia serviços, não aplica migration e não escreve no banco.

O estado implantado e a revisão serão registrados após a publicação.
