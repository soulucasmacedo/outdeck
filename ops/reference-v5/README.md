# OutDeck Reference Studio v5

## Composições

As três novas referências são reconstruções editáveis adaptadas a slides 16:9. O detalhamento está em [REFERENCIAS.md](REFERENCIAS.md).

| Família | Gramática preservada |
|---|---|
| `brutal_editorial` | Títulos condensados com ponto inicial, painéis retos, moldura fina, fotografia assimétrica e alternância de contraste. |
| `creator_portfolio` | Fotografia de portfólio, alternância de fundos, cartões de projetos, galerias e processo semicircular ligado a cápsulas. |
| `rounded_brand` | Base escura, cápsula de seção, grandes cartões arredondados, fotografia em painéis e módulos com bastante espaço interno. |

As sete famílias anteriores continuam disponíveis ao agente. A paleta histórica dos modelos não substitui as cores do usuário.

## Fluxo de criação

1. Frontend recebe briefing, fontes, imagens e quatro cores.
2. O agente escreve o roteiro e escolhe uma família para o deck inteiro.
3. Copy inválida recebe um único ciclo de revisão direcionado aos slides recusados.
4. O compositor escolhe módulos da família, ajusta texto sem cortá-lo e seleciona fotos pertinentes.
5. São conferidos títulos, geometria, sobreposição de textos e contraste real das camadas.
6. Após validar assets, o canvas passa novamente pelo refinamento de contraste.
7. O processador gera PDF, PPTX e previews; o callback grava revisão, arquivos, direção e manifesto no banco.

A validação distingue texto de conteúdo e texto de abertura/ação. Slides de conteúdo exigem explicação desenvolvida; capa e encerramento aceitam descritores curtos e ações concretas, sem preencher o layout com palavras apenas para atingir uma contagem.

Rótulos de módulos são metadados de composição. Quando o modelo devolve uma quantidade diferente de rótulos e pontos, os rótulos são derivados das primeiras palavras dos pontos aprovados; a informação original não é reescrita nem descartada.

A escrita e a revisão usam GPT OSS 120B hospedado no Workers AI pela conexão existente, com uma chamada editorial de reparo quando necessária e retentativas transitórias limitadas. O contrato pede JSON, e o validador confere estrutura, conteúdo e integridade. A disponibilidade do serviço e a franquia da conta continuam sendo limites externos; não foi contratado um plano nem habilitada cobrança. [Documentação do modelo na Cloudflare](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/).

Os retestes com Qwen e Llama mostraram copy incompleta; o experimento de schema rígido com Llama produziu trechos de listas dentro de strings. Essa configuração não é a utilizada no workflow publicado. `copy-schema.js` registra o schema experimental; as verificações semânticas continuam obrigatórias e impedem que esses trechos sejam renderizados.

## Contrato da paleta

```json
{
  "design_family": "auto",
  "style_selection": "agent",
  "brand_palette": {
    "background": "F4EDE2",
    "ink": "382824",
    "primary": "7A3444",
    "secondary": "A96D58"
  }
}
```

As quatro cores representam fundo, leitura/base escura, destaque e apoio. Valores aceitos: hexadecimal com seis dígitos, com ou sem `#`. Valores inválidos são recusados antes de enfileirar. Texto recebe uma cor da paleta com contraste mínimo de 4,5:1; preto ou branco são usados apenas quando nenhuma cor fornecida oferece leitura suficiente.

`resolved_design_family` registra o modelo escolhido após a conclusão. O pedido continua com `design_family=auto`, permitindo nova escolha em uma nova versão. O manifesto da revisão mantém a direção, paleta, auditoria de canvas e especificação final com assets importados.

## Imagens e geometria

- Pexels: assunto descrito em inglês, comparação com descrições em português/inglês, proveniência da busca e limite de seis fotos distintas por deck.
- As três novas famílias identificam fotos de stock como imagens ilustrativas no próprio slide, sem identificar pessoas como integrantes reais da equipe.
- Anexos: o agente pode selecionar `preferred_asset_id` de uma imagem fornecida. IDs inventados não são usados.
- PNG transparente mantém sua transparência. Não há recorte automático de fundo; uma foto opaca recebe enquadramento proporcional.
- Quando falta uma foto pertinente, usa-se uma composição tipográfica completa; nenhum placeholder vazio é inserido.
- As fotografias são ilustrativas e os créditos acompanham as notas do PPTX.
- Cantos dos cartões são medidos em polegadas. Os cantos das fotos são convertidos para a proporção exigida pelo renderer, mantendo o mesmo raio visual.
- Copy extensa recebe módulos maiores da própria família, preservando as palavras e registrando a mudança na auditoria.
- Agendas usam os títulos reais do roteiro, inclusive quando o agente não fornece pontos adicionais. O índice mantém números e cores da família.
- Páginas tipográficas sem foto recebem uma composição própria; no sistema arredondado, mensagem e explicação podem ocupar painéis separados.

## Operação e backups

- Workflow novo: `outdeckrefv5a1005`, webhook `pptx-generate-reference-v5`.
- Workflow v4: `outdeckrefv4a1004`, preservado e publicado.
- API e frontend da versão anterior, ambiente e dumps privados dos bancos foram preservados em `/root/outdeck-release-20261005/reference-v5`.
- Container anterior da API: `pptx-api-before-reference-v5-20261005`.
- O renderer v4 é reutilizado; os novos módulos usam recursos nativos já suportados.
- `build.cjs` cria o workflow a partir do export privado v4. Não divulgar os arquivos de `private/`, pois o workflow contém credenciais da integração.
- `patch-app.cjs` é o registro da alteração inicial já aplicada; não é um script de atualização recorrente.

## Evidência visual

As três pastas em `preview-artifacts/` contêm oito páginas por referência, exportadas pelo renderer real: PDF, PPTX, previews e manifesto. Os exemplos usam as paletas das referências para facilitar a comparação visual; na plataforma a paleta é a definida pelo usuário.

As composições foram verificadas estruturalmente com dez famílias e três paletas: 240 canvases. O roteiro real também foi recomposto nas três famílias, verificando 24 canvases adicionais e os seis títulos da agenda. A inspeção visual cobre as 24 páginas demonstrativas e a geração real pela API, não todas as combinações possíveis de conteúdo e paleta. O frontend foi compilado e servido; a interação em um navegador do usuário não foi inspecionada nesta execução.
