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


## Composição a partir do grafo de referência

`compose_reference_scene` liga regiões reais de um estudo fornecido a texto
original, cor, imagem/SVG declarado ou fragmento vetorial nativo disponível.
O servidor projeta as regiões no formato solicitado, conserva camadas e
relações que realmente se cruzam, e usa o mesmo percurso de permissões,
prévia, hash e aprovação de `compose_scene`. IDs ou estudos inexistentes,
conteúdo ambíguo e regiões essenciais sem conteúdo são recusados. Há overrides
normalizados para recompor uma referência em outra proporção; não há enum de
layouts. A criação sem orientação por referência conserva a cena livre.
Uma instrução explícita para ignorar referências mantém esse percurso livre.

O encaixe tipográfico ocorre **antes** da aprovação e fica no plano salvo.
Texto de exibição pode preencher sua região com medidas reais; manchetes
curtas com quebra automática podem receber até três linhas, sem trocar ou
apagar palavras. Quebras explícitas, `wrap:false`, `typography_policy:strict`
e sangrias declaradas são preservadas. O ajuste comum de overflow reduz no
máximo 35%; alterações maiores exigem reformulação. Cenas antigas sem
intenção conservam a ordem de camadas anterior. Com intenção, textos ficam
à frente por padrão e sobreposições orientam camadas omitidas.

Dois estudos manuais completos, explicitamente identificados, ilustram escala
e construção. Seus fragmentos disponíveis são caixa aberta, seta e lápis
composto por partes nativas; não são um gerador universal de ilustrações.
Fontes exatas escolhidas no catálogo podem usar IDs com ou sem `font:` e
são carregadas com a cena, mesmo sem uma chamada redundante de registro.
Isso usa o catálogo verificado existente de 50 famílias/109 variantes.
Não foram baixadas milhares de famílias nem adicionados provedores.

A resposta real também expôs um defeito do PPTX: imagens SVG passavam pelo
caminho de decoder raster e falhavam. Elas agora usam a composição segura já
existente, com aviso de rasterização do prefixo e preservação das camadas
posteriores suportadas. O SVG continua preservado no documento OutDeck;
o PPTX é híbrido. A regressão verifica os pixels da ilustração e o texto
posterior editável no OOXML.

## Evidência e limite de qualidade desta rodada

Foram usadas as seis novas chamadas de geração autorizadas pelo usuário,
no mesmo contador do staging: 3 tentativas anteriores + 6 = 9/10. Não houve
nova chamada ao Vision nem publicação. O teto não foi reiniciado. As três
rodadas de duas chamadas não entregaram o nível visual solicitado; as duas
últimas também falharam inicialmente no contrato das ferramentas.

A resposta pública final da primeira chamada da última rodada está em
`api/tests/fixtures/design-reference-model.json`. O compilador corrigido
reproduz essa resposta sem editar manualmente a cena: duas pranchetas,
14 objetos nativos, fontes reais, texto ajustado antes da aprovação e nenhuma
segunda resposta na aprovação. Esse replay não é uma nova geração bem
sucedida e não deve ser apresentado como tal. A leitura manual usada neste
ensaio deriva das referências 20, 21 e 27; não equivale a uma análise nova de
todas as 28 imagens por Vision.

Para reproduzir, após compilar API, core e exportador:

```powershell
node ops/design-studio/replay-creative-model.cjs tmp/creative-model-review
```

O diretório deve ser novo. O script recusa rede, salva o plano aprovado e
exporta as sete saídas nativas com recibos, versões, bytes e SHA-256
conferidos. O relatório declara `artistic_acceptance:false`: o cartaz ganhou
escala e estrutura, mas a capa ainda contém um símbolo simples, insuficiente
para a ilustração editorial pedida. Testes geométricos e CI não certificam
essa qualidade artística. A próxima inferência com este compilador requer
saldo adicional explícito, pois as seis chamadas atuais foram consumidas.

Verificação final desta revisão: build TypeScript, 130 testes da API e 11
testes nativos de exportação aprovados, inclusive pixels do SVG no PPTX.
O replay final produziu 11 arquivos nos sete formatos com recibos conferidos.
A suíte nativa conseguiu concluir com a toolchain GNU portátil configurada;
a falha anterior de import library do ambiente Windows não se repetiu.
