# OutDeck: referências manuais, direção de arte e aprovação

Decisões do usuário em 02/11/2026. Este documento atualiza a prioridade do plano
`outdeck-creative-agent-and-capacity-2026-11-02.md`. Especificação de implementação;
dashboard, importador, ingestão por IA e novo fluxo de aprovação ainda não estão
implementados nem publicados. O código de produção permanece na versão
`4f5d7d934af63751e7edbb9bde7b9e7041eb6cd3`.

## Escopo aceito

- Manter frontend, API e serviços atuais na VPS. Vercel e migrações de
  infraestrutura ficam para uma etapa posterior; não reconfigurar R2 agora.
- Referências chegam manualmente: o administrador usa seu Gemini para analisar
  uma imagem e cola/envia o JSON resultante à dashboard do OutDeck.
- Uma conta Workers AI separada organiza e normaliza esse material. Não usar
  automaticamente as contas de conversa/geração como fallback da ingestão.
- O agente usa a biblioteca e a intenção do usuário para propor uma direção de
  arte concreta. A criação começa após a aprovação dessa proposta.
- Edições pontuais permanecem diretas; não abrir uma nova aprovação de direção
  para cada título, canto arredondado ou ajuste de opacidade.
- Revisão determinística local entra no plano. Revisão por modelo visual é
  opcional e limitada à franquia/configuração disponível, sem ativação ou
  cobrança automática. Nenhuma chamada real adicional foi feita nesta etapa.

## Jornada da biblioteca de ideias

```text
Imagem de referência -> Gemini usado manualmente pelo administrador
  -> JSON outdeck.reference/1
  -> dashboard: importar, validar e pré-visualizar a análise
  -> organizar com a conta de IA de referências, quando configurada
  -> revisar alterações e aprovar a entrada no acervo
  -> biblioteca pesquisável -> referências selecionadas por briefing
  -> direção de arte -> aprovação do cliente -> documento nativo editável
```

A biblioteca guarda princípios, composição e regras de adaptação. Referências
não são comandos de execução, não concedem permissões e não são documentos
`outdeck.design/1` prontos para importar diretamente. A compilação em objetos
nativos é uma etapa posterior, ligada aos recursos disponíveis no editor.

Arquivos preparados e validados offline:

- `docs/references/reference.schema.json`: contrato de intercâmbio versionado.
- `docs/references/reference.example.json`: exemplo autoral, sem inferência de IA.
- `docs/references/gemini-prompt.md`: instrução pronta para o Gemini.

## Dashboard de referências

Entrada pela área administrativa, com autorização verificada no backend:

- Grade pesquisável por intenção, estilo, formato, tags, status e adequação.
- Importação de arquivo/colagem JSON; imagem/miniatura opcional fornecida pelo
  administrador. Não buscar automaticamente URLs arbitrárias do JSON.
- Validação antes de qualquer chamada de IA: schema, tamanho total, número de
  estudos/regiões, cores, proporções e limites de texto.
- Inspeção lado a lado: JSON original imutável, interpretação normalizada e
  avisos de incerteza. Exibir medidas e cores estimadas como estimativas.
- Ações: salvar rascunho, organizar com IA, revisar, publicar no acervo e arquivar.
  Nenhum JSON importado pode se declarar publicado ou se atribuir um aprovador.
- Detectar duplicações por hash do conteúdo normalizado e por origem, sem
  confundir duas versões da mesma referência com referências independentes.
- A imagem de origem não é evidência de que o agente de texto a examinou. Quando
  a ingestão receber só JSON, registrar o método como análise textual.

Estados de catálogo: `draft -> validating -> needs_review -> published`, com
`failed` recuperável e `archived`. Publicação é decisão do administrador, não
do modelo. A biblioteca compartilhada fica separada de material privado de
clientes e respeita autorização antes da recuperação.

## Persistência e recuperação

Propor tabelas próprias para referências, versões e jobs de ingestão. Guardar
original, normalizado, status, origem, autor/uso informado, tags, estudo de
composição, avisos, autor da aprovação, timestamps, hash e receita compilável
quando disponível. Os dados essenciais ficam em PostgreSQL; a imagem opcional
usa inicialmente o armazenamento atual, com limites de tamanho/dimensões.

