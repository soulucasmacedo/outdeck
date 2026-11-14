# Guias e ajuste no Design Studio

Ao mover objetos, o canvas aproxima bordas e centros da seleção às bordas e ao
centro da prancheta e dos objetos visíveis. A tolerância é de seis pixels na tela,
independentemente do zoom. As caixas são calculadas no espaço do mundo, incluindo
rotações e grupos. Objetos bloqueados podem servir como referência; objetos
ocultos e descendentes da seleção não servem. A barra do canvas permite desligar
o ajuste e informa a largura e altura da seleção em pixels lógicos.

O ajuste acontece ao mover; redimensionamento, distâncias iguais e guias manuais
continuam para uma etapa posterior. O movimento final é uma transação normal,
com a mesma verificação de versão e desfazer/refazer do editor.
