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

A implementação existente confere contraste, mas as famílias distribuem cores por posições fixas e algumas não utilizam a cor de apoio. Implementação e verificações serão adicionadas depois da abertura dos três PRs.
