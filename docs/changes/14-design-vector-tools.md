# Caneta, pontos e operações booleanas

A ferramenta Caneta cria caminhos na prancheta ativa e desbloqueada. Clique para
adicionar vértices e arraste para criar controles de curvas Bézier. Clique no
primeiro ponto para fechar uma forma; Enter ou o botão de conclusão termina um
caminho aberto, e Esc cancela o desenho. Os caminhos são objetos do documento,
com preenchimento nas formas fechadas e contorno editável.

Selecione um caminho e use Editar pontos para arrastar âncoras e controles.
Os pontos também recebem foco pelo teclado: setas movem um pixel e Shift com
setas move dez. A edição respeita transformações de grupos e bloqueios, e cada
alteração confirmada participa do histórico de desfazer/refazer.

O menu Combinar formas oferece união, subtração, interseção e exclusão da
sobreposição. Selecione exatamente duas formas preenchidas e adjacentes na ordem
de camadas, na mesma prancheta e no mesmo grupo. São aceitos retângulos,
elipses e caminhos fechados, visíveis e desbloqueados, sem efeitos ou modos de
mesclagem. A subtração remove a forma superior da inferior; o resultado herda a
aparência da inferior. Máscaras de grupo não podem ser usadas como operandos.
Retângulos arredondados e elipses são convertidos em curvas Bézier aproximadas.

As operações usam Paper.js 0.12.18, sob licença MIT, apenas para calcular a
geometria. O resultado é um caminho editável no modelo existente e a mudança é
aplicada em uma transação, sem criar um segundo modelo de documento. PNG, SVG,
PDF e PPTX passam pelo exportador do projeto; conforme os recursos usados, o
adaptador PPTX pode rasterizar camadas e registra avisos de fidelidade.
