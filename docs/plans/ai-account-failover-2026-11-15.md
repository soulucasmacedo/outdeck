# Contas alternativas de IA

O agente consultava uma conta de conversa e interrompia o pedido quando ela retornava cota esgotada. O arquivo local tinha contas adicionais com aliases e capitalização diferentes, mas elas não eram carregadas na produção.

## Comportamento

- Conta principal → contas alternativas nomeadas → provedor externo alternativo já configurado.
- Conversa e geração mantêm suas contas principais. Compartilhamento de alternativas ocorre somente pelos aliases configurados; geração não toma a conta principal de conversa implicitamente.
- `WORKERS_AI_FALLBACK_ACCOUNTS=DOIS,TRES` define a ordem. Listas específicas de CHAT/GENERATION podem substituí-la. Sem lista, pares nomeados completos são descobertos; GENERATION/VISION são excluídas da descoberta automática.
- Aliases aceitam maiúsculas/minúsculas e o token legado `TOKEN_<ALIAS>_WORKERAI`. ID e token precisam pertencer à mesma conta. Configuração ambígua é rejeitada.
- Rejeição explícita por cota, excesso de requisições, capacidade ou indisponibilidade permite a próxima alternativa. Cada conta é tentada uma vez por chamada. IDs repetidos, mesmo com tokens diferentes, não representam outra cota.
- A indisponibilidade é persistida em eventos privados, atômicos e imutáveis, no volume de armazenamento. O maior prazo vence em falhas concorrentes. Eventos vencidos são limpos sem apagar outros arquivos.
- `Retry-After` é respeitado. Sem esse cabeçalho: cota até a próxima virada UTC com um minuto de margem; rate limit por 60 segundos; capacidade/indisponibilidade por 30 segundos. É uma política local de nova consulta, não garantia de renovação do provedor.
- Se todas estiverem indisponíveis, a próxima chamada falha sem requisições externas e preserva a tarefa.
- Timeout, conexão incerta, resposta truncada, formato inválido, autenticação, termos de modelo, bloqueio de conta e cancelamento não disparam troca automática. Não se reinicia um stream que já produziu saída.
- O transporte gera propostas; somente a resposta completa e validada chega ao executor JSON. Trocar a conta não repete alterações já confirmadas.
- Cada tentativa respeita o orçamento de homologação existente. Os limites internos de referências/capturas continuam em vigor.

## Visão

Alternativas para imagens precisam de `WORKERS_AI_VISION_FALLBACK_ACCOUNTS`, modelo compatível e, quando necessário, aceite do modelo confirmado em cada conta. Uma conta configurada apenas para texto não recebe imagens implicitamente. Os modelos podem ser fixados por função com `WORKERS_AI_<ALIAS>_CHAT_MODEL`, `_GENERATION_MODEL` e `_VISION_MODEL`.

## Validação

As respostas de inferência são simuladas. Os testes cobrem troca por cota, persistência entre instâncias, ordem, deduplicação, todas esgotadas, Retry-After, concorrência, expiração, limites internos, cancelamento, protocolo, streaming e isolamento de visão. A associação de credenciais é conferida somente por leitura do catálogo Workers AI; nenhum teste precisa executar uma inferência real.

Fontes primárias: [erros Workers AI](https://developers.cloudflare.com/workers-ai/platform/errors/), [catálogo e permissões de modelos](https://developers.cloudflare.com/api/resources/ai/subresources/models/methods/list/), [preços e renovação da alocação](https://developers.cloudflare.com/workers-ai/platform/pricing/).
