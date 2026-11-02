# Criação contextual e edição conversacional — 02/11/2026

O briefing “preciso criar uma apresentação moderna com a proposta de apresentar
o outdeck” criava uma página genérica e copiava a mensagem para o título. Uma
seleção não textual também restringia um pedido explícito de alterar o título.

A criação agora usa `compose_deck`: o modelo escreve conteúdo e escolhe layouts;
o servidor compila cada slide em objetos nativos e confirma página por página.
Apresentações sem quantidade explícita usam seis slides. O plano editorial fica
persistido antes da primeira página; uma interrupção retoma os índices faltantes
sem pedir outra resposta ao modelo. Uma falha de provedor preserva o briefing,
sem salvar um conjunto de placeholders como se fosse uma criação concluída.

`edit_text` resolve título, subtítulo e corpo pelo papel semântico. Um pedido de
título prevalece sobre uma seleção incidental de forma/imagem, autorizando só o
texto identificado e preservando fonte, tamanho e preenchimento. Bloqueios e
proteção das outras páginas continuam no núcleo. `compose_slide` redesenha uma
página autorizada; `apply_operations`, gráficos e Pexels continuam disponíveis.

Chamadas e resultados seguem o protocolo nativo de `tool_calls`/`tool`, com IDs
correlacionados. Respostas normais de conversa não recebem o prefixo mecânico
“O documento não foi alterado”. Mudanças de texto recebem uma confirmação com o
título real; detalhes técnicos ficam recolhidos. A última recusa fica registrada
no contexto da tarefa para diagnóstico, sem raciocínio privado.

O chat fica em uma coluna persistente, sem cobrir a arte. A página ativa é
enquadrada separadamente, com navegação inferior e opção de visão geral. O nome
do arquivo acompanha alterações do agente. Propriedades são recolhíveis e não
abrem automaticamente sobre a conversa no celular. Miniaturas são esquemáticas;
o canvas principal continua usando o renderer Rust. O compositor WebGPU apresenta
a área transparente sobre o fundo do workspace; o alpha dos exports não muda.

Dados simples de gráfico também podem ser enviados como “Jan: 10; Fev: 20”,
sem JSON nem chamada de modelo. Dados fictícios continuam exigindo consentimento
e recebem identificação visível no gráfico.
Substituições explícitas como `Mude o título para "Minha nova mensagem"` também
são aplicadas sem IA, respeitando o título da página e suas proteções.

Pedidos compostos podem editar título/subtítulo/cards no mesmo turno. “No slide
todo” preserva as outras páginas; só pedidos explícitos de todos os slides
ampliam o escopo para o documento.

“Pode criar” mantém a quantidade discutida anteriormente, em vez de reiniciar
o briefing como uma página isolada.

Validação offline: 41 verificações do agente/autorização/transporte; Chrome com
Rust/WASM reais cobre o pedido relatado, seis páginas, alteração do título com
um card selecionado, foco na capa e layout móvel sem overflow. O smoke existente
de propriedades, drag, histórico e SSE também passou. Provedores são simulados
nessas regressões.

O usuário autorizou no máximo quatro chamadas reais, uma criação e uma edição
por modelo, para comparar GPT-OSS-120B e Llama 3.3 70B. `compare-models.cjs` exige
o banco isolado de homologação e persiste a contagem antes de consultar o
provedor; reexecutar não repete chamadas já tentadas. Não altera o modelo padrão
da produção nem modifica o deck usado no relato.

A comparação consumiu exatamente quatro chamadas. Na primeira versão do novo
contrato, ambos criaram seis páginas e mudaram o título sem alterar o card que
estava selecionado. GPT-OSS: criação 4,79 s/104,15 neurons, edição 2,33 s/224,04
neurons. Llama: criação 9,34 s/143,79 neurons, edição 6,98 s/240,48 neurons. São
duas tarefas por modelo, não um benchmark geral; latência inclui execução local.
O Llama começou em inglês e ambos enviaram conteúdo raso em alguns slides.

Após essa observação, subtítulos úteis e explicações nos layouts de conteúdo
passaram a ser obrigatórios, sem texto genérico de fallback. Erros de argumentos
retornam como resultado nativo da função e podem ser corrigidos no orçamento do
turno. Pedidos simples de texto recebem só o alvo e `edit_text`, com prompt mais
curto. Essas alterações posteriores foram verificadas offline; não houve novas
chamadas reais além das quatro aprovadas. O modelo padrão permanece GPT-OSS.

A disponibilidade de function calling não demonstra qualidade neste produto.
O [Llama 3.3 70B](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
oferece contexto de 24 mil tokens; o
[GPT-OSS-120B](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/)
oferece 128 mil. A
[cota gratuita do Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/)
é de 10 mil neurons/dia, com consumo diferente por modelo. Os resultados do
aceite real devem orientar a escolha; uma conta extra não corrige escopo ou UX.
