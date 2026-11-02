# Refatoração autorizada em cinco PRs

Data: 01/11/2026. Base: código atual do OutDeck, incluindo a correção de contas
Workers AI já aplicada em produção. Os PRs são encadeados; cada um tem sua
própria entrega e validação. Publicação e migração em produção ficam separadas.

| PR | Entrega | Aceite |
| --- | --- | --- |
| 1 — Documento | Núcleo Rust nativo/WASM, contrato TypeScript, pranchetas independentes, operações atômicas, recibos, capacidades e migração conservadora dos decks. | Criar projeto vazio, editar por ID, rejeitar campos/efeitos inválidos, detectar no-op, desfazer inclusive o nascimento e preservar dados legados. |
| 2 — Renderização | Cena resolvida, compositor WebGPU/wgpu, recursos/fontes, bridge WASM e alternativa CPU explícita. | Mesmo documento com pranchetas de tamanhos diferentes; caminhos, texto, imagens, cantos e composição renderizados sem PowerPoint. |
| 3 — Editor | API autenticada, persistência/CAS/idempotência/histórico, biblioteca, novo estúdio com canvas, ferramentas, camadas, propriedades e Pexels. | Criar e salvar projeto nativo, alterar objetos e pranchetas, importar apresentação sem sobrescrevê-la, inserir/substituir imagem e desfazer/refazer. |
| 4 — Agente | Tarefas e briefing persistidos, ferramentas sobre o mesmo núcleo, operações progressivas, retomada, cancelamento, dados ilustrativos autorizados e recibos. | Não repetir promessa sem ação; criar/editar pranchetas e inserir gráfico ilustrativo no alvo certo; progresso corresponde a commits e não a frases do modelo. |
| 5 — Exportadores | PNG/JPEG/WebP/SVG/PDF diretos, projeto editável e PPTX híbrido com política explícita para efeitos incompatíveis. | Arquivos reais validados, dimensões/versão corretas, fontes/assets resolvidos sem URLs arbitrárias; PNG/PDF não dependem de PPTX. |

## Preservação e rollout

- A interface atual permanece disponível durante a migração.
- O novo estúdio exige `DESIGN_STUDIO_ENABLED=1`, binaries nativos e a migration
  aditiva específica; a configuração padrão não troca o fluxo de produção.
- O documento nativo é a fonte de verdade. Exportadores trabalham com snapshot
  imutável de uma versão, sem modificar o original.
- Assets e fontes são resolvidos por catálogo/IDs autorizados; tokens ficam no servidor.
- Manter contas separadas para conversa e geração. Não usar fallback de conta
  silencioso nem modelos reais em testes automatizados por padrão.
- PRs em rascunho até completar seus checks. Não mesclar branches anteriores,
  reiniciar n8n, aplicar migrations ou publicar containers como parte desta tarefa.

## Validação

Testes unitários do núcleo, render/export com fixtures, testes de API com banco
isolado e smoke de navegador com provider simulado. Uma ferramenta só é
anunciada ao agente se seu caminho de execução estiver implementado. Efeitos
não representáveis por um formato produzem fallback declarado ou erro claro.

O protótipo não promete equivalência integral ao Illustrator. O contrato foi
desenhado para crescer por ferramentas e backends sem voltar a limitar o
documento pelas capacidades do PowerPoint.
