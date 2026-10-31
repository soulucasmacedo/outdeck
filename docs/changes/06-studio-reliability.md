# 06 · Confiabilidade do estúdio

Data: 31/10/2026. Branch: feat/security-hardening-auth.

## Comportamento

- Chamadas públicas e do agente não executam inversas internas nem propriedades herdadas do JavaScript. O agente não move um slide travado nem apaga um slide com elementos travados.
- A edição do agente exige a versão lida. Pedidos simultâneos no mesmo deck são serializados por advisory lock; uma edição manual concorrente faz a proposta antiga ser recusada.
- Planos por slide ficam no Postgres. Progresso e comandos são confirmados na mesma transação; erro de cota interrompe novas chamadas. O chat oferece retomada dos passos pendentes. Retomar inicia outro turno, preservando edições humanas intercaladas.
- Desfazer bloqueia a linha do documento e recusa grupos históricos intercalados que poderiam apagar mudanças de outro turno.
- Alterações manuais recebem operation_id. Repetir o mesmo salvamento não duplica a operação, inclusive após uma resposta de rede perdida. O navegador guarda operações pendentes em rascunho de sessão e oferece recuperação após recarregar.
- Exportar aguarda os saves e confere a versão no servidor. A fila persiste o pedido e o snapshot, usa claim com lease, tenta novamente em falhas transitórias e reaproveita um render já concluído. Falha na notificação final também fica recuperável.
- Trocar estilo usa o documento atual, salva checkpoint e recompõe slides sem reabrir o briefing antigo. A validação preserva os textos e os dados dos gráficos em pedidos exclusivos de estilo. Revisões de geração não substituem silenciosamente edições feitas depois do início do job.
- O agente recebe dados estruturados de gráficos. O acabamento automático segue a família visual; canvas e exportação usam a mesma resolução e o fundo real de cada slide.
- Funil, mapa de calor e hierarquias têm contraste de rótulos por área preenchida. Marcas escuras recebem ajuste tonal para manter leitura. Rasterizadores PNG têm concorrência limitada, padrão 1; falhas de textura no canvas têm mensagem e nova tentativa.

## Acesso

Workspace interno com leitura compartilhada entre usuários ativos já autenticados. Responsável pelo projeto e administradores podem editar, gerar, exportar e excluir seus recursos; viewer não escreve. Exclusão de assets compartilhados é restrita a administradores. Tokens internos e de serviço continuam destinados à operação. Esta política não oferece isolamento entre empresas.

## Banco e build

- Baseline canônica: api/migrations/000_baseline.sql. O SQL histórico da documentação usa inclusão desse arquivo.
- Migration 002 aditiva: agent_plans, document_checkpoints e export_tasks. Não remove tabelas, revisões nem dados anteriores.
- CI empacota o frontend depois de compilar WASM e copiar fontes; valida presença desses arquivos e publica o artefato web.
- CI de integração usa Postgres separado, aplica o schema do repositório e executa a suíte com provedores simulados.
- A matriz de 240 decks usa somente código versionado e fixtures sintéticas. Foram removidas suas dependências de exports privados do n8n e da mídia privada; o validador de apresentação foi preservado como fonte, sem nós HTTP ou credenciais.
- CI também constrói as imagens canônicas da API e do processor a partir do checkout, com identificação da revisão.

## Validação executada

| Verificação | Resultado |
| --- | --- |
| Tipos da API, web e processor | Passaram. |
| Build web e motor WASM + fontes | Passaram; bundle completo gerado. |
| deck-model | 13 testes passaram. |
| Motor Rust | 29 testes passaram na análise inicial; fontes Rust não foram alteradas neste pacote. |
| Matriz do compositor | 240 decks, 1.920 slides, zero falhas. |
| Renderer de gráficos | 126 combinações; limite de concorrência e liberação após erro verificados. |
| Integração com Postgres real | 11 testes passaram, incluindo cota, retomada, interleaving, versão, autorização, idempotência, restyle e recuperação de exportação. |
| Exportação real em staging isolado | 63 slides, 65 arquivos: PPTX, PDF e 63 prévias. |
| QA visual | Galeria inspecionada; rótulos de fundo escuro corrigidos e quatro PNGs conferidos novamente. |
| Chrome headless | Canvas com gráfico carregado, salvamento antes da exportação, perda simulada da resposta, recarga, recuperação e idempotência passaram. OAuth foi simulado; API, banco, WASM, PNG e exportação foram reais. |
| Restauração de backup R2 | Download, descriptografia e pg_restore em banco separado; 9 tabelas, 3 usuários, 12 apresentações e 60 jobs do snapshot; API respondeu HTTP 200. |

Os testes do agente usam respostas simuladas para verificar consistência e falhas sem consumir a cota. A qualidade de decisões do modelo real continua dependendo de avaliação com o corpus e de disponibilidade da inferência. Nenhum plano de cobrança foi alterado.

## VPS e publicação

Cache de build não utilizado foi removido; containers, volumes e imagens de rollback de produção foram preservados. Espaço livre passou de aproximadamente 1,6 GB para 4,4–4,5 GB. Serviços dos demais projetos permaneceram ativos. Sem reboot ou troca de senha do Postgres.

Staging usa rede outdeck-reliability-stage-net, Postgres próprio, volumes próprios, credenciais geradas e somente dados sintéticos; API acessível apenas pelo loopback 127.0.0.1:8094. Seus tokens não são os de produção.

O pacote está validado em staging. A produção continua na versão anterior até a aprovação explícita da publicação: a revisão automática rejeitou o primeiro plano que misturava migração e staging com recursos compartilhados. O staging foi isolado; migração de produção e troca dos containers/front permanecem ações separadas.

Publicação preparada em ops/reliability/publish.sh: backup fresco, migration 002, troca apenas dos containers do OutDeck, validação de saúde e cópia atômica do index do frontend. Rollback preserva imagens e containers anteriores e restaura index/WASM; tabelas aditivas permanecem para evitar perda de operações. O monitor horário de armazenamento é instalado na mesma etapa.

Artifacts privados de QA: tmp/reliability-gallery/ e tmp/browser-reliability/ no workspace; pacote e backup na pasta /root/outdeck-release-20261031/reliability-20261031 da VPS. Não versionar dados, credenciais, dumps ou resultados de renderização.

## Continuidade

Extração completa do compositor/n8n, editor avançado de dados de gráficos, edição de texto inline com IME, comparação automática de pixels, avaliação do modelo com briefings reais e cobertura de backup dos volumes/PocketBase continuam no roadmap. Este pacote fecha a base de proteção e recuperação; não representa a conclusão de todos esses marcos de produto.
