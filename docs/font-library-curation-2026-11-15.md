# Biblioteca de fontes: seleção de 100 famílias

A seleção fornecida foi incorporada integralmente: 20 famílias Sans serif, 20 Serifadas, 20 Display, 20 Cursivas/manuscritas e 20 Monoespaçadas. As 17 outras famílias da biblioteca anterior permanecem disponíveis. O catálogo contém 117 famílias e 414 variantes TrueType estáticas verificadas.

As categorias e posições de popularidade foram conferidas nos [metadados públicos do Google Fonts](https://fonts.google.com/metadata/fonts). Bebas Neue fica em Sans serif; Gabarito, em Display. Popularidade é uma fotografia dos metadados de importação, não uma ordem fixa do produto. O catálogo registra data, hash da fonte de metadados e revisão do [repositório oficial](https://github.com/google/fonts). As licenças de cada família ficam disponíveis pela API.

## Compatibilidade e pesos

- Os 109 IDs de variantes anteriores conservaram arquivos, tamanhos e SHA-256. O teste `font-legacy-lock.json` protege os projetos existentes contra mudanças acidentais de glifos ou métricas.
- Foram acrescentados 305 arquivos estáticos. O editor usa os mesmos bytes que o núcleo nativo e os exportadores.
- Foram omitidos 47 estilos anunciados nos metadados que não foram servidos como instâncias estáticas correspondentes: alguns arquivos declarados como 100/200 tinham classe OpenType 250/275, e duas instâncias 1000 de Nunito não foram fornecidas. O motivo fica registrado em `omitted_styles`. A biblioteca oferece somente variantes verificadas, sem inventar um peso inexistente.
- Todas as 100 famílias selecionadas passaram pela verificação de glifos para texto em português.

## Experiência e agente

O seletor abre a biblioteca inteira, com cinco filtros de categoria, busca, famílias agrupadas e prévia dos bytes reais da fonte selecionada. A prévia carrega somente uma variante por vez e libera o FontFace anterior. Ao mudar de família, o seletor procura preservar o peso e o estilo atuais entre as variantes disponíveis.

O limite antigo de 50 famílias foi removido da API e das ferramentas. `GET /design/fonts?limit=all` retorna toda a biblioteca. `search_fonts` aceita categoria e limite; o agente recebe um diretório compacto com todas as famílias e exemplos de variantes, mantendo o contexto de composição pequeno.

Nomes compostos são identificados por inteiro: Roboto Mono não vira Roboto, e Roboto Slab mantém seu papel serifado. A categoria antiga `condensed` continua funcionando como filtro de compatibilidade para as cinco famílias já existentes.

## Validação sem inferência

Os testes verificam a seleção completa, categorias, licenças, pesos OpenType reais, cobertura de português, imutabilidade das variantes anteriores, descoberta por HTTP/ferramentas e renderização nativa. O ensaio no navegador aplica Pacifico, verifica a prévia e os pesos disponíveis, depois segue a edição com Inter e preserva os trechos de texto. Nenhuma requisição real ao agente ou aos provedores de IA é necessária.

Para ampliar novamente, edite `api/src/services/design-font-curation.json` e execute `node api/scripts/build-design-font-catalog.cjs --fetch-public-font-metadata`. O importador preserva variantes existentes e só publica o catálogo depois de verificar todos os recursos e licenças.
