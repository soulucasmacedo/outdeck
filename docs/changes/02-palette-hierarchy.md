# Hierarquia adaptável da paleta

PR em rascunho aberto antes da implementação, conforme solicitado.

## Escopo

- Interpretar as cores do briefing como fundo, tinta, destaque principal e apoio, preservando seus valores.
- Definir uma estratégia de distribuição coerente com o conteúdo, o contraste disponível e a direção visual.
- Compartilhar os papéis resolvidos entre prévia do frontend e compositor.
- Usar a cor principal nas ações e ênfases; restringir a cor de apoio a elementos secundários.
- Registrar decisões, limitações de contraste e eventual uso de texto neutro na auditoria.
- Adaptar fundos claros e escuros sem exigir uma proporção fixa para toda apresentação.

## Critérios de aceitação

- A mesma identidade cromática continua reconhecível entre modelos e slides.
- Uma paleta de cores próximas recebe distribuição contida; uma paleta com bom contraste pode sustentar painéis e inversões.
- O usuário mantém a prioridade de suas cores, e os títulos continuam legíveis.
- Não se inventam cores de marca nem estatísticas para preencher módulos.
- O comportamento atual continua disponível quando faltarem metadados novos.

## Dependências e publicação

Depende do PR de tipografia (`feat/project-typography`). O PR será revisado sobre essa base para separar as duas frentes. Nenhum deploy é automático.

## Evidências

A implementação anterior confere contraste, mas distribui cores por posições fixas.

Implementado após abrir os três PRs: papéis semânticos, estratégia escolhida pelo agente com normalização pelo contraste e pela relação de matizes, limites diferentes para painéis principais e secundários, restrição de inversões a papéis adequados e prévia compartilhada no frontend. Os limites são um orçamento conservador de área dos painéis; não representam a porcentagem exata dos pixels finais.

Os nós de código compilam e o build do frontend foi concluído. Não houve publicação na VPS nem renderização de decks novos neste PR.
