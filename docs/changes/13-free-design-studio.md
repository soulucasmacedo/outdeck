# Composição livre: onze PRs

Esta pilha transforma o agente em um compositor do documento `outdeck.design/1`.
O modelo fornece pranchetas, geometria, hierarquia, texto, caminhos e recursos;
o servidor valida o plano no núcleo Rust, apresenta a direção para aprovação e
constrói os objetos em lotes. PPTX é uma saída do documento, não seu formato fonte.

A sequência de branches e os critérios de cada entrega estão em
[free-design-11-prs.md](../plans/free-design-11-prs.md). A produção não é alterada
pela abertura destes PRs. Eles dependem uns dos outros, na ordem de 1 a 11.

## Recursos implementados

- Pranchetas com dimensões próprias e unidades px/mm/cm/in, inclusive formatos
  diferentes no mesmo documento. Layouts antigos permanecem como compatibilidade;
  `DESIGN_FREE_COMPOSITION=1` exige cenas livres nas novas gerações.
- 50 famílias Google Fonts em seis categorias e 109 variantes estáticas reais,
  com arquivos, pesos, licenças completas e SHA-256 verificados. São cerca de 5 MB
  no servidor; o navegador recebe apenas fontes usadas. O renderer resolve o nome
  interno da fonte para evitar texto invisível quando ele difere do catálogo.
- 300 paletas distintas com papéis semânticos e verificações numéricas de contraste.
  Cores próprias continuam livres; aplicar uma paleta preserva cores sem vínculo.
- Phosphor em seis pesos e ilustrações Flowbite, além de SVG próprio sanitizado.
  Formas SVG simples podem virar paths editáveis; gradientes e efeitos complexos
  permanecem como recurso vetorial. Scripts, entidades e referências externas são
  recusados.
- Referências do próprio usuário, Pexels e texturas configuradas. Uma imagem de
  briefing só vira parte da arte quando o usuário pede sua inserção explicitamente.
- Medição com bytes reais de fonte, ajuste de texto, alinhamento, distribuição,
  grids opcionais e redimensionamento proporcional. A medição auxiliar usa Skia;
  o renderer Rust continua sendo a autoridade visual.
- Chart.js: barras, linhas, pizza, doughnut, radar, polarArea, scatter e bubble;
  misturas de barras/linhas, preenchimentos, eixos e cantos. Dados e configuração
  ficam no projeto e podem ser alterados pelo agente. Valores fictícios exigem
  autorização explícita e recebem legenda visível.
- Estilos vinculados e componentes com instâncias e sobrescritas, preservando
  conteúdo manual. Desfazer/refazer explícito reutiliza o histórico real.
- Construção em lotes de dez objetos, recibos/SSE, retomada sem duplicação e revisão
  estrutural de recursos, limites, métricas de texto, contraste e repetição.
- Exportação pelo chat em PNG/JPEG/WebP/SVG/PDF/PPTX/OutDeck. Comandos claros não
  gastam inferência. Várias páginas de imagem geram ZIP; vários formatos geram
  downloads separados. O usuário recebe versão, validade e avisos reais.

## Downloads e armazenamento

O download só aparece depois de confirmar versão, tamanho e SHA-256 do arquivo
produzido pelo exportador nativo. Os arquivos ficam em
`OUTDECK_STORAGE_ROOT/design-exports`, separados dos originais, com acesso autenticado
e restrito ao ator/documento que pediu a exportação. Expiram em 24 horas, com limite
de 64 MB por arquivo e 256 MB para o cache inteiro. A limpeza só remove entradas
expiradas desse cache, sem tocar imagens, documentos ou backups.

O histórico da tarefa guarda até vinte comprovantes; reabrir o chat restaura os
botões. Links expirados pedem uma nova exportação. O painel de exportação existente
continua disponível sem precisar desse cache.

## Configuração e compatibilidade

