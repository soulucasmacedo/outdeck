# Fotografia, máscaras e tipografia de produção

O agente podia importar fotos, mas não construir um recorte real nem colocar
uma fotografia dentro de letras editáveis. A criação agora tem ferramentas
para preparar esses materiais e compor o documento nativo com eles.

## Recursos disponíveis

- `remove_background` e `resources.images.remove_background` executam
  segmentação BiRefNet General Lite em CPU. O resultado é um PNG com alfa,
  dimensões, limites do primeiro plano, avisos de separação e origem preservada.
  O original continua registrado. Não há inferência externa paga nessa operação.
- Grupos têm uma máscara de alfa ou luminância, opcionalmente invertida. A
  máscara é um filho direto e pode ser texto editável, imagem, vetor ou grupo.
  Ela não aparece como uma camada de conteúdo. Core, renderers e Inspector
  usam o mesmo contrato; referências inválidas são recusadas atomicamente.
- `create_mask`, `set_mask`, `remove_mask` e `set_compositing` permitem editar
  essas relações. A composição usa blend modes e rampas reais de Blend If,
  preserva efeitos não relacionados e respeita bloqueios e alcance autorizado.
- `convert_text` transforma glifos da fonte registrada em paths nativos ou
  PNG transparente. Há preenchimento e contorno real, inclusive `fill:none`.
  O texto original é preservado para restauração; a operação não simula
  curvas com uma imagem. `text_rendering` permite preparar a conversão dentro
  da cena antes da aprovação.

A criação livre mantém `compose_scene`, mesmo quando há referências. A
adaptação de estudos por `compose_reference_scene` continua opcional. O contexto
informa se o serviço de recorte está disponível; o agente não pode prometer
essa operação em um ambiente sem configuração. A direção distingue seleção
de fotografia, relação de planos, legibilidade e ritmo entre páginas, sem
obrigar toda peça a usar o mesmo efeito ou layout.

## Preparação e aprovação

Fontes, fontes de imagens autorizadas, recortes e curvas são preparados antes
da proposta. A aprovação usa as operações exatas armazenadas com o hash do
plano. Não repete busca, importação, segmentação, conversão ou inferência.
Grupos mascarados e seus filhos entram na mesma transação, evitando uma
referência incompleta entre lotes. Cenas sem máscaras mantêm o progresso e a
retomada em lotes anteriores.

A remoção mantém a identificação da fonte, fotógrafo, URL e hash do original.
O worker aceita somente bytes, verifica o SHA-256 do modelo e limita tamanho,
pixels, concorrência e refinamento de borda. A API verifica o PNG e amostra o
alfa real antes de registrar a derivada. Configuração e execução local estão
em [ops/design-images/README.md](../../ops/design-images/README.md).

## Renderização e exportação

O compositor aplica a máscara ao conteúdo antes da opacidade/efeitos do grupo.
Alfa, luminância, inversão e texto vivo são verificados por pixels. SVG suporta
máscaras não invertidas; inversão e Blend If usam o compositor raster quando
o formato vetorial não consegue expressá-los, com aviso no recibo. PPTX mantém
o contrato híbrido e os textos posteriores suportados editáveis. `.outdeck`
mantém todas as camadas e máscaras, mas ainda referencia assets do servidor.

A linha de base também considera o limite superior real dos glifos. Acentos
de capitais grandes deixam de ser cortados pela hipótese fixa de 0,82 em.
Uma regressão compara a quantidade de tinta com o texto no topo e deslocado
para dentro da prancheta, sem depender apenas do SVG gerado.

## Evidência e limite artístico

O ensaio local usou uma foto real do Pexels, do fotógrafo Orhan Pergel
(17849411). A primeira segmentação levou 19,4 s em CPU e produziu um PNG de
867 × 1300, com 60,8% dos pixels transparentes. Cabelo e camisa foram
inspecionados sobre fundo claro e na composição final. Isso não mede qualidade
universal de recortes nem reconstrói partes ocultas pela fotografia original.

`ops/design-studio/production-art-specimen.cjs` prepara três páginas nativas:
retrato entre palavra preenchida e contorno, arquitetura dentro de texto vivo
e fotografia integrada por Multiply/Blend If. Requer as fotos autorizadas em
dois diretórios de entrada, cada um com `pexels-search.json` e os JPEGs
`pexels-ID.jpg`. IDs usados: retrato 17849411; arquitetura 16130244 e 17550471.
Após configurar o worker e compilar API/core/exportador:

```powershell
node ops/design-studio/production-art-specimen.cjs tmp/production-art-review CAMINHO_RETRATO CAMINHO_ARQUITETURA
```

Use um diretório de saída novo. O script confere SHA-256 e recibos nos sete
formatos e preserva créditos, proposta e eventos. O modelo da proposta é uma
fixture determinística: **é um ensaio manual de integração, não um resultado
autônomo do agente**. O relatório declara `artistic_acceptance:false`.

Validação: 148 testes da API; oito contratos do core; 12 testes de pixels do
renderer; 12 testes de exportação; quatro testes offline do worker e build do
frontend. Os testes offline do worker usam logits sintéticos e verificam
contratos, não qualidade de segmentação. CI não certifica direção de arte.

As três chamadas adicionais autorizadas depois das seis anteriores também
foram consumidas: o mesmo contador agora contém 12 tentativas ao todo. Não
houve chamada ao Vision, reinício de contador ou publicação em produção. Uma
nova avaliação autônoma com essas ferramentas precisa de saldo adicional
explícito. O worker foi executado localmente; sua ativação no servidor ainda
é uma etapa operacional separada. O nível artístico pedido continua aberto
até haver resultados reais do agente comparados com as referências.
