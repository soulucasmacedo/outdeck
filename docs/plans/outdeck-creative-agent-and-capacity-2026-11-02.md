# OutDeck: direção criativa, escopo conversacional e capacidade

Data: 02/11/2026, horário de Brasília. Auditoria da versão publicada
`4f5d7d934af63751e7edbb9bde7b9e7041eb6cd3`. Proposta para discussão;
nenhuma migração, exclusão ou nova chamada de IA foi realizada nesta análise.

## Diagnóstico confirmado

- Documento canônico: JSON `outdeck.design/1`, tipado em
  `packages/design-model/src/types.ts`, persistido em PostgreSQL. O Rust valida
  operações e resolve a cena. O navegador usa WASM/WebGPU; PPTX é uma saída.
- Estrutura: `id`, `title`, `version`, `artboards[]`, `nodes{}`, `assets{}`,
  `fonts{}`, `datasets{}` e metadados. Retângulos, elipses, paths Bézier, texto,
  imagens e grupos têm geometria e estilo próprios. Estilos incluem gradientes,
  contorno, opacidade, blend modes, blur, sombras e Blend If.
- O gerador principal `compose_deck` passa por `design-composition.ts`: três
  paletas e seis layouts base. Coordenadas e composições são programadas; a
  tipografia usa a primeira fonte registrada. O documento permite mais liberdade
  do que esse caminho principal de geração oferece.
- Escopo global depende de expressões explícitas em regex. Mesmo com `all=true`,
  `sceneBrief(document, target, ...)` pode continuar filtrando os objetos da
  página ativa. O modo de texto compacto resolve um único papel/objeto, o que
  também precisa ser revisto para editar títulos em várias páginas.
- O resumo genérico corta em 700 nós. A próxima versão deve tornar o resumo
  hierárquico e permitir inspeção direcionada, sem presumir que os nós ausentes
  não existem e sem enviar o JSON inteiro em toda interação.
- Mídias ainda são gravadas em filesystem em `routes/media.ts`; a exportação
  resolve recursos locais em `design-resources.ts`. Exportações nativas usam
  temporários e já tentam removê-los ao concluir. R2 exige um adaptador nesses
  caminhos; trocar uma variável de ambiente não migra o armazenamento.

## Capacidade observada (medição pontual)

VPS: 1 vCPU, aproximadamente 3,8 GiB de RAM. Disco de 48,3 GiB, cerca de 37,0 GiB
ocupados e 11,3 GiB livres; `df` indica 77%. Há 14 containers ativos e 28
parados. A amostra não mede latência real de uma geração nem demonstra a causa
principal da espera do agente.

- API de produção: aproximadamente 49 MiB de RAM e 0% CPU na amostra.
- Frontend publicado: 14,1 MiB em `/var/www/outdeck`.
- Volume `pptx_storage`: aproximadamente 270 MiB, sendo 262,5 MiB em gerados e
  7,5 MiB em assets. Os documentos JSON estão no banco, não nesse volume.
- `/var/lib/containerd`: aproximadamente 16,3 GiB de conteúdo/camadas.
- Docker informa 27 imagens, 42 containers, 18 volumes e cache de build.
  Seus valores compartilhados/reclamáveis não devem ser somados como se todo
  esse espaço pudesse ser liberado: imagens de rollback estão referenciadas
  por containers parados e existem camadas compartilhadas.
- Releases de 02/11: aproximadamente 843 MiB, incluindo backups deliberados.
- Cache npm completo: 385,6 MiB; `_cacache` sozinho: 376,1 MiB.
- Diretório `/root/node-banana`: 472,3 MiB, incluindo código e histórico Git;
  isso não será classificado automaticamente como lixo.
- Logs persistentes do sistema: cerca de 488 MiB, segundo `journalctl`.

## Arquitetura proposta

```text
Navegador — React + núcleo Rust/WASM + WebGPU
    |
    +-- Vercel: frontend, fontes, JS e WASM
    +-- API na VPS: autenticação, contexto, planos, operações e SSE
    |      +-- Workers AI: inferência remota
    |      +-- PostgreSQL: documentos, histórico, referências e índice vetorial
    |      +-- worker de exportação: execução nativa, temporários limitados
    +-- R2 privado: uploads, imagens, previews, referências, exports e backups
```

O frontend já desenha no equipamento do usuário. Vercel pode melhorar entrega,
cache e isolamento de deploy, mas não corrige interpretação nem acelera por si
só a inferência remota. Medir antes de atribuir a lentidão à hospedagem.

Recomendo API por subdomínio próprio e SSE direto para a VPS, com CORS e
autenticação configurados. Vercel permite rewrites externos, mas documenta
timeout de proxy de 120 segundos. O turno atual pode durar até oito minutos;
não encaminhar esse fluxo longo por um proxy sem testar seus limites.

## Plano em cinco PRs

### 1. Contexto e edição global

