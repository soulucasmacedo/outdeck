# Três soluções para execução verificável do agente

Data: 15/11/2026, America/Sao_Paulo.
Estado: diagnóstico e proposta, sem implantação nesta análise.

## Diagnóstico comprovado

Pedido auditado no projeto `b9fc8700-c344-450f-927e-54236c0a8582`:

> dentro de todos os slides coloque mais vetores de olhos e blefaroplastia.

A produção está na revisão `65518be51424b5ff450f92c35a31f7a1012ad4e2`.
O histórico confirma oito pranchetas, uma transação na versão 2 e inserção
de um grupo com um path apenas em `bleph:01`. A mensagem foi persistida como
`completed`, sem erro, com a resposta “SVG inserido com origem preservada.”
O limite configurado é de quatro respostas de modelo por turno. Isso pode
encerrar trabalho parcial; não explica nem justifica declarar cobertura total.
Uma resposta pode conter várias ferramentas, portanto quatro respostas não
significam necessariamente quatro slides.

Causas no código:

- `api/src/services/design-agent.ts`: `all` reconhece o pedido global e
  `allowedBoards()` autoriza as oito páginas. Autorizar não enumera obrigações.
- O ramo de extensões executa `use_svg`, guarda o receipt e reaproveita a mensagem
  da ferramenta. A ferramenta opera em um `artboard_id` por chamada.
- A proteção `answer.done && all && semanticTextRoles...` verifica alvos restantes
  apenas para determinados pedidos de texto. Não cobre inserção de ilustrações.
- O encerramento geral usa `receipts.some(r => r.changed)` e `answer.done`.
  Uma alteração em uma página satisfaz essa condição.
- `use_svg` também pode apenas registrar um recurso, sem inseri-lo. Registro
  de asset/font nunca deve contar como entrega visual.
- `receipt.changed_artboards` ficou vazio nessa inserção de nós. A cobertura
  precisa ser derivada das operações e dos nós/pranchetas antes e depois;
  contar somente esse campo introduziria outra falha.
- O canvas não foi renderizado e inspecionado como condição de conclusão desse
  pedido. Não há comprovação de tema, tamanho visível ou ausência de sobreposição.

Reprodução local: `tmp/repro-global-vector-coverage.cjs`, com resposta de modelo
simulada e núcleo Rust real. Resultado: `requested_pages=8`, `modified_pages=1`,
`terminal_status=completed`. Não houve chamada real à IA nem mutação de produção
nesta auditoria. O resultado está em `tmp/global-vector-repro-result.json`.

As validações anteriores de persistência, geometria e renderização não cobriam
essa obrigação de edição global. A correção anterior de ordem do texto resolve
outro problema; ela não constitui verificação geral de cumprimento de tarefas.

## Solução 1 — Executor nativo com contrato de tarefa

Usar o JSON nativo `outdeck.design/1` e as operações já existentes. O modelo
interpreta e propõe; o servidor controla alvos, restrições e término.

Antes de qualquer escrita, congelar o conjunto de alvos da versão atual:

```json
{
  "intent": "add_illustrations",
  "targets": ["bleph:01", "bleph:02", "bleph:03", "bleph:04", "bleph:05", "bleph:06", "bleph:07", "bleph:08"],
  "subject": ["eye", "eyelid"],
  "preserve": ["existing_text", "existing_artboards", "unrelated_objects"],
  "required_evidence": ["new_relevant_illustration_per_target", "visible_render", "no_new_text_occlusion"]
}
```

O exemplo é uma proposta de contrato, não uma ferramenta já implementada.
A quantidade e a posição planejadas por página ficam explícitas antes da
execução. A decisão artística continua livre dentro desse contrato.

Implementar:

1. Resolvedor de alcance: lista concreta de páginas/objetos, preservada no job.
2. Consulta semântica da cena: hierarquia, transforms, bounds, textos/fontes,
   locks, máscaras, layers, assets e áreas disponíveis.
3. Ferramentas de objetivo: planejar/aplicar ilustrações a um conjunto de páginas,
   além das primitivas existentes. Evitar exigir que o modelo emita repetidamente
   todas as operações mecânicas de cópia, IDs e registro de assets.
4. Plano validado por schema no servidor; preview no núcleo real; CAS antes de
   salvar. Modelo, versão e tamanho de resposta não substituem essa validação.
5. Verificação de cobertura por obrigação e alvo, usando o estado persistido.
   Asset registrado, metadado de intenção, mudança de opacidade irrelevante,
   grupo vazio e nó invisível não satisfazem uma ilustração solicitada.
6. Conclusão calculada pelo servidor. `done` do modelo vira sugestão. Falta de
   cobertura mantém status `partial`, `running` ou `blocked`, com motivo e IDs.

Para oito ilustrações simples, um batch nativo pode caber no limite atual de
500 operações. Trabalhos maiores exigem batches persistidos e agrupamento de
histórico por tarefa; não elevar limites indiscriminadamente.

Vantagem: precisão de edição, alcance e preservação aproveitando o núcleo atual.
Limite: JSON válido não comprova que a ilustração está bonita ou tem o tema
correto; exige a verificação visual da solução 3 para essa parte.

Referência: [Cloudflare — JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/).
A documentação inclusive exige tratar falhas de atendimento ao schema.

## Solução 2 — Agente que opera o editor pelo navegador

Dar ao agente controle de um navegador com Playwright: abrir o documento,
selecionar páginas, operar ferramentas, observar o resultado e salvar. A base
de Playwright já existe nos testes do OutDeck; o agente de produção não possui
esse executor de interface hoje.

Implementar:

