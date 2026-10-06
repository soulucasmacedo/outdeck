# OutDeck Reference Studio v4

Workflow paralelo: **OutDeck - Reference Studio v4 (7 estilos + refino)**.

- ID: `outdeckrefv4a1004`
- Webhook: `https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4`
- Renderer isolado: `outdeck-processor-reference-v4`
- Backup preservado: `OutDeck - Workers AI + Compositor Editorial`, ID `74ecb7f88caa4952`
- O pipeline anterior e o renderer `pptx-processor` não são sobrescritos.

## Escolher uma referência

Envie `themeConfig.design_family` ou escreva `Estilo: campaign_cream` no briefing destinado ao novo webhook. O padrão é campanha editorial creme, marrom e marsala.

| Família | Referência | Tipografia | Composição |
| --- | --- | --- | --- |
| `brand_mono` | Branding Amberi | Poppins + Manrope | Contraste preto/branco, fotos em P&B, regras finas, hierarquia de marca |
| `portfolio_coral` | Modern portfolio | Montserrat + Manrope | Coral, panorama, assimetria, fotos com cantos suaves |
| `power_lime` | Power fitness | Barlow Condensed + Manrope | Preto/lima, fotos em P&B, rail lateral, números de navegação |
| `resume_olive` | Resume editorial | Barlow Condensed + Manrope | Creme/oliva, colunas, hierarquia condensada e leitura legível |
| `fashion_grid` | Portfolio showcase | Montserrat + Manrope + DM Serif Display | Grade com bordas e divisores, fotos editoriais e acento serifado |
| `campaign_cream` | Campaign brief | Barlow Condensed + Manrope + DM Serif Display | Creme/marsala, fotografia, mosaicos, listas e ritmo editorial |
| `pitch_orange` | Pitch arquitetônico | Montserrat + Manrope | Branco/cinza/laranja, fotos P&B, planos e cantos cortados |

`themeConfig.preserve_brand_palette: true` permite adaptar fundo e acento à marca. Caso contrário, a família mantém a paleta da referência. As imagens enviadas orientam a gramática visual; logos, textos e dados de demonstração não são reproduzidos.

## Fluxo

1. Normalizar briefing e selecionar uma família.
2. Qwen no Workers AI escreve copy e storyboard em JSON, seguindo o contrato com quantidade de slides e pontos concretos.
3. Validar narrativa e impedir JSON incompleto, copy superficial, fragmentos de código e gráficos sem evidência. A revisão condicional recebe todos os slides reprovados, com índices base zero e contagens reais de palavras. Ela retorna apenas os slides corrigidos; os aprovados são preservados. Índices duplicados, ausentes ou não solicitados são rejeitados. Se a revisão também falhar, a geração é encerrada com erro explícito.
4. Buscar fotografias, patterns e catálogo de SVGs.
5. Compor slots editáveis com dimensões determinísticas, preservando frases e títulos.
6. Refinar canvas: contraste, limites, títulos, proporções e ausência de sobreposição entre textos.
7. Validar assets e importar mídia com atribuição.
8. Renderizar PPTX, PDF e prévias no serviço separado. Conferir a integridade do PPTX e a presença do PDF e de todas as prévias antes de marcar a geração como concluída.

O refinador de design não faz outra chamada LLM. Ajusta tamanho de texto e, se necessário, recompõe o slide numa grade maior. A revisão condicional de copy usa o mesmo provedor, somente quando necessária. O orçamento de seis fotos distintas é aplicado pelo código. Não insere uma fotografia global sem relação com a busca do slide; uploads pertinentes têm prioridade. A seleção médica considera descrições em português e inglês e exclui cenas cirúrgicas e aplicação de cosméticos. Fotografias horizontais usam uma disposição que preserva o contexto. Texturas são tiles de `0.65 in`, nunca imagens esticadas.

## Renderer

A correção de imagem mede o arquivo original para calcular contain/cover. O renderer anterior usava as dimensões da própria caixa para determinar a proporção. O novo também mantém a proporção do fallback SVG usado pelo LibreOffice, reconhece fontes por elemento, instala fontes com permissões para seu usuário e mantém fotos com tratamento P&B como objetos de imagem no PPTX. Manrope e Montserrat usam pesos estáticos Regular/Bold para evitar que o PDF escolha uma variante fina por padrão. O prazo das prévias foi ampliado após o teste de 21 páginas.

O PDF fixa a aparência. Para editar o PPTX mantendo a tipografia, instale no computador as famílias indicadas na tabela; as fontes não são incorporadas ao arquivo PPTX.

## Conexão com a plataforma

O workflow novo está publicado e atende seu próprio webhook. Após a autorização para conectar a API, a plataforma passou a usar `https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4`. A API foi recriada com o novo ambiente e a dashboard recebeu o seletor dos sete estilos, biblioteca e histórico de versões. Consulte `../dashboard-v4/README.md` para uso e backups dessa publicação.

Na dashboard, escolha uma das sete referências na etapa Design. Pela API, envie `themeConfig.design_family`; o webhook também aceita uma linha como `Estilo: fashion_grid` no briefing. O caminho anterior permanece disponível para rollback.

Fontes e licenças: [Google Fonts](https://github.com/google/fonts). Estrutura de saída: [Workers AI JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/).

## Reproduzir verificações locais

```powershell
node ops/reference-v4/build.js ops/reference-v4/workflow-backup.json ops/reference-v4/workflow.json
node ops/reference-v4/check.js
node ops/reference-v4/prepare-renderer.js
```

Os exports de workflow preservam credenciais internas do sistema. Não publique esses arquivos; estão excluídos pelo `.gitignore`. A documentação, prompts e código do compositor não contêm as chaves.

Não há garantia de ausência de falhas do provedor ou equivalência pixel a pixel com as imagens de referência. O schema e os guards barram erros conhecidos; a inspeção visual das exportações ainda é necessária. Imagens médicas ilustram o tema e não representam resultados individuais.
