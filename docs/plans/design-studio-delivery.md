# Entrega do Design Studio — 01/11/2026

Implementação organizada em cinco PRs em rascunho, encadeados nesta ordem:

| PR | Entrega |
| --- | --- |
| [#7](https://github.com/soulucasmacedo/outdeck/pull/7) | Documento gráfico próprio, núcleo Rust, contrato TypeScript e migração conservadora. |
| [#8](https://github.com/soulucasmacedo/outdeck/pull/8) | Renderer Rust/WASM, composição WebGPU e alternativa CPU. |
| [#9](https://github.com/soulucasmacedo/outdeck/pull/9) | Editor com pranchetas, camadas, propriedades, Pexels e persistência transacional. |
| [#10](https://github.com/soulucasmacedo/outdeck/pull/10) | Agente executor, tarefas persistidas, retomada e lotes confirmados em tempo real. |
| [#11](https://github.com/soulucasmacedo/outdeck/pull/11) | PNG/JPEG/WebP/SVG/PDF/PPTX híbrido, projeto editável e validação integrada. |

O primeiro PR depende do workspace anterior (#6). Não houve merge, migration,
troca de credenciais nem publicação em produção. O novo fluxo continua protegido
por `DESIGN_STUDIO_ENABLED=1` e exige os binários e arquivos WASM gerados.

## Evidências

- Testes do núcleo: atomicidade, CAS, no-op, undo, proteção manual e gráficos
  vinculados a dados, com rótulo de valores fictícios acima das camadas existentes.
- Sete testes de pixels do renderer: cantos, composição, Blend If, texto, grupos,
  overview e recorte de imagem sem dimensões previamente registradas.
- PostgreSQL isolado: autorização, concorrência, idempotência, rollback,
  cancelamento e undo/redo. O cluster temporário foi encerrado e removido.
- Agente com núcleo Rust real e provedores simulados: criação natural de oito
  páginas, pedidos compostos, proteção de alvos, Pexels, retomada após interromper
  na segunda página e ausência de falsas confirmações.
- Dez testes Rust do exportador: pixels, XML/SVG, texto selecionável no PDF,
  OOXML do PPTX, texto com clipping ainda editável e fallback de composição.
- Smoke Chrome com React e WASM reais: propriedades, drag, histórico, dois lotes
  SSE e PNG 2× baixado, reaberto e conferido por dimensões, SHA-256 e pixels.
- WebGPU real também foi exercitado no Chrome local. A CI cobre compilação WASM,
  fallback CPU, testes de API e smoke do navegador; seus resultados ficam nos PRs.

Os testes automatizados de regressão não chamam Workers AI ou n8n. O aceite
posterior em homologação isolada usou duas chamadas autorizadas por conta e
reaproveitou a proposta capturada para validar correções sem nova despesa.
Conversa e geração usam contas distintas. Resultados e limites em
[09-capacity-and-design-acceptance.md](../changes/09-capacity-and-design-acceptance.md).

## Limites e próximo passo

Esta entrega estabelece uma base extensível; não equivale ao Illustrator completo.
O renderer é híbrido, sem tesselação vetorial integral na GPU, cache completo de
tiles, CMYK/ICC ou colaboração simultânea. O modelo recebe geometria e metadados;
não faz inspeção visual dos pixels por conta própria.

O PPTX referencia fontes por família e pode rasterizar um prefixo de camadas para
preservar efeitos dependentes do fundo. O recibo informa essas adaptações. A
aparência final deve ser homologada também no PowerPoint. O projeto `.outdeck`
preserva referências à biblioteca; ainda não empacota imagens para uso offline.

O ambiente separado já validou execução, edição, WebGPU e exportações com um
briefing real. A revisão da pilha e a homologação visual no PowerPoint continuam
pendentes antes de propor publicação em produção. Instruções em
[design-studio-local.md](design-studio-local.md),
[design-agent-tools.md](design-agent-tools.md) e
[README dos exportadores](../../design-export/README.md).
