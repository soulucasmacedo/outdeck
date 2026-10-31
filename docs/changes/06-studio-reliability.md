# 06 · Confiabilidade do estúdio

Data: 31/10/2026. Branch: feat/security-hardening-auth.

Publicado em produção após autorização explícita de backup e rollback. Revisão do código: `52696082c9e3ca67f8184d09ab699b473c923459`. [PR #4](https://github.com/soulucasmacedo/outdeck/pull/4), pronto para revisão; [CI do pacote publicado](https://github.com/soulucasmacedo/outdeck/actions/runs/41240472277), seis jobs aprovados.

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
| Artefato exato do CI | Chrome executou o frontend baixado do Actions, incluindo WASM e fontes; o mesmo artefato foi publicado. |
| Produção após publicação | API e processor healthy; /health com banco ok; bundle HTTP 200; acesso anônimo à API negado com 401; configuração autenticada e PNG real de gráfico responderam HTTP 200. Google permanece disponível no PocketBase; login OAuth completo não foi executado. |
| Agente real na cópia Nexora | Provedor ainda retornou cota diária esgotada; erro informado de imediato, sem mudança no documento. Cópia permaneceu na versão 4; original na versão 3, com hash inalterado. |

Os testes do agente usam respostas simuladas para verificar consistência e falhas sem consumir a cota. A qualidade de decisões do modelo real continua dependendo de avaliação com o corpus e de disponibilidade da inferência. Nenhum plano de cobrança foi alterado.

## VPS e publicação

Cache de build não utilizado foi removido; containers, volumes e imagens de rollback de produção foram preservados. Espaço livre passou de aproximadamente 1,6 GB para 4,4–4,5 GB. Serviços dos demais projetos permaneceram ativos. Sem reboot ou troca de senha do Postgres.

Staging usa rede outdeck-reliability-stage-net, Postgres próprio, volumes próprios, credenciais geradas e somente dados sintéticos; API acessível apenas pelo loopback 127.0.0.1:8094. Seus tokens não são os de produção. Os três containers de staging foram parados após o aceite, preservando seus volumes para reprodução. Os três bancos temporários das provas de integração/restauração foram removidos; o banco de produção não foi removido nem restaurado sobre dados existentes.

Produção publicada em 31/10/2026 com as imagens outdeck-api:reliability-20261031 e outdeck-processor:reliability-20261031, ambas identificadas pela revisão acima. Frontend: index-D1QqiJiu.js, obtido do artefato outdeck-web do CI; WASM SHA-256 9dd36207957bb55416bf9ba1d97657b400f5d9dd5cb60888d481da42b241a43c e dez arquivos de fontes. Migration 002 aplicada de forma aditiva ao pptx_studio.

Publicação executada com ops/reliability/publish.sh: backup fresco antes da troca, catálogo verificado com pg_restore, validação de saúde e cópia atômica do index. Foram preservados before-publish.dump, index.before-publish.html, engine.before-publish.wasm e os containers pptx-api-before-reliability-20261031 e outdeck-processor-before-reliability-20261031. O script possui retorno automático em falha de publicação; não foi necessário acioná-lo nesta entrega. Tabelas aditivas permanecem em um rollback para evitar perda de operações.

Os onze containers dos demais projetos mantiveram seus IDs. Monitor de armazenamento instalado em /usr/local/sbin/outdeck-check-storage.sh, com cron horário no minuto 17 e aviso local abaixo de 3 GiB livres. Após a limpeza dos recursos de teste, produção continuou saudável e havia aproximadamente 4,4 GB livres, 91% de ocupação. A meta inicial de 5 GB ainda não foi atingida; não foram apagados rollbacks para alcançá-la.

Artifacts privados de QA: tmp/reliability-gallery/ e tmp/browser-reliability/ no workspace; pacote e backup na pasta /root/outdeck-release-20261031/reliability-20261031 da VPS. Não versionar dados, credenciais, dumps ou resultados de renderização.

## Continuidade

Extração completa do compositor/n8n, editor avançado de dados de gráficos, edição de texto inline com IME, comparação automática de pixels, avaliação do modelo com briefings reais e cobertura de backup dos volumes/PocketBase continuam no roadmap. Este pacote fecha a base de proteção e recuperação; não representa a conclusão de todos esses marcos de produto.

Próxima sequência, mantendo o [diagnóstico e os critérios de aceite](../plans/outdeck-diagnostico-roadmap-2026-10-31.md) como referência:

| Ordem | Trabalho | Aceite |
| --- | --- | --- |
| 1 | Repetir a correção dos gráficos na cópia Nexora quando houver cota; depois executar o corpus de avaliação do agente. | Números e unidades preservados, nenhum texto coberto, original intacto; registrar qualidade, tempo e consumo. Não contratar plano pago automaticamente. |
| 2 | Confirmar execução dos cron jobs e completar recuperação dos arquivos/volumes/PocketBase, além do Postgres já restaurado. | Restauração isolada abre os arquivos e permite autenticação; retenção e custódia da chave documentadas sem expor segredos. |
| 3 | Editor de dados de gráficos e comparação calibrada entre canvas, PNG e PDF. | Edição manual preservada após recarga/exportação; galeria de referência sem recortes ou sobreposições. |
| 4 | Extrair compose_slide/compose_deck com adaptador do n8n e execução durável da geração. | Equivalência nas 240 fixtures e casos renderizados; retomada sem duplicação; trocar a rota somente depois do aceite e com rollback. |
