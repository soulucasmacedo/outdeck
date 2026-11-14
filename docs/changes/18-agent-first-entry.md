# Entrada pelo agente

Após a autenticação, o OutDeck abre diretamente uma conversa de criação. A
entrada antiga de resumo deixou de ser exibida; os endereços antigos de início
e de Design Studio levam à nova conversa. Designs recentes, projetos e a
biblioteca completa continuam acessíveis pela navegação.

O primeiro envio cria um documento nativo e encaminha a mensagem e eventuais
referências ao agente no editor. Abrir a página não cria documentos vazios.
Falhas ao criar ou abrir o documento preservam o texto durante a transição e
permitem nova tentativa. Se a leitura visual estiver indisponível, o texto e os
anexos ficam no editor para revisão antes do envio.

O novo estúdio precisa estar habilitado com `DESIGN_STUDIO_ENABLED=1`. Quando
não está disponível, a interface informa o estado, sem encaminhar o usuário à
experiência antiga. A biblioteca de designs permanece em `#/design/library`;
documentos existentes continuam acessíveis pelos seus endereços individuais.
