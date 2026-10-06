# Pacote de direção visual

`node ops/project-design/build-code.cjs <arquivo-de-saída>` gera somente código de nós do n8n. Não recria um workflow inteiro, não contém credenciais e não altera HTTP, conexões ou recuperação do Workers AI.

Para publicar, exporte o workflow atual para um diretório privado da VPS, confira a versão de origem e substitua apenas os nós indicados no pacote. Guarde o export anterior para retorno. A publicação deve preservar as retentativas e os callbacks existentes.

O catálogo tipográfico compartilha IDs, funções e personalidade com o agente. O resolvedor mantém de duas a três famílias, separa display de leitura e registra os motivos de fallback. O manifesto existente já persiste `design_direction` e `theme_config`, incluindo os novos papéis tipográficos.

## Preparar a aplicação sobre um export atualizado

1. Gere o pacote: `node ops/project-design/build-code.cjs private/project-code.json` (a pasta `private` deve existir).
2. Exporte o workflow atual do n8n para um diretório privado. O export precisa conter os nós de recuperação do Workers AI publicados em 6 de outubro.
3. Prepare outro arquivo: `node ops/project-design/patch-workflow.cjs private/workflow-current.json private/project-code.json private/workflow-patched.json`.
4. Confira os hashes dos seis nós e o relatório de preservação antes de importar e publicar pelo procedimento operacional do n8n. O script não publica, não modifica o arquivo original e recusa um arquivo de destino já existente.

O patch mantém parâmetros de HTTP, credenciais, modelos, callbacks, nós de revisão e conexões. Apenas os seis corpos de código são substituídos; os metadados de versão são renovados para a importação. Exports completos ficam em `private` e são excluídos do Git.

## Composição por módulos

O catálogo de compatibilidade descreve a gramática das referências. O agente pode escolher um complemento com motivo concreto e papéis ou índices específicos. A família principal ocupa capa, encerramento e a maioria dos slides; fontes e paleta pertencem ao projeto inteiro. Os dois compositores compartilham o orçamento de seis fotos e preservam os índices originais do roteiro, inclusive nos índices de conteúdo.