1. Sessão autenticada, isolada e vinculada ao usuário/documento; autorização
   conferida em cada ação, sem expor token ao modelo.
2. Seletores estáveis e árvore acessível dos objetos do canvas, com IDs e bounds.
   Um canvas WebGPU é uma superfície; um SVG desenhado dentro dele não vira
   automaticamente um elemento DOM que um locator consegue selecionar.
3. Paridade das ferramentas manuais necessárias: importação/edição de vetores,
   layers, seleção e composição. Um botão ausente não é resolvido por auto-wait.
4. Percurso explícito pelos oito alvos, evidência antes/depois por página e
   conferência do estado salvo pelo backend.
5. Precondições após cada ação, tratamento de foco, carregamento, diálogos,
   latência, mudanças manuais concorrentes e falhas de sessão.

Vantagem: observa a experiência real e alcança ações disponíveis somente na UI.
Limite: mais passos de interação e manutenção de seletores. Clicar com sucesso
não comprova tema, legibilidade nem cumprimento de todos os slides. Continua
dependendo de contrato e verificação para concluir.

Referências: [Playwright — actionability](https://playwright.dev/docs/actionability),
[screenshots](https://playwright.dev/docs/screenshots).

## Solução 3 — Agente híbrido com execução durável e revisão visual

Planejador, executor e verificador têm responsabilidades separadas:

```text
pedido → contrato → plano por página → execução nativa
                                      ↓
                                renderização real
                                      ↓
                            verificação de dados + visão
                                      ↓
                      corrigir pendências ou concluir com evidências
```

O executor usa a API nativa como caminho principal; o navegador pode observar
o editor e realizar ações que ainda não tenham API. O verificador recebe o
pedido original, o contrato e as imagens efetivas, e não apenas a descrição
produzida pelo executor.

Implementar:

- Uma fila de itens por alvo, com estados planejado/aplicado/renderizado/
  verificado/bloqueado, IDs estáveis de operação e versão-base.
- Checkpoints no PostgreSQL e worker com lease, retomada e tentativas limitadas.
  A expiração de um turno de chat não transforma uma tarefa parcial em concluída.
- Preservar versões, autorização e cancelamento. Se o usuário alterar a cena,
  revalidar/replanejar apenas os itens afetados, sem sobrescrever edições novas.
- Render antes/depois para cada página e conferência de: novo conteúdo relevante,
  visibilidade, legibilidade, contraste, recorte e oclusão do texto existente.
- Verificações determinísticas para IDs, contagem, texto, locks e geometria;
  revisão visual/semântica adicional para tema e composição. Avaliação visual
  automática tem incerteza e deve poder devolver “não comprovado”.
- Progresso real: “5 de 8 páginas verificadas”. A frase final deriva do relatório
  de verificação, com identificação de pendências, nunca só do receipt de um SVG.
- Retentativa sem duplicar recursos. O loop corrige itens reprovados até o limite
  definido; ao atingir o limite, registra o impedimento concreto e mantém o estado.

Vantagem: cobre execução, retomada e aparência efetiva. Limite: maior trabalho
de orquestração e custo de renderização/revisão. Não torna julgamento artístico
infalível. Pode ser feito na stack atual, sem migrar o editor inteiro.

Referência de durabilidade/retomada: [Temporal — Workflow Execution](https://docs.temporal.io/workflow-execution).
É referência do padrão, não decisão de instalar Temporal nesta proposta.

## Recomendação

Implementar primeiro o contrato e o executor da solução 1, depois a verificação
e retomada da solução 3. Usar Playwright para testes ponta a ponta e como
contingência operacional onde as ações nativas ainda não existirem.

Ordem concreta:

1. Bloquear conclusão falsa em edições globais; distinguir registro de recurso
   de aplicação visual. Cobrir todos os tipos de edição, além de texto.
2. Ferramenta de aplicação por conjunto de páginas e relatório por alvo.
3. Worker durável com continuidade automática e idempotência por item.
4. Renderização e verificador visual, com evidências expostas no chat.
5. Ponte semântica de UI e executor Playwright para funções sem API.

Não garantir zero erros de interpretação ou de arte. Exigir que os critérios
objetivos sejam validados e que resultado parcial/não comprovado seja informado
como tal. Melhorar prompt ou trocar modelo pode ajudar a proposição, mas não
substitui as garantias da aplicação.

## Critérios de aceitação obrigatórios

1. Pedido em oito páginas, ferramenta aplicada em uma: nunca `completed`.
2. `asset.put` sem nó inserido: zero páginas visualmente atendidas.
3. Inserção em página fora do escopo: recusada antes de salvar.
4. Vetor fora da página, escondido, transparente ou totalmente encoberto:
   não satisfaz a condição de visibilidade.
5. Registro válido com desenho irrelevante: cobertura semântica não comprovada.
6. Sete páginas válidas e uma bloqueada: sete verificadas e uma pendência
   explícita; não anunciar todas concluídas nem destravar o objeto sozinho.
7. Repetição após perda de confirmação: nenhuma duplicação.
8. Reinício durante página cinco: retomar pendentes com o mesmo conjunto de alvos.
9. Edição manual concorrente: revalidar versão; preservar o trabalho do usuário.
10. Texto e páginas existentes preservados quando o pedido só adiciona vetores.
11. Novos vetores visíveis nos oito PNGs e na exportação; sem cobrir texto.
12. Resultado informado pelo chat corresponde ao documento persistido.

Testes de controle podem usar provedores simulados e núcleo/renderers reais.
Aferir qualidade artística e entendimento do modelo requer avaliações reais
autorizadas; uma suíte simulada aprovada não comprova essa qualidade.
