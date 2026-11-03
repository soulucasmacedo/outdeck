# Direção de arte, anatomia visual e recursos declarativos

Uma referência rica perdia regiões e relações antes de chegar ao agente. A
criação livre também exigia consultas intermediárias para registrar cada fonte
ou imagem. Isso favorecia o uso da fonte padrão e composições simples, apesar
dos recursos já disponíveis no motor.

## O que muda

- Análises visuais podem incluir anatomia: regiões proporcionais, prioridade,
  escala tipográfica, tratamento de imagem, foco, ordem de leitura, espaço
  negativo e relações de camada. Leituras antigas continuam válidas e são
  reutilizadas sem uma nova chamada ao Vision.
- Os estudos e regiões enviados ao agente são selecionados por relevância,
  proporção e importância, com limites de contexto e indicação de omissões.
  Regiões importantes no fim do arquivo não são descartadas por posição.
- A criação livre recebe um contrato próprio de direção de arte. As receitas
  antigas deixam de impor subtítulos e cartões a pôsteres. Vocabulários de
  composição e variantes reais de fontes são sugestões, sem coordenadas ou
  layouts obrigatórios. A intenção explícita do usuário prevalece sobre estilos
  de referências anteriores.
- `artboard.intent` liga ideia, foco, leitura, sobreposição e adaptação de
  referências aos IDs reais dos objetos. O documento conserva essa intenção,
  e o hash da proposta também a protege.
- A prévia recusa texto que não cabe, atribuições inventadas, fontes ausentes,
  fotografia prometida sem imagem e ordem de camadas que contradiz o plano.
  Colisões de quadros de texto são avisos; sobreposições declaradas permanecem
  possíveis. A revisão é geométrica e tipográfica, não um julgamento artístico
  por Vision.
- Fontes, SVGs originais, fotos pesquisadas e texturas podem ser declarados
  dentro de `compose_scene`. A aprovação reaproveita os recursos e a cena
  resolvidos, sem nova decisão de estilo ou importação de foto.
- Pesquisas de fotos no mesmo turno acumulam os IDs autorizados, permitindo
  compor com imagens de mais de uma busca. IDs não pesquisados continuam
  recusados. Anexos usados como inspiração só viram arte mediante pedido
  explícito do usuário.
- O SVG intermediário usa a mesma família interna no texto e no vínculo da
  fonte incorporada. Isso corrige nomes de catálogo diferentes dos nomes nos bytes, como DM Sans e
  DM Sans 9pt, sem depender da fonte instalada no computador. O nome também
  precisa estar entre aspas na propriedade CSS do texto: o token numérico
  `9pt` sem aspas fazia a família ser recusada e o texto desaparecer. A
  regressão verifica pixels visíveis e o vínculo com a fonte incorporada.
  A exportação SVG final continua convertendo texto em contornos vetoriais
  com esse catálogo explícito, para portabilidade sem fontes instaladas.

## Exemplo de recursos na cena

```json
{
  "resources": {
    "fonts": ["gf-anton-400-normal", "gf-ibmplexmono-400-normal"],
    "svgs": [{"id": "mark", "svg": "<svg viewBox=\"0 0 100 100\"><path fill=\"#DD4B19\" d=\"M0 0H100L50 100Z\"/></svg>"}],
    "images": [{"id": "hero", "source": "pexels", "source_id": "ID_REAL_DA_BUSCA"}]
  }
}
```

Os textos usam `font_id: "font:gf-anton-400-normal"`; imagens usam
`asset_ref: "hero"` ou `asset_ref: "mark"`. Os aliases são resolvidos para
IDs reais antes da aprovação. O servidor valida catálogo, bytes, autorização,
SVG e conflitos, preserva os recursos existentes e guarda as operações junto
do plano. Só aplica essas operações ao documento durante a execução aprovada.

Uma criação tipográfica pode, assim, escolher fontes e compor numa resposta.
Uma criação fotográfica pode buscar e compor em duas, sem uma terceira apenas
para registrar a foto. Isso é uma possibilidade do protocolo, não uma garantia
de consumo para qualquer briefing: erros e planos maiores podem exigir correção.

## Compatibilidade e verificação

Não há migration. Os novos campos de referência e da cena são opcionais na
leitura; propostas antigas continuam executáveis. Novas chamadas de criação
livre descrevem a intenção no schema de ferramenta. Ações locais de texto,
edições globais, permissões, conflitos e aprovação versionada permanecem.

O contrato JSON da biblioteca e o prompt manual do Gemini foram atualizados.
`api/tests/design-creative.cjs` cobre chegada da anatomia ao agente, prévia,
correção limitada, hash/execução exata e fonte declarada aplicada apenas após
aprovação. `design-scene-resources.cjs` cobre resolução, replay, proveniência,
conflitos e autorização de recursos sem subprocessos ou provedores reais.

Verificações locais desta entrega: build TypeScript, 116 testes da API,
nove testes de pixels do renderer e cinco testes HTTP de exportação passaram.
O exportador foi recompilado com a toolchain GNU portátil já existente, em modo
offline. Os três estudos nativos foram renderizados novamente depois da
correção da fonte, sem erros, texto cortado ou colisões no relatório local.

`node ops/design-studio/creative-benchmark.cjs` produz três estudos manuais com
objetos nativos, medidas reais e PNGs do exportador. Esses estudos demonstram
composição e recursos do motor; **não são resultados do agente** e não equivalem
ao aceite visual solicitado pelo usuário.

Ainda é necessário demonstrar a qualidade com o modelo real e comparar as
renderizações com as referências. Nenhuma alteração de prompt, teste estrutural
ou CI aprovado, isoladamente, comprova o nível artístico pretendido.

Máscaras arbitrárias, remoção automática de fundo e geração fotográfica não
foram adicionadas. Fotos, imagens transparentes fornecidas, crop, vetores,
gradientes, grupos, texturas e mesclagem podem ser combinados com as ferramentas
atuais. O agente recebe essa diferença explicitamente para não prometer um
tratamento que não produziu.