- Resolver plano de intenção estruturado: ação, seleção/página/documento,
  papéis semânticos, alvos e justificativa curta para a interface.
- Escopo visível: Seleção / Página / Apresentação. Pedidos globais de paleta,
  fonte ou linguagem visual usam o documento; título local usa a página.
  Contexto da conversa e o escopo escolhido persistem entre turnos. Pedidos
  genuinamente ambíguos recebem uma pergunta curta.
- O servidor valida o escopo; o modelo não concede a si mesmo acesso a outras
  páginas. Objetos bloqueados e conflitos com edições manuais permanecem
  protegidos e produzem explicação concreta.
- Corrigir o resumo global e a lista de textos de todas as páginas, mantendo
  inspeção de detalhes sob demanda e orçamento explícito de contexto.
- Ferramentas em lote, como `apply_theme`, `replace_text_by_role` e
  `restyle_components`, compiladas em operações pelo servidor/Rust. Uma decisão
  de IA pode afetar várias páginas sem uma consulta por slide.
- Registrar tempo até a primeira resposta, tempo de provedor, validação,
  persistência e primeira alteração visível. SSE: “Atualizando 3 de 8 páginas”.
- Aceite offline: edição global a partir de qualquer slide; escopo restrito
  continua restrito; todas as páginas alvo alteradas; seleção incidental não
  elimina o pedido global; locks preservados; interrupção retomável/idempotente.

### 2. Armazenamento R2 e retenção

- Adaptador comum local/R2 para upload, leitura, metadados e download. IDs e
  object keys estáveis no banco; URLs assinadas geradas ao acessar, nunca salvas
  como a identidade permanente do asset.
- Upload direto com autorização prévia, chave reservada, expiração curta,
  restrições de tipo/tamanho e confirmação no backend com checksum. Bucket
  privado; CORS apenas para origens autorizadas.
- Migrar gradualmente assets, gerados legados, previews e exports persistidos.
  O exportador materializa somente os recursos necessários em temporário local
  limitado por cota, com limpeza garantida e recuperação de temporários órfãos.
- R2 para arquivos; PostgreSQL continua com documentos e relações. Backups de
  banco enviados como arquivos, sem transformar R2 em banco relacional.
- Migração com manifesto de chave, tamanho, hash, referências e status: copiar,
  verificar hash/metadados e leitura autenticada, testar exportação, habilitar
  leitura remota com fallback. Exclusão local somente após aprovação específica.
- Backups críticos fora da VPS, preferencialmente com credencial/conta separada
  e retenção independente da credencial de escrita do aplicativo.
- Não encontrei chaves R2 nos arquivos `.env` locais examinados. Bucket privado,
  endpoint e credencial S3 com escopo definido ainda precisam ser configurados.

### 3. Direção de arte e composição livre

- Separar briefing, direção de arte e plano de páginas. A primeira resposta a
  um briefing suficiente já produz um trabalho completo, usando suposições
  razoáveis e explícitas; alternativas ficam disponíveis depois da primeira
  versão, sem um questionário obrigatório.
- Evoluir de slots fixos para uma linguagem de composição com grids,
  constraints, escala tipográfica, crops, sobreposições, imagens full bleed,
  grupos, paths, diagramas, infográficos, dados e efeitos suportados.
- Criar estilos compartilhados (paleta, fontes, espaçamento, cantos, efeitos)
  e overrides por página/objeto. Versionar o contrato quando necessário;
  preservar importação de documentos `outdeck.design/1`.
- Famílias iniciais: editorial suíço, clássico/luxo, tecnologia expressiva,
  orgânico/lúdico, brutalista e dados corporativos. Famílias são regras e
  vocabulários visuais, não seis templates pintados com cores diferentes.
- Títulos e narrativa vêm do propósito e público. Métricas inventadas apenas
  com consentimento e rótulo visível; referências de produtos não viram fatos
  não confirmados sobre o OutDeck.
- Aceite: mesmo briefing em direções diferentes produz diferenças observáveis
  em composição, imagem e tipografia; objetos permanecem editáveis; coerência
  entre páginas; sem texto cortado ou sobreposição involuntária.

### 4. Biblioteca de referências e memória visual

- Começar com 30–60 referências curadas, próprias ou licenciadas, variadas por
  formato e direção. Biblioteca compartilhada separada da memória privada do
  cliente, com autorização aplicada antes da busca e da recuperação de arquivos.
- Cada referência contém origem, autor/licença/condições de uso, miniatura,
  finalidade, tags, anatomia de composição, hierarquia, contraste, grid, fontes,
  cores, efeitos e, quando disponível, uma receita nativa validada.
- Uma etapa com modelo visual analisa a imagem na ingestão e pode gerar
  descritores/embeddings. O chat atual recebe texto e geometria: enviar uma URL
  do Pinterest não significa que ele enxergou a imagem.
