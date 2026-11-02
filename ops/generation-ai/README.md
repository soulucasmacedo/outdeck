# Contas separadas para chat e geração

O chat usa a configuração Workers AI da API. O workflow Reference Studio v5
usa uma credencial Cloudflare própria, já cadastrada no n8n, de outra conta.
Não compartilhar a cota diária entre essas duas funções.

O incidente de 31/10/2026 mostrou HTTP 429 com código Cloudflare 4006, que
significa cota diária esgotada. O gate anterior reconhecia apenas 3036 e
retentava a chamada como AI_BUSY. O gate corrigido encerra quota/acesso sem
repetição e mantém o briefing. Falhas temporárias mantêm o limite existente
de três tentativas espaçadas. A revisão editorial recebe somente respostas
de IA aprovadas pelo gate.

Preparar um export privado recente de somente `outdeckrefv5a1005` e um JSON
sem token com `accountId`, `authentication: "predefinedCredentialType"`,
`nodeCredentialType: "cloudflareApi"` e `credentials.cloudflareApi: {id,name}`
da conexão existente escolhida. Aplicar:

```sh
node ops/generation-ai/patch-workflow.cjs export.json connection.json private/workflow-patched.json
node ops/generation-ai/test-workflow.cjs
node ops/incidents/20261006/validate-provider.cjs
```

O patch troca somente dois nós HTTP de IA e seus dois gates. Preserva modelo,
briefing, limites de tokens, timeout, composição, exportação e conexões.
Os testes acima são locais, com dados sintéticos e sem uso da IA.

Antes de importar: exigir zero gerações ativas e versão de origem inalterada;
guardar export original, versão publicada e snapshot dos containers. Importar
somente esse workflow e publicar pela sessão administrativa existente do n8n.
Não reiniciar o n8n compartilhado. A API e o frontend não precisam de deploy.
Rollback: reimportar o export original e publicá-lo pela mesma interface.

Após publicar, executar no máximo uma recuperação do último job que falhou,
com seu briefing preservado. `retry-last-failure.cjs` exige o ID explícito,
recusa apresentações já preenchidas e registra o dispatch antes do POST para
evitar reenvio duplicado. As consultas posteriores e a validação dos downloads
não fazem chamadas de IA.
