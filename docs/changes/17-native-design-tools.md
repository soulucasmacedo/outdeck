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

## Verificação em andamento

Testes do pacote cobrem identidade de resize, reabertura, constraints, paths,
fontes, remapeamento de máscaras, hugs aninhados, rotação e pixels neutros.
Testes com o núcleo Rust cobrem multiformato/undo, componentes/overrides,
sincronização após resize, detach e assets de imagem sem composição sucessiva.
Ainda é necessário concluir semântica de texto, recuperação de salvamento,
regressões de navegador e publicação da revisão completa.
