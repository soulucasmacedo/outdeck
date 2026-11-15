# Edição JSON com conferência das capturas

Um pedido como “adicione olhos em todos os slides” agora fixa uma obrigação para cada página existente. Uma resposta `done=true` ou um registro de SVG não comprova atendimento. O servidor exige mudanças nativas observáveis e análise visual favorável em todos os alvos.

## Caminho de execução

1. Congelar pedido, IDs das páginas, seleção, permissões e documento anterior no contexto privado da tarefa.
2. Oferecer `apply_json_batch` e `use_svg_batch`: várias páginas em uma transação nativa. Validar IDs, operações, bloqueios, escopo e preservação do texto antes da gravação, inclusive depois dos efeitos derivados de layout/componentes.
3. Gravar documento, recibo e progresso na mesma transação PostgreSQL. Operações repetidas retornam o recibo original.
4. Renderizar cada página alterada antes e depois com o exportador Rust. Conferir documento, versão, tamanho e SHA-256 do PNG. Comparar pixels decodificados, sem confundir compressão ou metadados com mudança visual.
5. Enviar uma imagem de comparação para a conta Vision já configurada. O avaliador recebe o pedido original, sem ferramentas, e verifica alteração visível, atendimento, legibilidade e composição. Resposta incompleta ou contraditória permanece incerta.
6. Guardar parecer por hashes do conteúdo, tarefa, proprietário, modelo e rodada explícita de revisão. Cobrar da mesma cota diária das referências. Resultados incertos não são reenviados automaticamente.
7. Mostrar N/M, motivos por página e prévias privadas no chat. `continue` mantém os alvos originais e não repete páginas verificadas. “Reanalisar capturas” solicita explicitamente nova leitura apenas dos alvos não confirmados.

## Persistência e operação

- Aplicar `008_design_edit_reviews.sql` antes da API nova. A migração adiciona tabela de análises e estado `partial` às mensagens; documentos e recibos nativos mantêm o formato.
- São necessárias as credenciais/configuração Vision já usadas nas referências (`referenceAiConfig`). Sem configuração, licença, cota ou resultado válido, as alterações salvas ficam pendentes. Não existe aprovação automática de contingência.
- Capturas privadas usam o armazenamento de provas existente, com expiração de 24 horas. O snapshot anterior nunca é enviado pelo endpoint público das tarefas.
- Cada lote é atômico. Alterações de chamadas distintas são salvas incrementalmente, podem ser desfeitas pelo histórico e podem terminar parcialmente aplicadas.
- Criação de novos decks e atalhos determinísticos anteriores seguem seus fluxos existentes. Esta entrega cobre a edição de documentos pelo agente; não atribui análise visual nova a todos os caminhos do produto.
- Configurações sem efeito visual, como definir componente, âncoras ou estilo reutilizável, continuam comprovadas pelo recibo nativo. Se uma dessas operações também mudar a aparência, entra na conferência de capturas. Metadados nunca satisfazem um pedido de acrescentar vetores.
- Parecer visual probabilístico não é garantia de ausência de erros. Falhas observáveis, ausência de alteração, cobertura incompleta e inconsistências de resposta impedem a conclusão; julgamento estético e interpretação semântica continuam dependentes do modelo.

## Validação sem chamadas à IA

Testes usam o motor Rust e o exportador real, com decisões do modelo e pareceres simulados. Incluem 1/8 com falso `done`, 8/8 em lote, retomada, registro de recurso sem inserção, texto protegido, permissões manuais, lote inválido, escopo, pixels idênticos, parecer contraditório, indisponibilidade, reanálise explícita e alteração concorrente.

O teste PostgreSQL isolado cobre progresso atômico, rollback, replay parcial, rejeição de conclusão sem provas, cache, resultado incerto e cota. O teste do navegador cobre pedido → alteração → captura → relatório → recarregar → continuar, inclusive em tela de celular. Nenhuma qualidade semântica do provedor foi inferida desses testes simulados.
