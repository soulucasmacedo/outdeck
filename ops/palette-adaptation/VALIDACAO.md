# OutDeck — cores escolhidas pelo usuário

Atualização publicada em 05/10/2026, às 15h01 (São Paulo).

## Resultado

Dashboard e workflow Reference Studio v5 atualizados. A composição usa a paleta enviada pelo formulário; a escolha entre os dez modelos continua com o agente. A API já normalizava e preservava as quatro cores, por isso não foi necessária uma nova alteração do banco ou da API.

## Ajustes

- Uma regra de cores compartilhada entre a prévia da dashboard e o compositor: [shared/palette.mjs](../../shared/palette.mjs).
- Prévia ao vivo de fundo, destaque, apoio e painel de contraste. O formulário explica quando precisa trocar a cor de leitura ou incluir preto/branco.
- Remoção de preto fixo em números de dois módulos antigos.
- Sombras passam a usar a cor de leitura/base de contraste escolhida pelo usuário; corrigido um ajuste anterior que aplicava cor de texto à sombra.
- O refino substitui cores antigas de texto por cores da paleta, inclusive quando a cor antiga já tinha contraste suficiente.
- O compositor prioriza as cores do usuário. Preto ou branco são usados para leitura somente quando nenhuma das quatro cores alcança contraste de 4,5:1 naquele fundo.
- O manifesto registra a paleta, os ajustes de contraste, a substituição de cores antigas e a quantidade de textos com cor neutra necessária.
- Nenhuma alteração nas conexões, credenciais, parâmetros HTTP ou modelos de IA do workflow.

## Como usar

1. Abra **Nova apresentação** e preencha o briefing.
2. Na etapa **Visual**, escolha **Fundo**, **Texto e base de contraste**, **Destaque** e **Apoio**. Os campos aceitam hexadecimal completo ou o seletor de cor.
3. Confira a prévia e a orientação de contraste; revise o briefing e gere.

A distribuição das cores varia conforme a composição. Páginas alternadas podem usar a base de contraste como fundo. A cor de apoio aparece nos módulos que a utilizam; não é obrigatório aplicar quatro cores em toda página ou todo deck. No exemplo editorial desta validação, três das quatro cores foram utilizadas. Fotografias e texturas mantêm seus pixels originais.

As apresentações já geradas não são recoloridas automaticamente. **Nova versão** permite gerar novamente com outra paleta.

## Validação

| Escopo | Resultado |
| --- | --- |
| Compilação da dashboard | TypeScript e Vite concluídos. |
| Canvas | 10 famílias × 6 paletas × 8 slides = **480 slides conferidos por código**. |
| Contrato de paleta | 60 combinações de normalizador/direção visual: hexadecimal normalizado, paleta preservada e cores contraditórias do agente ignoradas. |
| Contraste | **3.882 elementos de texto** com contraste mínimo de 4,5:1 no fundo calculado. Neutros aceitos apenas quando nenhuma cor da paleta atende. |
| Regressão | Texto, fontes, tamanhos e frames iguais aos obtidos com os seis nodes exportados da produção antes da alteração. |
| Sombras | 11 sombras verificadas, incluindo variantes com imagens. |
| Interface | **87 verificações** em sete cenários, incluindo desktop, telas de 390/320 px, erros, nova versão e paletas claras/escuras/pastéis. |
| Acessibilidade | Nenhuma violação nos recortes de diálogo avaliados por Axe; sem erros de página. |
| Exportações reais | **3 PDFs + 3 PPTXs**, **24 páginas**, 24 miniaturas, sem avisos do renderizador. |
| Cores no PPTX | XML dos slides conferido: cores pertencem às paletas de teste. |
| Inspeção visual | Todas as 24 miniaturas do PDF revisadas: sem cortes ou sobreposições de texto observados. |

Paletas do teste de canvas: marsala/bege, azul/branco, escura/lilás/menta, neon, pastéis e quatro cores idênticas. As duas últimas exercitam as correções necessárias para leitura. As 480 páginas são testes de canvas; somente as 24 páginas dos três exemplos foram renderizadas nesta rodada.

As exportações usaram copy fixa, variantes tipográficas sem fotos e o processador real da VPS, sem chamar o provedor de IA. Esta rodada valida adaptação de cores e exportação; não revalida disponibilidade, cota ou qualidade da resposta do Workers AI. Os HTTP 429 da rodada anterior permanecem documentados em [Briefing guiado](../guided-briefing/VALIDACAO.md).

### Exemplos de exportação

| Composição | Paleta | Arquivos |
| --- | --- | --- |
| Editorial tipográfico | Bege, marrom e marsala | [PDF](artifacts/brutal_editorial-marsala/presentation.pdf) · [PPTX](artifacts/brutal_editorial-marsala/presentation.pptx) |
| Portfólio de criador | Branco, azul e terracota | [PDF](artifacts/creator_portfolio-ocean/presentation.pdf) · [PPTX](artifacts/creator_portfolio-ocean/presentation.pptx) |
| Marca em blocos arredondados | Azul escuro, creme, lilás e menta | [PDF](artifacts/rounded_brand-dark/presentation.pdf) · [PPTX](artifacts/rounded_brand-dark/presentation.pptx) |

## Publicação e recuperação

- Cinco nodes de código atualizados, com hashes da produção conferidos antes da importação.
- Dashboard publicada: `index-CE0gTPpi.js` e `index-CiuLTZOX.css`.
- Backup completo do workflow e da dashboard em `/root/outdeck-release-20261005/palette-adaptation`.
- Workflow v4 preservado como backup.
- Verificação após publicação às 15h03: hashes dos cinco nodes publicados conferidos; parâmetros HTTP, credenciais e conexões iguais aos do backup; webhook v5 registrado, v4 preservado, API e banco disponíveis, processador saudável.
- As provas de renderização usaram três IDs próprios, sem criar apresentações no banco do usuário. Os arquivos foram copiados para este repositório para inspeção e os três diretórios próprios no volume da VPS foram removidos.

### Evidências

- [Resultados de canvas](artifacts/results.json)
- [Resultados das exportações](artifacts/export-results.json)
- [Resultados da interface](../guided-briefing/artifacts/results.json)

Os testes não cobrem todos os briefings possíveis, contraste sobre pixels de fotografias nem a abertura manual no aplicativo Microsoft PowerPoint. O PPTX foi convertido para PDF pelo renderizador existente e as páginas resultantes foram revisadas.
