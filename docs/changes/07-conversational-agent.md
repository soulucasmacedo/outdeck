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

O transporte padrão usa `/ai/v1/chat/completions` com streaming real. O endpoint `/ai/run` pode entregar GPT-OSS de forma síncrona; permanece como opção explícita para outros modelos. O cliente aceita os envelopes SSE compatível e nativo, separa UTF-8 fragmentado e exige encerramento confirmado. Uma resposta truncada, cancelada ou limitada por tokens não vira operação de edição. Falhas após o início do stream não reiniciam a inferência automaticamente. Referências: [compatibilidade da Cloudflare](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/) e [adaptador oficial](https://github.com/cloudflare/ai/blob/main/packages/workers-ai-provider/src/workersai-chat-language-model.ts).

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

Publicado em 31/10/2026 após autorização explícita para backup e rollback. Código de runtime: `b31257b80274f6cabd380eff813fc4af38d9e694`. [PR #5](https://github.com/soulucasmacedo/outdeck/pull/5), com os [seis checks do CI aprovados](https://github.com/soulucasmacedo/outdeck/actions/runs/41243927998).

`ops/conversational-agent/publish.sh` executou build canônico, backup fresco verificado e troca apenas da API e frontend. API: outdeck-api:conversation-20261031, com a revisão acima; frontend: artefato outdeck-web do mesmo CI, index-1UqLNfO3.js e index-CoBA83PU.css. Não houve migration ou troca do processor.

Backup e rollback preservados na pasta /root/outdeck-release-20261031/conversation-20261031: before-publish.dump, api.env.before-publish, index.before-publish.html, engine.before-publish.wasm e fonts.before-publish.tar. Container anterior: pptx-api-before-conversation-20261031. A configuração privada nova foi gravada na configuração canônica somente depois das verificações de saúde e do frontend público. O retorno automático não precisou ser acionado.

Teste após a publicação, via HTTPS público e com o novo Workers AI: 11 deltas, primeiro fragmento em 1,75 s e conclusão em 2,52 s. O pedido somente de conversa na cópia Nexora preservou versão/hash da cópia e do original. API e processor healthy; os doze containers restantes (processor mais onze serviços de outros projetos) mantiveram os IDs. Sem reinício da VPS ou troca de senha.

Staging foi encerrado após o aceite para liberar memória; seus volumes sintéticos foram preservados e o banco descartável adicional removido. Não confundir o backup e o container desta entrega com os da release anterior, que também foram preservados.

O suporte a visão sobre pixels do canvas, ferramentas externas e a avaliação ampliada do modelo continuam como evolução posterior. A análise atual usa a estrutura e as medidas do documento.
