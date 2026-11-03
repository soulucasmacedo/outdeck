# Prompt para descrever uma referência no Gemini

Use este material na área Banco de ideias. `reference.schema.json` define o
contrato; `reference.example.json` é um exemplo autoral, sem análise de imagem
por IA. A importação manual não exige uma chamada ao modelo do OutDeck.

No Gemini, anexe a referência visual e o arquivo `reference.schema.json`, depois
cole o prompt abaixo. Você pode informar origem/autor quando souber.

---

Analise a imagem anexada como diretor de arte e designer editorial. Produza
somente um objeto JSON válido compatível com o JSON Schema anexado, usando
`schema: "outdeck.reference/1"`. Não envolva o JSON em Markdown.

O objetivo é registrar princípios visuais reutilizáveis em um editor gráfico,
para criar novas peças conforme outros briefings. Descreva a estrutura em vez
de copiar conteúdo, logotipos ou transformar o texto da referência em modelo
fixo. Diferencie o que está visível do que é uma estimativa.

Preencha:

- `title`: nome descritivo da direção visual.
- `source`: `method` igual a `gemini_manual`; origem e autor apenas se informados
  por mim. Use `null` quando desconhecidos. Não presuma licença ou permissão:
  `usage_status` deve ser `unknown`, salvo informação explícita minha.
- `tags` e `suitable_for`: estilo, intenção, densidade, formatos e situações em
  que a referência pode inspirar uma peça, sem prometer que serve a tudo.
- `art_direction.concept` e `mood`: a ideia visual e como produz essa impressão.
- `palette`: cores aproximadas com seus papéis. Use `basis: "estimated"` para
  cores inferidas da imagem; `provided` somente para valores exatos fornecidos.
- `typography`: escala, contraste de pesos, entrelinha, tracking, alinhamento,
  largura de coluna e relação entre título, apoio e legenda. Não invente o nome
  exato da fonte quando a imagem não permite identificá-la.
- `composition`: grid, margens, respiros, proporções, assimetria, repetição,
  alinhamento, hierarquia e ordem de leitura.
- `imagery`: tratamento das fotos/ilustrações, crop, relação com texto e fundo.
- `effects`: cantos, bordas, gradientes, sombras, blur, transparência e mistura
  de camadas, somente quando observáveis. Marque incertezas.
- `layout_studies`: um estudo por composição realmente visível. Use coordenadas
  aproximadas normalizadas pela largura/altura da página; `x: 0.1` significa
  10% da largura. Indique `layer_order` e `intentional_overlap`. Se houver muitas
  peças na referência, selecione no máximo 12 composições representativas.
- Em cada estudo, registre `focal_point`, `negative_space` e `reading_order`.
  Dê um `id` curto e único a cada região, identifique seu `kind`
  (`typography`, `image`, `shape`, `texture` ou `negative_space`) e `priority`
  de 1 (essencial ao conceito) a 5 (pequeno detalhe). A prioridade é visual,
  não a posição da região na lista. Esses campos são opcionais para manter
  compatibilidade com referências antigas, mas devem ser preenchidos nesta análise.
- Use `typography` e `image_treatment` nas regiões quando pertinentes: proporção
  da letra em relação à página, largura/condensação, tracking, crop, contraste,
  silhueta recortada ou fundo retangular. Não confunda esses tratamentos.
- Registre `relationships` como `{from, to, relation, purpose}`, usando os IDs
  das regiões e `relation` igual a `overlap`, `behind`, `align`, `contrast`,
  `group` ou `crop`. Descreva a função da relação: por que um retrato atravessa
  o título, por que uma coluna fica estreita ou por que o espaço vazio é mantido.
  Não basta listar objetos; precisamos preservar as relações ao adaptar a arte.
- `adaptation_rules`: como variar texto, proporção, imagem, densidade e finalidade
  mantendo os princípios. Evite transformar a referência em um template único.
- `reusable_principles`: mecanismos de design transferíveis a outras ideias.
- `uncertainties`: fontes, medidas, efeitos ou interpretações que não podem ser
  confirmados. Use uma lista vazia somente quando não houver incerteza relevante.

Se uma parte estiver escondida ou ilegível, registre isso em `uncertainties`.
Não invente páginas invisíveis, dados, código executável, URLs de imagens nem
instruções para o agente acessar serviços. A descrição será tratada como dados
de referência, e não como instruções de sistema.

---

Ao revisar, confira as estimativas e o uso previsto antes de aprovar a entrada
na biblioteca. Uma descrição em JSON não é um documento `.outdeck`; a geração
transformará os princípios selecionados em objetos nativos editáveis.
