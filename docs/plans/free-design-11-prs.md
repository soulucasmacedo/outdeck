# Text-to-design: onze entregas encadeadas

Base: `feat/workspace-redesign`, após PR #14. Documento fonte: `outdeck.design/1`.
Os PRs são encadeados, com código e testes, e permanecem separados para revisão.
Nenhuma chamada real de IA é necessária para validar os contratos e o editor.

| Ordem | Branch | Entrega e aceite |
|---|---|---|
| 1 | feat/free-design-01-scene | Cena livre declarativa, validada no Rust, proposta persistida e execução sem layouts obrigatórios. Objetos, efeitos, paths e grupos editáveis. |
| 2 | feat/free-design-02-formats | Dimensões explícitas em px/mm/cm/in, proporção e pranchetas com tamanhos distintos. Exportação continua limitada pelos limites técnicos documentados. |
| 3 | feat/free-design-03-fonts | 50 famílias Google Fonts variadas, variantes reais, pesquisa e registro pelo agente, download sob demanda com licença/hash e suporte no renderer/exportador. |
| 4 | feat/free-design-04-palettes | 300 combinações distintas, classificação e contraste verificável; pesquisa e aplicação em objetos autorizados. Cores customizadas continuam livres. |
| 5 | feat/free-design-05-svg | Catálogos Phosphor/Flowbite e geração de SVG a partir de vetores nativos, com recursos licenciados, recoloração e validação. |
| 6 | feat/free-design-06-media | Ferramentas para registrar e inserir imagens do usuário/referências, Pexels e texturas, preservando origem e autorização. |
| 7 | feat/free-design-07-layout | Alinhar, distribuir, organizar grids opcionais e redimensionar/recompor objetos com medições e escopo explícito. |
| 8 | feat/free-design-08-charts | Chart.js com dados/configuração persistidos, gráficos editáveis pelo agente, renderização determinística e exportação híbrida. |
| 9 | feat/free-design-09-styles | Estilos e componentes reutilizáveis, alterações vinculadas e ferramentas de histórico com respeito a bloqueios/edição manual. |
| 10 | feat/free-design-10-review | Revisão estrutural de problemas, progresso por objetos e recuperação de geração interrompida sem duplicar conteúdo. |
| 11 | feat/free-design-11-delivery | Exportação pelo chat, recibos/downloads autenticados, formatos alternativos e aceitação da pilha completa. |

Fontes começam com uma seleção curada de 50 famílias, sem alegação de ranking de
popularidade. Pesos e itálicos são variantes reais; não simular bold. O catálogo
completo pode ser sincronizado futuramente pela Google Fonts Developer API.

Chart.js renderiza em Canvas. Os dados e a configuração permanecem editáveis no
projeto, e a saída visual pode ser rasterizada na exportação híbrida. Isso não é
equivalente a um gráfico nativo editável dentro do PowerPoint.

Cada entrega registra seus testes e limitações. Abrir um PR não equivale a
publicar; a produção atual permanece intacta durante a construção desta pilha.
