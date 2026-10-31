# 07 · Agente conversacional com streaming

Data: 31/10/2026. Continuação da base de confiabilidade descrita em [06](06-studio-reliability.md).

## Experiência

O chat agora transmite a resposta enquanto o modelo escreve, mantém parágrafos e oferece formatação de texto. Uma mensagem em preparação é substituída pelo recibo final na mesma posição; confirmação de alteração só ocorre depois de salvar no banco.

- **Criar e editar**: permite conversar, propor caminhos e executar pedidos claros. Perguntas de análise não devem ser convertidas em edições.
- **Conversar**: analisa e discute sem modificar o documento ou disparar geração. Essa restrição é aplicada pelo servidor mesmo se o modelo devolver comandos, plano ou restyle.
- **Atividade**: mostra etapas reais, como carregar contexto, preparar proposta, refinar slide e salvar. São resumos públicos de progresso, sem transmitir o raciocínio interno do provedor.
- **Interromper**: fecha a chamada do modelo. Comandos ainda não confirmados não são aplicados; passos já salvos permanecem. Um plano parcialmente executado fica pausado e pode ser retomado.

O agente usa o histórico, o slide selecionado e dados estruturados do documento. Largura e altura percentuais são calculadas pelo código para apoiar críticas de layout. A orientação distingue fatos de hipóteses e evita propor projeções sem premissas fornecidas. O histórico carregado mostra as últimas 200 mensagens, em ordem cronológica, preservando respostas e recibos recentes em conversas longas.

## Provedor e configuração

Novo token validado e testado em inferência real. Modelo configurado: `@cf/openai/gpt-oss-120b`, com `reasoning_effort=medium`. Modelo e esforço podem ser trocados no servidor; nenhum plano de cobrança foi contratado.

O transporte padrão usa `/ai/v1/chat/completions` com streaming real. O endpoint `/ai/run` pode entregar GPT-OSS de forma síncrona; permanece como opção explícita para outros modelos. O cliente aceita os envelopes SSE compatível e nativo, separa UTF-8 fragmentado e exige encerramento confirmado. Uma resposta truncada, cancelada ou limitada por tokens não vira operação de edição. Falhas após o início do stream não reiniciam a inferência automaticamente.

Em desenvolvimento, a API lê `.env.local` na raiz e aceita `TOKEN_WORKERAI` como alias de `WORKERS_AI_API_TOKEN`. Variáveis já definidas no processo/container têm precedência. Configuração recomendada:

```dotenv
WORKERS_AI_ACCOUNT_ID=<conta>
WORKERS_AI_API_TOKEN=<token privado>
WORKERS_AI_MODEL=@cf/openai/gpt-oss-120b
WORKERS_AI_API_STYLE=chat-completions
WORKERS_AI_REASONING_EFFORT=medium
```

Essas variáveis pertencem à API. Não usar prefixo `VITE_`, não enviar o token ao navegador e não versionar `.env.local`. O token foi conferido como ausente dos fontes versionáveis e do bundle web.

A geração completa continua usando o adaptador do n8n; esta mudança configura o modelo do agente do estúdio. Não substitui credenciais de workflows compartilhados nem transforma a geração/renderização em streaming de tokens.

## Verificação

- 15 testes do transporte e parser: SSE/UTF-8 fragmentados, reasoning separado, JSON privado, cota, limite de tokens, EOF, cancelamento e ausência de repetição após resposta parcial.
- 18 testes de integração em Postgres isolado: consistência anterior preservada; acrescentados bloqueio de ações em Conversar, stream antes do encerramento, ID estável, cancelamento antes do commit e entre slides, continuidade de conversa e histórico recente.
- Quatro testes de SSE e reconciliação no frontend; TypeScript e build Vite aprovados.
- Chrome com serviços sintéticos: texto incremental, indicação de preparação, recibo sem duplicação, Conversar, interrupção, erro de conexão, Markdown seguro e largura móvel.
- Navegador → API isolada → Workers AI real: 26 deltas, 23 atualizações visíveis e um recibo final; primeiro fragmento em 2,05 s e conclusão em 3,59 s. Gráfico real carregado; versão e hash do documento preservados no modo Conversar. Apenas OAuth foi simulado.
- Workers AI real em apresentação sintética: conversa de design, edição restrita ao título solicitado, referência ao histórico e interrupção HTTP com recibo persistido. Primeiros fragmentos nos testes iniciais chegaram em aproximadamente 1,5–2,9 segundos; não é garantia de latência em produção.
- Após uma crítica incorreta de tamanho, foram incluídas proporções calculadas. A reavaliação real reconheceu o gráfico de 82% de largura e 52,5% de altura e corrigiu a afirmação anterior. É uma prova pontual, não um benchmark de qualidade.

Scripts: `npm run test:streaming` e `npm run test:reliability` na API; `npm run test:chat` no web. O teste real `api/scripts/smoke-conversation.cjs --live-ai` recusa bancos que não sejam explicitamente de teste e consome inferência somente quando invocado com essa flag.

## Publicação

Pacote validado em staging isolado. `ops/conversational-agent/publish.sh` prepara build canônico, backup fresco verificado, troca apenas API e frontend e preserva configuração/container anteriores. Não há migration nova ou troca do processor. Publicação usa revisão e artefato web do CI identificados; o estado implantado deve ser registrado após a execução.

O suporte a visão sobre pixels do canvas, ferramentas externas e a avaliação ampliada do modelo continuam como evolução posterior. A análise atual usa a estrutura e as medidas do documento.