Habilitar em staging com `DESIGN_STUDIO_ENABLED=1`, `DESIGN_FREE_COMPOSITION=1` e
`DESIGN_ART_DIRECTION_APPROVAL=1`, depois das migrations existentes 003–006. Não há
migration nova nesta pilha. O Docker inclui as fontes e as ilustrações e define
seus caminhos; desenvolvimento local usa os diretórios do repositório.

O PR final atualiza Zod e dependências transitivas apontadas pelo audit. Os contratos
legados importam explicitamente `zod/v3`, enquanto as extensões usam `zod/v4`, seguindo
o [mecanismo oficial de compatibilidade](https://zod.dev/v4/versioning).

## Verificação e limites

A suíte local combinada passou 104 testes de API/contratos/exportação HTTP. O renderer
passou oito testes de pixels, incluindo divergência entre nome interno e catálogo.
O navegador executou a criação livre de duas artes (900×1200 e 1200×675), com fonte
Space Grotesk, SVG com gradiente, Chart.js, aprovação persistida, alteração de título,
download privado PDF e ZIP restaurado após recarga e layout mobile. As sete saídas
nativas tiveram SHA-256 conferido. API e frontend compilam; `npm audit --omit=dev`
da API não reporta vulnerabilidades no lock final.

Modelos, autenticação e persistência de banco são simulados no smoke local; núcleo,
recursos, Chart.js, exportador e renderer WASM são reais. Nenhuma chamada de IA foi
feita nesta implementação. Isso valida execução/contratos, sem afirmar que a qualidade
criativa de um modelo real foi comparada. A CI inclui a aceitação de banco isolado
já existente e o novo smoke de composição livre.

A revisão para homologação também permite conversar sobre uma direção pendente
sem perder a proposta, limita perguntas a ferramentas de leitura, impede copiar
o briefing inteiro como título e dá nome a projetos novos ao aprovar a cena livre.
Uma homologação pode definir `DESIGN_AI_ACCEPTANCE_MAX_CALLS` (1–100) e
`DESIGN_AI_ACCEPTANCE_LEDGER` sob o storage privado, com `DESIGN_STUDIO_ACCEPTANCE=1`.
Cada tentativa é reservada atomicamente antes do HTTP e continua contando em caso
de falha ou reinício. A produção não recebe esses parâmetros de homologação.
`refresh.py --acceptance-round <nome>` mantém o mesmo ledger entre revisões;
uma rodada nova só deve ser usada para um orçamento adicional autorizado.

O primeiro aceite real usou quatro requisições e confirmou criação, título,
edição global e sete exportações. A inspeção visual encontrou símbolos ausentes
nas fontes. O compositor agora verifica os mapas Unicode `cmap` antes de propor
a cena; a revisão também reporta esses glifos, e o agente usa vetores para ícones.
Esse diagnóstico não é uma revisão visual por IA nem uma garantia estética.
Gráficos registrados antes de `compose_scene` mantêm os vínculos de configuração
e dataset ao entrar na cena, permitindo encontrá-los e editá-los depois.
Uma continuação natural de geração ainda sem plano, como “continue a criação a
partir do briefing”, retoma a conta de geração e preserva o pedido original.
Respostas textuais excessivas e sem ferramentas são identificadas como saída
inválida do modelo, preservando o briefing; raciocínio em tags abertas também
é removido da resposta pública e do diagnóstico de homologação.

Os limites de 12 pranchetas por plano, 250 objetos por prancheta e 100.000 pixels
lógicos por dimensão protegem recursos; exportações têm limites menores próprios.
Isso não promete paridade com Illustrator. A revisão é estrutural, sem inspeção
visual por IA e sem correção automática destrutiva. Máscaras avançadas e operações
booleanas não foram acrescentadas nesta pilha.

Chart.js é rasterizado na exportação; não é gráfico nativo editável no PowerPoint.
PPTX mantém objetos comuns editáveis e rasteriza efeitos incompatíveis, com avisos.
O arquivo `.outdeck` conserva referências aos recursos do servidor; ainda não é
um pacote portátil com todas as imagens e fontes incorporadas. SVG simples é
editável; um SVG complexo importado continua sendo um recurso vetorial.