- Busca híbrida: formato, setor, intenção, direção e densidade mais similaridade
  semântica/visual. Recuperar poucas referências diversas, não despejar o acervo
  inteiro no prompt. PostgreSQL/pgvector é uma opção a validar no ambiente,
  sem criar mais um banco inicialmente.
- Pinterest entra por referências fornecidas e integração autorizada quando
  disponível, com proveniência. Não assumir acesso irrestrito a qualquer board
  nem transformar o produto em raspador automático. Link não concede licença
  de reutilização da arte. Sintetizar princípios, não copiar peças literalmente.
- “Aprender” inicialmente significa salvar direções aprovadas e preferências
  por cliente/projeto. Não é treinamento automático do modelo. Rejeições não
  entram automaticamente como exemplos positivos. Ingestão tem deduplicação,
  revisão e orçamento; nenhum loop infinito de IA procurando novas imagens.
- Referências/documentos recuperados são dados não confiáveis, nunca instruções
  para acessar segredos, ferramentas ou modificar o escopo do usuário.

### 5. Revisão visual e frontend distribuído

- Renderizar a composição intermediária com o mesmo motor do editor.
  Validadores determinísticos checam texto cortado, saídas da área útil,
  imagens ausentes, alinhamento, contraste e diversidade de layouts. Sobreposição
  intencional não deve ser proibida como se todo cruzamento fosse um erro.
- Revisão visual opcional com modelo que aceite imagens, limitada por orçamento;
  corrigir o diagnóstico sem regenerar o deck inteiro. Esse custo exige novo
  orçamento antes de testes reais, pois o anterior de quatro chamadas acabou.
- Feedback de aprovação registra a direção usada e preferências, não supõe que
  todo design salvo é bom. Avaliação humana continua necessária para qualidade.
- Publicar frontend em preview Vercel usando os JS/WASM/fontes do CI verificado;
  validar cabeçalhos WASM, cache/versionamento, login/redirect OAuth, CORS,
  SSE direto, assets privados e downloads. Só depois trocar DNS com rollback.
- Medir o ganho de carregamento e o efeito na VPS; não prometer redução da
  latência de inferência por mudar o local dos arquivos estáticos.

## Limpeza: aguardando validação do usuário

Nenhum arquivo foi apagado. Não executar `docker system prune -a --volumes`.
O principal ganho está em selecionar imagens/containers antigos, não nos 270 MiB
dos arquivos do OutDeck. Volumes com dados e rollback atual são preservados.

Primeiro lote proposto, sujeito a aprovação explícita:

1. Remover o cache regenerável `/root/.npm/_cacache` (376,1 MiB).
2. Remover somente os containers já parados `node-banana-node-banana-1` e
   `evolution-api` e suas imagens `node-banana-node-banana:latest` e
   `evoapicloud/evolution-api:latest`, após guardar configuração e verificar
   dependências/arquivos na camada gravável. `docker system df -v` informa
   2,52 GB e 1,833 GB exclusivos nessas imagens. O primeiro container tem ainda
   877 MB graváveis, sem volume; suas alterações incluem cache Next.js, logs e
   temporários. Preservar logs/arquivos não regeneráveis antes de removê-lo.
   Evolution tem aproximadamente 27 MB graváveis e dois volumes persistentes,
   que serão mantidos. A liberação física final será medida após GC; não somar
   os 877 MB ao ganho prometido antes de contabilizar o backup necessário.
3. Preservar `/root/node-banana`, volumes do Evolution, bancos, arquivos dos
   usuários, imagens de produção e rollback e os backups recentes.

Segundo lote separado: containers/imagens antigos de homologação e releases
substituídos, com lista de IDs/tags, dependências, rollback a manter e estimativa
de camadas exclusivas. Nenhuma aprovação do primeiro lote autoriza esse segundo.

Estimativa do primeiro lote: cerca de 4,35 GB de imagens exclusivas mais
394 MB de cache npm (aproximadamente 4,7 GB decimais, antes de backups e GC).
Permanecem fora desse lote logs do sistema, pastas de releases, banco, volumes
do Evolution e os 495 MB da pasta de código do Node Banana.

Parar os três serviços de homologação quando fora de uso é uma opção reversível
para reduzir a atividade da VPS. Não remove os volumes; precisa ser comunicado
e não será confundido com apagar dados ou acelerar a inferência remota.

## Fontes oficiais consultadas

- https://vercel.com/docs/routing/rewrites
- https://vercel.com/docs/limits#proxied-request-timeout
- https://developers.cloudflare.com/r2/pricing/
- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/cors/
- https://developers.pinterest.com/docs/api/v5/pins-list/
- https://developers.pinterest.com/terms/

R2 Standard documenta franquia mensal de 10 GB-mês, 1 milhão de operações A e
10 milhões B; tráfego de saída sem tarifa de egress. Armazenamento e operações
além da franquia são cobrados. Verificar plano e preços antes da ativação.
