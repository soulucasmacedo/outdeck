# Criação orientada pelo pedido, com planejamento e retomada

O caso de regressão é um pedido real de carrossel com sete slides, texto por slide, paleta HEX e direção retrofuturista. A versão anterior não reconhecia `CONTEÚDO POR SLIDE`, confundia textura de filme com composição cinematográfica e tentava gerar a cena inteira em uma resposta. O pedido terminou em timeout, sem proposta nem páginas.

## Comportamento implementado

1. O servidor extrai texto-fonte com referências estáveis e associa conteúdo explicitamente numerado à sua página. A seção de design fica fora do texto exibido. Também reconhece instruções informais como `Slide 1: ... Slide 2: ...`.
2. Antes da composição, o modelo recebe somente `plan_creation`. O contrato organiza entendimento, suposições, exigências citadas literalmente, direção visual e narrativa por página. Pedidos vagos permitem decisões editoriais; escolhas explícitas e fatos fornecidos permanecem restrições.
3. O servidor verifica quantidade, sequência, referências existentes, cobertura completa, página de cada unidade e paleta fornecida. Uma exigência citada precisa existir no pedido: descrição inventada não vira evidência.
4. O planejamento salvo congela a narrativa. `compose_scene` recebe apenas as próximas páginas, em lotes de até três. Os recursos mantêm seus aliases; uma imagem/SVG anterior não pode ser substituída silenciosamente.
5. Antes de salvar um lote, o servidor executa o núcleo nativo e verifica recursos, glifos, encaixe tipográfico, texto efetivo, papéis tipográficos e relações de composição. Um lote inválido continua pendente para correção.
6. A proposta completa reúne todos os lotes. A aprovação continua vinculada à cena compilada e à versão do documento; aprovar não chama o modelo para decidir tudo novamente.
7. Timeout ou limite de etapas preservam os lotes validados. `continue` retoma as páginas pendentes. Progresso parcial não é anunciado como entrega concluída.

O caso de sete páginas usa quatro respostas de modelo: planejamento + páginas 1–3 + páginas 4–6 + página 7. Buscas de recursos e correções podem exigir etapas adicionais. O limite operacional existente continua valendo; não há chamadas ilimitadas.

## Direção de arte e contexto

- Uma direção de design nomeada prevalece sobre palavras incidentais no texto. `Grão de filme` não seleciona composição cinematográfica.
- HEX explícitos entram na direção, em vez de apenas ativar uma flag enquanto se gera outra paleta.
- Fontes de título e de corpo mantêm papéis separados. Fontes pedidas mas ausentes exigem alternativa disponível com função equivalente; o agente deve informar a substituição nas suposições.
- As direções amostradas são sugestões. O planejamento pode escolher outra linguagem pelo significado do pedido. Continuação de uma identidade existente permanece uma instrução a preservar.
- O catálogo enviado é uma seleção compacta. O catálogo completo continua disponível em `search_fonts`. Depois de um checkpoint, cenas anteriores não são reenviadas integralmente a cada lote.

## Validação e limites

Os testes usam respostas e transportes simulados, contratos reais e o núcleo nativo. Incluem o pedido original, textos informais, perda de conteúdo, troca de página, contradições de quantidade, evidência inventada, troca de paleta, timeout, aprovação sem inferência e retomada de lote inválido. Nenhuma requisição a modelos reais foi autorizada para esta validação.

O ensaio na VPS usa Fastify, uma cópia isolada do PostgreSQL e prévias nativas reais. Ele encontrou uma diferença importante em relação à memória: JSONB reordena chaves. Identidade do plano e comparações de direção/recursos agora usam serialização estrutural estável. A regressão reproduz a reordenação antes da retomada. No ensaio, os sete slides conservaram o conteúdo por página após timeout e aprovação, com sete prévias reais e zero chamadas externas de IA.

Esses testes demonstram o comportamento da orquestração e das proteções. Não demonstram compreensão perfeita de qualquer frase nem qualidade artística de um modelo real. O mapa de exigências registra uma interpretação; não prova sozinho que todo detalhe visual foi realizado. A criação produz prévias nativas para revisão da proposta; não confundir isso com julgamento visual por IA. A verificação JSON + capturas das edições existentes continua preservada.

O projeto vazio que originou a análise não é regenerado por esta mudança. A implementação corrige o fluxo usado nos próximos pedidos e em retomadas compatíveis; não faz solicitações em nome do usuário para testar a IA.
