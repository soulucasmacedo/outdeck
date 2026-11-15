# Ferramentas de design a partir do inventário do NotAbstract

Referência: `docs/notabstract-inventario-features-2026-11-14.md`.

Esta implementação usa operações nativas e metadados versionados. Constraints,
Auto Layout e componentes produzem frames, paths e runs explícitos; o documento
continua em `outdeck.design/1`. Não há outro renderer para essas ferramentas.

## Redimensionamento

`planArtboardResize` é a implementação compartilhada usada pelo editor e pelas
ferramentas do agente. Oferece constraints start/end/center/scale/stretch por
eixo, contain, canvas e cópia em vários formatos. Os IDs de pais e máscaras
são remapeados; o crop da fonte permanece intacto. Fonts, letter spacing,
coordenadas de paths, gradients, strokes e efeitos escalam com a geometria.
Uma chamada produz uma transação com uma inversa. Dimensões idênticas no modo
in-place produzem zero operações, inclusive após JSON/save/reopen.

## Auto Layout

`outdeck.layout` versão 1 configura direção, gaps por eixo, padding, alinhamento,
wrap, hug e ordem. `outdeck.layoutChild` configura grow, alinhamento próprio e
posição absoluta. A resolução é síncrona e converge grupos aninhados antes de
salvar. Filhos rotacionados são posicionados pelo bbox; expandir/esticar um
filho rotacionado é recusado. Máscaras ficam fora do fluxo. Alteração inicial,
reflow, atualização de componentes e snapshots pertencem ao mesmo receipt.

## Imagem

O original é um asset imutável. `adjust_image` produz um PNG derivado pelo
pipeline único `adjustImagePixels`; viewport, preview e exporters consomem os
mesmos bytes. Não existem fórmulas independentes de preview WebGL e export.
Os controles neutros devolvem o asset original, sem reencode. A interface
oferece luz, cor, claridade, comparar enquanto pressionado, reset, curvas por
canal e oito faixas HSL com pesos contínuos. Curvas usam interpolação cúbica
sem overshoot e LUTs determinísticas. Nenhum provedor de IA é usado.

## Componentes

Masters e instâncias mantêm subárvores reais no documento. Instanciar remapeia
máscaras e pais; detach conserva o desenho atual. A sincronização respeita a
escala da instância, overrides explícitos, bloqueios e alterações manuais.
Snapshots com ordenação canônica distinguem uma edição real da normalização
do core. As instâncias são atualizadas na transação da edição do master.

## Texto e salvamento

A edição no canvas mantém runs e permite fonte real, negrito, itálico,
sublinhado e tachado por seleção. Colar usa texto simples; composição IME,
Enter, Escape e Ctrl+Enter têm tratamento próprio. Decorações versionadas
alimentam o SVG canônico e atributos editáveis do PPTX. Os modos de caixa
são fixa, largura automática e altura automática medida nos bytes da fonte.
O canto escala todos os runs e os filhos; a lateral refaz as linhas.
Estilos nomeados podem ser criados, aplicados e propagados pela interface.

O salvamento mantém operation_id nas tentativas após falha de conexão, usa
o receipt persistido e separa resultado incerto de conflito. Antes do pedido,
grava cópia local versionada e verifica seu SHA-256. A recuperação oferece
confirmar o pedido ou salvar a edição como cópia. Respostas de outra abertura
não substituem o documento atual. Atalhos mantêm a proteção de campos/IME.

## Verificação

Testes do pacote cobrem identidade de resize, reabertura, constraints, paths,
fontes, remapeamento de máscaras, hugs aninhados, rotação e pixels neutros.
Testes com o núcleo Rust cobrem multiformato/undo, componentes/overrides,
sincronização após resize, detach e assets de imagem sem composição sucessiva.
O smoke do navegador cobre texto multilinha, catálogo e pesos reais,
preservação de runs, formatação da seleção, tamanho automático e resize/undo.
A integração com PostgreSQL verifica efeitos derivados, idempotência e uma
única inversa para layout e componentes. A CI reconstrói renderer/exporters
para verificar decorações em pixels e OOXML. Não foram feitos testes reais
de geração por IA. A aceitação artística do agente continua dependendo deles.

## Limites desta entrega

Não se portam o falso super-resolution, booleanos quebrados, progresso fictício,
módulos mortos nem implementações de PIX inválidas. Esta entrega trata os
quatro recursos destacados e as prioridades de layout, texto e salvamento.
As demais ideias do inventário continuam documentadas, sem serem apresentadas
como recursos concluídos. O pipeline de imagem usa PNG derivado: é determinístico
e consistente, mas uma imagem grande exige processamento no servidor. Operações
são limitadas a 500 alterações, e sincronização a 20 instâncias de 200 objetos.