A primeira busca combina metadados e texto completo no PostgreSQL, sem custo
de embeddings por importação. O contrato deixa espaço para busca vetorial
posterior. Buscar poucas referências diversas e aprovadas por pedido, preservando
as versões usadas no plano. Nunca enviar a biblioteca inteira ao modelo.

O agente pode adaptar ou combinar princípios. Um briefing não deve ser encaixado
à força na referência mais próxima. A geração também precisa funcionar com o
acervo vazio. Preferências aprovadas do cliente são contexto por projeto, sem
treinar automaticamente o modelo nem publicar trabalho privado na biblioteca.

## Conta Workers AI de ingestão

Configuração proposta, somente no backend:

```text
WORKERS_AI_REFERENCES_ACCOUNT_ID
WORKERS_AI_REFERENCES_API_TOKEN
WORKERS_AI_REFERENCES_MODEL
REFERENCES_AI_ENABLED=0
REFERENCES_AI_MAX_CALLS_PER_JOB=1
```

Sem configuração, importação/validação e revisão manual continuam disponíveis;
o botão de organização por IA explica a configuração pendente. O worker não
herda tokens das outras contas. O administrador aciona a organização de uma
referência e a interface mostra a tentativa/status, sem retries infinitos.

Persistir o job antes da chamada, com hash de entrada, idempotency key, tamanho,
status e consumo quando o provedor o informar. Em timeout após envio, registrar
resultado desconhecido; não repetir automaticamente uma chamada possivelmente
cobrada. Validar a saída e preservar o JSON original caso a IA falhe. Reprocessar
é ação explícita. Não concluir que o conteúdo é correto só porque o JSON passou.

## Intenção, alcance e proatividade

O agente mantém um briefing estruturado: propósito, público, tom, formato,
narrativa, direção escolhida, escopo e fatos fornecidos. Diferenciar intenção
criativa global de alteração local:

- “Troque a paleta”, sem restrição local: proposta de mudança dos estilos da
  apresentação, aproveitando o contexto; não ficar limitado ao slide ativo.
- “Reescreva esse título”: título da página/contexto indicado.
- “Use esse tratamento nos demais”: herdar o tratamento mencionado e identificar
  os alvos restantes, preservando as exceções que o usuário já estabeleceu.
- Se faltar um dado de baixo impacto, tomar uma decisão razoável e explicá-la
  brevemente. Se houver ambiguidade material ou conflito, perguntar uma vez.

Escopo visível na interface: seleção/página/apresentação. O plano de intenção
não concede acesso irrestrito: servidor valida alvos, bloqueios e versão. Para
escopo global, o contexto precisa incluir os papéis das várias páginas; corrigir
o filtro atual de `sceneBrief` e o modo compacto que resolve só um título.

Ferramentas semânticas em lote compilam operações: tema, tipografia, componentes
e papéis de texto. Uma decisão pode afetar várias páginas sem uma consulta de
IA por slide. A execução tem IDs idempotentes, progresso por página e tratamento
explícito de conflitos. O agente não deve reescrever toda a apresentação para
trocar um detalhe nem apagar trabalho manual fora do pedido.

## Direção escrita e aprovação vinculada

A proposta apresenta conceito, paleta, tipografia, tratamento de imagens,
composição, ritmo das páginas, referências utilizadas e o que será produzido.
O servidor persiste `proposal_id`, revisão, hash, versão do documento e plano
executável. Status: `draft -> proposed -> approved -> executing -> completed`.
Rejeição leva a revisão; falhas/interrupções preservam o plano e os recibos.

Botões reais: **Aprovar e criar**, **Revisar direção**, **Descartar proposta**.
Eles enviam ações estruturadas com ID/revisão, em vez de depender do texto que
o modelo escreveu para parecer um botão. Textos naturais como “aprovo”, “pode
criar”, “não gostei” e “quero ajustar” também podem ser reconhecidos por regex
normalizada e restrita, mas somente sobre a mensagem atual do usuário quando
há uma proposta pendente identificada.

Negação/revisão têm prioridade: “aprovo, mas troque a paleta” pede revisão, não
aprovação integral; texto citado, mensagens antigas e respostas do assistente
não aprovam nada. Uma proposta revisada invalida a aprovação da versão anterior.
Validar novamente a versão do documento antes de executar; cliques repetidos
não criam páginas duplicadas. Se o usuário mudar de ideia durante a construção,
cancelar/ajustar a parte futura sem declarar desfeito o que não foi revertido.

