# Geração com conta de IA separada

## Problema e comportamento corrigido

Em 31/10/2026 o chat respondia, mas a geração encerrava com `AI_BUSY`.
As execuções do n8n usavam a conta Cloudflare anterior e recebiam HTTP 429,
código 4006, com a mensagem de cota gratuita diária esgotada. O gate reconhecia
somente 3036 e repetia uma falha que não poderia se recuperar naquele momento.

A pedido do usuário, o chat permanece com a conta nova configurada na API.
Os dois nós de geração do Reference Studio v5 passaram a usar a conexão
existente **Cloudflare account 2**, de uma conta diferente. A credencial já
pertencia ao mesmo projeto do workflow; seu conteúdo não foi alterado.
Não existe fallback automático para consumir a conta do chat.

O patch altera somente os dois nós HTTP de copy/revisão e seus dois gates.
Preserva modelo GPT-OSS 120B, corpo, orçamento de tokens, timeout de 180 s,
composição, processor e conexões. Cota 3036/4006 e acesso recusado encerram
sem retentativa. Erros temporários mantêm o limite de três tentativas
espaçadas. A revisão editorial recebe apenas respostas de IA aprovadas.

## Publicação e validação

- Workflow: `outdeckrefv5a1005`, versão publicada
  `3d9f6905-a1f4-4155-b636-8fb2c1dcd664`.
- Export original, dump das tabelas de workflow, log de importação e relatório
  de validação em `/root/outdeck-release-20261031/generation-ai-20261101/`.
- Importação restrita ao workflow e publicação pela sessão administrativa
  existente. Os 13 containers de produção mantiveram os mesmos IDs.
- API e frontend não foram atualizados; o n8n compartilhado não foi reiniciado.
- Nove testes locais do patch passaram; o validador de erros também passou.
  Esses testes não fazem chamadas à IA. Ambos foram ligados ao CI.
- Após a orientação para reduzir o consumo, o teste isolado com IA foi
  interrompido. Foi feita uma única recuperação completa do último briefing
  que falhou, sem testes adicionais de geração.
- Job recuperado: `e837e767-c20e-43eb-826f-57db87f69ada`; execução n8n `22101`:
  uma chamada de copy e uma revisão editorial, ambas na conta selecionada.
- Resultado: `COMPLETED`, 10 slides, PPTX, PDF e 10 prévias. Os 12 downloads
  tiveram SHA-256 conferido; PPTX ZIP válido, PDF e prévias gerados, sem avisos.

O procedimento e os limites da recuperação estão em
[`ops/generation-ai/README.md`](../../ops/generation-ai/README.md).
