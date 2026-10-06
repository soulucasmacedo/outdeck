# OutDeck — referências v5

Conferência final: 05/10/2026. API e processador saudáveis, banco disponível, dashboard HTTP 200 e webhooks v4/v5 publicados.

## Entrega

Três famílias editáveis foram incorporadas ao motor, preservando as características das imagens fornecidas. As referências verticais de website foram distribuídas em slides 16:9.

| Família | Elementos preservados | Exemplo |
|---|---|---|
| Editorial tipográfico | Display condensado pesado, ponto inicial, molduras finas, blocos retos, contraste alternado, retratos e galerias assimétricas. | [PDF](preview-artifacts/brutal_editorial/presentation.pdf) · [PPTX](preview-artifacts/brutal_editorial/presentation.pptx) |
| Portfólio de criador | Fotografia de portfólio, títulos condensados, fundos alternados, cartões de projeto e processo semicircular ligado a cápsulas. | [PDF](preview-artifacts/creator_portfolio/presentation.pdf) · [PPTX](preview-artifacts/creator_portfolio/presentation.pptx) |
| Marca em blocos arredondados | Base escura, hero dividido, cartões grandes com cantos arredondados, cápsulas e módulos com espaço interno generoso. | [PDF](preview-artifacts/rounded_brand/presentation.pdf) · [PPTX](preview-artifacts/rounded_brand/presentation.pptx) |

Os exemplos usam as cores das referências para comparação. Na plataforma, essas cores são substituídas pela paleta do usuário. A [análise das referências](REFERENCIAS.md) detalha as decisões de composição.

## Frontend e API

- O passo de design solicita quatro cores: fundo, leitura/base escura, destaque e apoio, com seletor e hexadecimal.
- A escolha de modelo foi retirada do formulário. O agente escolhe uma família a partir do briefing, público, fotografias e preferências de composição.
- A família permanece consistente no deck; os módulos variam conforme o papel de cada página.
- Dez famílias estão disponíveis ao agente: sete anteriores e três novas.
- A API recusa cores inválidas antes de enfileirar e registra a paleta fornecida.
- O callback final salva arquivos, revisão, família escolhida, justificativa e manifesto de composição. O pedido permanece em seleção automática para uma nova versão.
- API e frontend foram compilados e publicados. A dashboard respondeu HTTP 200 e a saúde da API confirmou o banco disponível.

## Motor e roteiro

O agente escreve a copy e escolhe a direção. O compositor determina fontes, módulos, geometria e camadas. Não depende de coordenadas ou SVG livre desenhados pelo modelo.

As famílias novas usam Anton/Manrope ou Barlow Condensed/Manrope/DM Serif Display. Imagens mantêm proporção, e o raio dos cantos das fotos é convertido para a unidade exigida pelo processador. Fotografias de stock são identificadas como ilustrativas. Anexos pertinentes podem ser priorizados; PNG com transparência mantém seu recorte.

Agendas são derivadas dos títulos reais do roteiro. Rótulos desalinhados são recompostos a partir dos pontos existentes, sem reescrever a informação. Texto extenso recebe módulos maiores da própria família, com registro na auditoria.

A paleta é aplicada a todas as famílias. O refinamento calcula contraste por superfície e camada; usa uma cor fornecida com pelo menos 4,5:1 e recorre a preto/branco apenas quando necessário para leitura.

## Problemas encontrados e corrigidos

| Problema observado | Correção |
|---|---|
| Copy curta demais com Qwen/Llama, inclusive após revisão | Escrita e revisão passaram para GPT OSS 120B no Workers AI; as verificações semânticas continuam obrigatórias. |
| Schema rígido com Llama produziu fragmentos de listas dentro de strings | Experimento retirado do workflow publicado; esses fragmentos são recusados pelo validador. |
| Linhas de dados do n8n sem vínculo individual após juntar buscas de fotos | Referências a briefing e deck consolidados usam o primeiro item da execução. |
| Expressão inválida no callback final deixou geração em persistência | Um node Code prepara o objeto completo; o HTTP Request envia o objeto diretamente. |
| Agenda vazia quando o agente não forneceu pontos | Índice composto com os títulos reais das próximas páginas. |
| Título da capa editorial podia sobrepor o rótulo na variante sem foto | Altura reservada para o título ajustada; sobreposição conferida. |
| Capa sem foto apesar de candidato pertinente | Correspondência de termos em português/inglês ampliada, incluindo estúdio, iluminação e colaboração. |
| Cantos de fotografia diferentes dos cartões | Conversão de polegadas para proporção da imagem, preservando o raio visual. |
| O canvas da revisão conservava IDs Pexels antes da importação, enquanto o renderer recebia arquivos resolvidos | O callback consolida a especificação com os mesmos slides e caminhos de imagem enviados ao processador. |

