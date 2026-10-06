# Pacote de direção visual

`node ops/project-design/build-code.cjs <arquivo-de-saída>` gera somente código de nós do n8n. Não recria um workflow inteiro, não contém credenciais e não altera HTTP, conexões ou recuperação do Workers AI.

Para publicar, exporte o workflow atual para um diretório privado da VPS, confira a versão de origem e substitua apenas os nós indicados no pacote. Guarde o export anterior para retorno. A publicação deve preservar as retentativas e os callbacks existentes.

O catálogo tipográfico compartilha IDs, funções e personalidade com o agente. O resolvedor mantém de duas a três famílias, separa display de leitura e registra os motivos de fallback. O manifesto existente já persiste `design_direction` e `theme_config`, incluindo os novos papéis tipográficos.