Quando possível, salvar o plano completo na etapa de proposta, para que o clique
de aprovação apenas inicie a compilação e não gaste outra chamada decidindo
novamente o estilo. Isso exige orçamento de saída compatível com o tamanho do
plano; não prometer uma chamada única para qualquer tamanho de documento.

## Construção e explicação em tempo real

Separar eventos estruturados de proposta, aprovação, página iniciada, operações
confirmadas, página revisada e conclusão. Atualizar o canvas após commits reais
e manter reconexão/continuação sem duplicação.

O “thinking” exibido é um resumo das decisões e atividades verificáveis: “Vou
usar uma abertura fotográfica”, “Aplicando a paleta em 6 páginas”, “Página 3 de
8 pronta”. Não transmitir raciocínio privado bruto nem afirmar que há construção
em andamento enquanto apenas aguarda aprovação. Conversa continua disponível;
pedidos simples e respostas a perguntas não devem disparar geração por engano.

## Liberdade de composição e revisão

Evoluir o compilador para direção de arte e constraints: grids, regiões,
escala tipográfica, imagens, crop, sobreposição deliberada, paths, grupos,
diagramas e efeitos. A referência fornece princípios e proporções; o briefing
define conteúdo e adaptação. Evitar trocar seis layouts fixos por seis novos
templates. O registro de capacidades mantém recursos suportados e respectivas
ferramentas, para incorporar novas features sem mudar o formato de referência
a cada novo efeito. O modelo não inventa uma capability para autorizar operações.

Revisão determinística: texto cortado, imagens/fontes ausentes, geometria inválida,
objetos fora da área útil sem intenção registrada, contraste e repetição de
estrutura. Repetição e overlap intencionais não são erros automáticos. A revisão
gera avisos/ajustes com recibos reais e não substitui julgamento visual humano.

Workers AI lista `@cf/meta/llama-3.2-11b-vision-instruct` com visão e inclui uma
franquia diária geral de 10.000 neurons. Isso permite estudar revisão opcional
limitada, não uma promessa de revisão ilimitada ou de qualidade suficiente para
design. O modelo requer aceite de licença antes do primeiro uso; nenhum aceite
nem teste foi realizado nesta tarefa. A cota é compartilhada pelos modelos da
conta, não renovada para cada modelo.

Deixar visão desativada até configuração/aceite apropriados e um orçamento de
teste separado. Ao ativar, usar quantidade e tamanho de imagens limitados, limite
por projeto, sem fallback pago ou retries automáticos. Ao atingir o teto, revisão
local continua e a interface informa que a revisão visual opcional não ocorreu.

## Entrega proposta em cinco PRs

1. Intenção e escopo global, correção do contexto, proposta versionada, ações
   de aprovação e eventos do chat; regressões offline para regex/negação/replay.
2. Biblioteca administrativa, importação JSON, schema, revisão/versionamento e
   busca básica, funcionando mesmo sem uma conta de ingestão configurada.
3. Worker de ingestão com conta separada, normalização, idempotência, limites,
   recuperação de falhas e seleção de referências aprovadas por briefing.
4. Compilação criativa a partir da direção aprovada e estudos de composição,
   estilos compartilhados e adaptação do conteúdo em objetos nativos.
5. Revisão determinística e critérios de diversidade/legibilidade/exportação;
   integração visual opcional permanece desligada até aceite e orçamento.

Sem Vercel, migração R2 ou novas limpezas nesses PRs. Testes de modelos reais
permanecem sujeitos a novo orçamento explícito; o anterior de quatro chamadas
foi consumido na comparação já concluída.

## Operação autorizada nesta etapa

Exclusão somente da imagem do Node Banana
`sha256:f1f298723bcb99c7a0b2d7bdab82475e7e4290c2f1b3333de7d51a78a4bab5d0`.
Tag e imagem foram removidas com `--no-prune`. O container parado foi preservado,
assim como seu filesystem, a pasta `/root/node-banana`, todos os demais containers,
imagens, volumes, caches e backups. O script comparou IDs/estado dos containers
e as demais imagens antes/depois. Espaço livre passou de aproximadamente
12.142.026.752 para 13.063.221.248 bytes: cerca de 921 MB decimais liberados.
Não executar o antigo lote de limpeza proposto; ele não foi autorizado.

## Fontes verificadas

- https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://docs.docker.com/reference/cli/docker/image/rm/