A configuração dos modelos usa a conexão já existente, sem contratar plano ou habilitar cobrança. A disponibilidade e os limites da conta continuam externos ao OutDeck. [Modelo na Cloudflare](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/).

## Evidências

- 240 canvases: dez famílias × três paletas × oito páginas. Limites, títulos, sobreposição de textos e contraste passaram.
- 24 canvases adicionais: o roteiro real recomposto nas três novas famílias, incluindo o índice com seis títulos.
- Três exemplos completos renderizados pelo processador real: 24 páginas, três PDFs, três PPTXs e 24 previews. Arquivos conferidos por tamanho e SHA-256.
- PPTXs não vazios e ZIPs válidos; PDFs e previews gerados sem warnings do processador nos três exemplos.
- Inspeção visual de 32 páginas finais: 24 dos três exemplos e oito da última geração real, incluindo cantos, enquadramentos, títulos e módulos nos previews.
- Gerações reais pela API, com seleção automática, callback final, revisão e downloads registrados no banco. A paleta bege/marrom/marsala foi mantida.
- Última execução n8n: `11612`, sucesso automático; job `e8a0e846-fabb-41a6-bd4e-692994794c5a`, estado `COMPLETED`, família `rounded_brand`, oito páginas e dez arquivos. A revisão no banco conservou a imagem importada com caminho de armazenamento, sem depender novamente da busca Pexels. As quatro cores fornecidas foram mantidas: `F4EDE2`, `382824`, `7A3444`, `A96D58`.

O exemplo gerado pela API está em [PDF](preview-artifacts/live-generation/deck.pdf), [PPTX](preview-artifacts/live-generation/deck.pptx) e [registro da validação](preview-artifacts/live-generation/validation.json).

## Limpeza dos testes próprios

Após capturar os exemplos localmente, foram excluídos os dois projetos de validação criados nesta implementação: duas apresentações, 12 jobs, 50 arquivos de geração (15.298.037 bytes), nove diretórios de renderizações diretas e 18 imagens importadas conhecidas. A rotina verificou os IDs, nomes e referências antes de remover; nenhum registro do usuário foi incluído.

Os exemplos locais, backups e histórico de execuções n8n foram preservados. Não foi realizada uma varredura de órfãos antigos de origem desconhecida. O [resumo da última limpeza](preview-artifacts/cleanup-summary.json) documenta o segundo lote; os números acima incluem os dois lotes.

## Publicação e preservação

- Workflow atual: `outdeckrefv5a1005`, webhook `pptx-generate-reference-v5`.
- Workflow v4: `outdeckrefv4a1004`, preservado e publicado no webhook anterior.
- API conectada ao webhook v5; renderer v4 reutilizado com recursos nativos compatíveis.
- Ambiente anterior, frontend, API e dumps privados dos bancos preservados em `/root/outdeck-release-20261005/reference-v5`.
- Arquivos privados de workflows e execuções não devem ser publicados, pois contêm dados da integração.

## Limites da validação

A inspeção visual cobre os exemplos fornecidos e o roteiro de validação. Não representa todas as combinações de conteúdo, paletas e fotografias. A interação da dashboard em um navegador do usuário não foi inspecionada; compilação, publicação e integração API/banco foram conferidas.

O recorte automático de fundo não faz parte desta entrega: retratos recortados exigem PNG transparente. Sem foto pertinente, o motor utiliza uma variante tipográfica da família e registra o motivo. A seleção automática permanece sujeita à qualidade e disponibilidade das respostas do provedor.
