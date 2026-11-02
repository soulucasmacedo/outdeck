# Agente do documento nativo

O agente novo usa os mesmos comandos Rust que a interface. O texto do modelo não
é confirmação de escrita: apenas um recibo `changed=true` permite anunciar uma
versão salva. Respostas de conversa sem operações deixam explícito que o documento
não mudou. Pedidos simples de geometria/opacidade usam roteamento determinístico;
pedidos compostos não são encerrados após executar somente a primeira intenção.

Ferramentas implementadas: inspecionar a cena estruturada, criar pranchetas,
aplicar operações validadas, compor gráficos com dataset vinculado, pesquisar no
Pexels e inserir a imagem importada. Texto, caminhos, grupos, bordas, gradientes,
blends, Blend If e efeitos usam o contrato de operações. Inspecionar a cena retorna
geometria e metadados: não equivale a uma revisão visual de pixels pelo modelo.

A migration `004_design_agent.sql` adiciona tarefas, mensagens, briefing, alvo,
perguntas pendentes, plano de geração e recibos. O plano é salvo antes da criação
incremental; cada prancheta recebe identificadores do pedido e índice para retomar
após cancelamento sem duplicação. A versão do documento continua sendo protegida
por CAS. Conteúdo manual exige alvo explícito; locks permanecem protegidos.

`POST /api/v1/designs/:id/agent/messages` recebe `message_id`, `message` e contexto
de seleção/prancheta. O SSE transmite `activity`, `document`, `message`, `task`,
`error` e `done`. Atividades são públicas e vinculadas à execução das ferramentas;
não transmitem raciocínio privado. Só lotes JSON completos e validados são salvos.
Interromper uma conexão preserva as etapas já confirmadas.

Um gráfico que precisa de valores mantém o alvo entre mensagens. Dados de exemplo
exigem consentimento no chat e ganham uma indicação visível de dados fictícios.
Seleção antiga ou prancheta ativa não substituem silenciosamente o alvo pendente.

Conversas usam `WORKERS_AI_*`. Geração usa exclusivamente
`WORKERS_AI_GENERATION_ACCOUNT_ID` / `WORKERS_AI_GENERATION_API_TOKEN`; configure
a segunda conta explicitamente. Não há empréstimo automático da conta do chat nem
retries de quota. Cada turno limita a quatro respostas de modelo, preservando o
briefing e as etapas concluídas se o provedor falhar.

```sh
cargo build --locked --manifest-path design-core/Cargo.toml
cd api && npm run build && node --test tests/design-agent.cjs
```

Os testes executam o Rust real com modelo e mídia simulados. O smoke do navegador
também usa o renderer WASM real e duas atualizações SSE confirmadas, sem chamar IA.
