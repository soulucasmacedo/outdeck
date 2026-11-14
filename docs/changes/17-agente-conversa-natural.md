# Agente: correções e homologação

Em 13/11/2026 foi preparada uma versão separada, baseada em `cb6cfd0`, sem alterar a cópia de trabalho original nem o ambiente de produção. A auditoria que originou este trabalho está em `docs/diagnostico-agente-producao-2026-11-13.md` da cópia original.

## O que mudou

- A IA pode iniciar uma criação a partir da intenção da conversa; quantidades explícitas têm precedência. Pedidos que negam uma criação continuam conversacionais.
- Histórico e briefing foram ampliados e a inspeção da cena passou a ser paginada, respeitando o alcance selecionado.
- Respostas inválidas de ferramentas podem receber uma tentativa de correção; erros de cota, capacidade, timeout, conexão e acesso são distinguidos. Uma busca opcional indisponível pode ser substituída por outros recursos.
- O leitor visual aceita descrições em Markdown com campos reconhecíveis, além de JSON. A descrição é marcada como estimativa, sem fabricar anatomia. Há controles para tentar de novo ou prosseguir, preservando imagens subsequentes.
- Até oito imagens por mensagem, de até 8 MiB cada, e até 100 por projeto. A migration 007 permite um job por imagem e preserva jobs anteriores. Um limite diário de visão pode ser configurado; zero ou configuração ausente desativa o limite interno.
- O limite de respostas de IA é configurável de 1 a 12 por turno, com padrão 8; a requisição pode durar até 45 minutos, com renovação de lease para não confundir uma execução longa com processo interrompido.
- Provedores compatíveis com a API de chat podem ser configurados por tipo de tarefa, inclusive fallback explícito para erros de capacidade e cota. Isso não prova compatibilidade integral de um provedor ou modelo específico.
- A conta de visão pode ser a mesma das outras tarefas ou uma conta separada: em ambos os casos suas credenciais precisam ser configuradas explicitamente. O esforço de raciocínio visual é opcional e depende de suporte no modelo escolhido.
- A versão de desenvolvimento já inclui composição livre e prévias, que não estão na versão publicada no momento da auditoria.

## Validação e limitações

Foram executados testes locais com núcleo nativo, API e navegador, e a migration foi aplicada em PostgreSQL isolado contendo um registro anterior. Os testes de IA reais usam apenas um documento e imagens sintéticos, com ledger durável compartilhado entre conversa, geração e visão.

O modelo de conversa respondeu a um pedido aberto. Um pedido informal de duas artes foi reconhecido corretamente. A geração do modelo atual, no entanto, falhou ao propor um SVG inválido; a recuperação específica foi adicionada e coberta por testes simulados. Na última tentativa, o modelo enviou também argumentos de fonte e meio dominante inválidos: aliases inequívocos receberam normalização posteriormente, sem outra chamada disponível para validá-la com a IA real. A leitura visual devolveu Markdown apesar da solicitação de JSON: a resposta passou a ser aceita, mas observou-se imprecisão nas descrições. Um modelo alternativo retornou timeout na geração e não foi homologado. Esses resultados não comprovam qualidade visual suficiente para publicar a composição livre.

Foram consumidas as primeiras 20 tentativas adicionais autorizadas, incluindo falhas, no mesmo ledger que já continha 16 tentativas anteriores. Uma segunda autorização de até 20 tentativas elevou o teto acumulado para 56, sem reiniciar o contador. A contagem final deve ser consultada no ledger ao encerrar os testes.

Em 14/11/2026, após a unidade F: desaparecer e retornar com aviso de reparo, as alterações e metadados Git foram preservados em `C:\Users\Dell\outdeck-resgate-20261113-221318`. A continuação passou a usar o checkout `candidato` nesse diretório. O build da API, o build da interface e 131 testes locais do agente, referências, recursos e orçamento passaram. Esses testes usam binários nativos recuperados que não cobrem os recursos novos de máscara; o CI precisa compilar o núcleo correspondente antes da homologação integrada.

Foram corrigidos ainda o uso redundante de fontes já registradas, o alias de nó SVG e a retomada de SVGs propostos no mesmo turno depois de uma correção de texto. A recuperação só reutiliza declarações exatas e sanitizadas; não transforma um ID inventado em recurso. Preços, percentuais, horários e contatos sem origem recebem feedback para correção antes da aprovação. Respostas visuais vazias ou de recusa deixam de ser salvas como análise bem-sucedida.

Ainda existem limites técnicos, incluindo até 12 pranchetas por criação/exportação; não há streaming palavra por palavra nem uma crítica visual autônoma comprovada da composição renderizada. O fallback de provedor depende de configuração e credenciais válidas. O limite de 8 MiB foi validado no upload e na persistência, não em todas as combinações reais de modelo e tamanho.

## Publicação e reversão

Não publicar somente o JavaScript alterado: o release precisa de imagem imutável com núcleo e exportador da mesma revisão, frontend correspondente, migration 007, verificação do ambiente e homologação real do fluxo. Os valores ativos em produção podem manter `DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN=4` ou `REFERENCES_AI_DAILY_CALL_LIMIT=10`; a configuração precisa ser revisada explicitamente. O plano deve considerar custos de chamadas adicionais.

A API anterior não entende múltiplos jobs para uma mesma mensagem: uma simples reversão do container depois que novos anexos forem usados não é segura. Antes de qualquer release é necessário preparar e testar uma reversão compatível com os dados existentes, sem apagar mensagens, anexos ou jobs. Não foi realizada alteração em produção.

## Continuação (14/11/2026)

Trabalho feito na cópia de resgate em `C:\Users\Dell\outdeck-resgate-20261113-221318\candidato`, porque o volume `F:` segue marcado como "Full Repair Needed". Sem chamadas reais de IA nesta etapa.

- **Dados de contato inventados.** As três respostas reais gravadas em `tmp/natural-provider-round2.jsonl` continham "Rua das Flores, 123", que o verificador anterior não detectava. Agora endereço, telefone, site, @perfil e e-mail precisam aparecer no pedido, no histórico ou no documento; caso contrário a proposta volta ao modelo com o motivo. O prompt ganhou um exemplo concreto. Se o usuário pedir explicitamente dados fictícios ou de exemplo (sem "não invente"), a verificação não bloqueia.
- **Erro de ortografia em palavra do usuário.** O modelo escreveu "INAGURAÇÃO". Palavras de 8+ letras a uma inserção, remoção ou troca de letras vizinhas de uma palavra do usuário são restauradas para a grafia dele, sem nova chamada. Substituições e finais de palavra (plural, gênero) não são alterados.
- **Limite de pranchetas.** O valor 12, repetido em esquemas, validação, prévias e exportação, passou a vir de `DESIGN_MAX_ARTBOARDS` (padrão 12, máximo 50). Valores maiores ainda precisam de validação real, porque a cena inteira sai numa só resposta do modelo.
- **Teste corrigido.** Um teste de leitura visual tinha acentos corrompidos (`N?o tenho acesso`) e falhava por isso; o código estava certo.

Pendentes: validação real do fluxo completo, streaming palavra por palavra, comparação de modelos de visão e verificação da reversão no servidor. Todos exigem acesso à homologação.
