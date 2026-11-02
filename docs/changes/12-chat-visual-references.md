# Imagens de referência no briefing do chat

O campo de mensagem aceita uma imagem PNG, JPG ou WebP de até 2 MB por envio,
por seletor, colagem ou arraste. A miniatura pode ser removida antes de enviar;
selecionar um arquivo não faz upload nem consome IA. Uma imagem sem texto envia
um pedido de ajuda para orientar o briefing.

Depois do envio, a API salva a imagem e a vincula ao documento, usuário e
mensagem. A conta Vision separada descreve composição, cores, tipografia,
imagens, adaptação e incertezas. O agente recebe essa descrição estruturada,
nunca o binário nem credenciais. As três referências mais recentes ficam no
contexto da tarefa para orientar as próximas mensagens. A imagem não é
publicada automaticamente no Banco de ideias.

Uma análise concluída é reaproveitada para a mesma imagem no mesmo projeto e
usuário. Cada mensagem tem uma reserva persistida antes da inferência; não há
retry automático. Falhas bloqueiam a geração daquele turno e preservam o
pedido, sem afirmar que a imagem foi interpretada. Para tentar novamente,
o usuário envia a imagem em uma nova mensagem. A pendência fica no contexto;
uma continuação não gera o design silenciosamente sem interpretar a imagem.
O usuário também pode escolher “continuar sem essa imagem”. Uma nova referência durante
uma proposta pendente revisa a direção, sem executar o plano anterior.

O acesso às imagens usa endpoints autenticados, exige permissão de edição
no projeto e o mesmo usuário da conversa. A resposta binária usa `private,
no-store` e `nosniff`; não existe URL pública ou importação por URL externa.
O histórico retorna apenas metadados e as miniaturas são recuperadas com
autorização. Há deduplicação por conteúdo e limite de 12 imagens por projeto.
Os binários ficam inicialmente em PostgreSQL, limitados a 24 MB por projeto;
essa camada pode migrar para armazenamento de objetos sem mudar o chat.

Migration aditiva: `006_design_briefing_images.sql`. O orçamento diário é
compartilhado com a biblioteca, sob a mesma trava PostgreSQL: a soma das
tentativas dos dois fluxos respeita `REFERENCES_AI_DAILY_CALL_LIMIT`. As
credenciais e o aceite explícito configurados na entrega anterior são
reutilizados; não há troca de modelo/conta do chat ou da geração.

Verificações: contratos, ACL, formato multimodal, falhas sem repetição,
contexto persistente e revisão de proposta com o núcleo Rust real; integração
PostgreSQL isolada para deduplicação, acesso, histórico, cache, replay e
orçamento compartilhado; navegador com seletor, prévia, remoção, envio,
recarga e edição posterior reutilizando a leitura visual. Todas essas
verificações usam respostas de IA simuladas. Nenhuma nova inferência real
foi executada: o orçamento de duas requisições da sessão anterior foi mantido.
