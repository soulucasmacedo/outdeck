# Validação real de fotografia e direção editorial

Foram executadas as quatro chamadas autorizadas na conta de geração do
staging. O mesmo histórico passou de 12 para **16 tentativas totais**, sem
reinício. Houve duas buscas reais no Pexels, uma resposta de protocolo sem
ferramenta executável e uma proposta `compose_scene`. A execução original
não chegou à aprovação por incompatibilidades de contrato. Não houve
chamada ao Vision nem publicação em produção.

As fontes Archivo Narrow e os IDs de fotos escolhidos eram reais. Os defeitos
encontrados foram a interpretação de “duas páginas” como seis, `font_id:null`
em um campo opcional, `dominant_medium:"typography + image"` e aliases locais
enviados como `asset_id`. O código agora entende quantidades por extenso,
inclusive em revisões, sem deixar “uma página interna” substituir o total
expresso antes. Trata o campo opcional nulo como ausente, a combinação de
mídias como `mixed` e resolve apenas aliases declarados exatos, preservando
IDs nativos existentes. Não adivinha fotos, fontes ou URLs.

O transporte filtra enquadramento de canais do provedor e conserva apenas
texto final público. Sintaxe de chamada dentro de texto não vira comando.
Uma resposta de protocolo sem chamada nativa falha explicitamente, sem retry
automático. As regressões usam conteúdo sintético para verificar essa filtragem;
o fixture público conserva somente propostas e resultados de busca.

## Resultado visual e nova verificação

O primeiro replay das chamadas executáveis, depois das correções de contrato,
produziu duas páginas com cinco objetos nativos. Não houve alteração manual
da cena nem nova inferência. O recorte BiRefNet da foto 5036161, de John Rae
Cayabyab, funcionou; a segunda imagem foi a foto 17871515, de Mert Coşkun.

**O resultado continuou abaixo da referência.** A palavra da capa ficou
pequena e o sujeito separado dela, embora o plano declarasse a pessoa
atravessando o título. A página interna ficou básica. A aprovação estrutural
anterior não encontrava esse problema porque os quadros se sobrepunham,
enquanto a tinta das letras e o primeiro plano real não se encontravam.

O novo preflight compara limites conservadores dos glifos reais, obtidos do
exportador nativo, com os limites do matte projetados por `fit` e `crop`.
Quando essas áreas são disjuntas, rejeita a promessa de sobreposição antes
da proposta. Não muda o layout nem acrescenta elementos para fazer a cena
passar. Não classifica a peça como boa porque as áreas se cruzam. Efeitos
ou transformações que não consegue medir ficam para inspeção visual;
essa checagem não é um crítico de imagens ou aceite artístico.

O replay com o novo preflight recusa exatamente a proposta registrada com
`COMPOSITION_VISIBLE_OVERLAP_MISSING`, sem criar objetos no documento.
As duas imagens do primeiro replay são evidência histórica do problema,
não uma nova geração aceita. Os estudos manuais de três páginas da entrega
anterior permanecem separados desse resultado do modelo.

## Reprodução e validação

`api/tests/fixtures/design-photographic-model.json` preserva as respostas
executáveis 1, 2 e 4 e os metadados públicos das buscas. A resposta 3 não tem
comando nativo executável e não é promovida a ação por interpretação de texto.
Com as fotos locais `pexels-5036161.jpg` e `pexels-17871515.jpg`, o worker
configurado e API/core/exportador compilados:

```powershell
node ops/design-studio/replay-photographic-model.cjs tmp/photographic-review CAMINHO_DAS_FOTOS
```

Use uma saída nova. O replay recusa rede e chamadas de IA; o resultado atual
esperado é `rejected_before_approval`, com o motivo no `report.json`. Não
confundir a rejeição de uma composição ruim com falha do próprio teste.

Validação local: 155 testes da API, incluindo quantidade por extenso,
transporte, aliases exatos, limites de glifos/matte e recusa antes de mutação.
O replay usa segmentação CPU real; os testes unitários de matte usam geometria
sintética e não medem a qualidade do modelo de recorte.

O saldo de geração autorizado está consumido em 16 tentativas. O gargalo
observado continua sendo o planejamento da composição e sua revisão visual.
Disponibilidade das ferramentas e CI não demonstram o nível artístico pedido.
