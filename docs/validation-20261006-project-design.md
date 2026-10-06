# Validação e publicação da direção visual por projeto

Data: 6 de outubro de 2026. Repositório privado: `soulucasmacedo/outdeck`.

## Escopo publicado

- Tipografia contextual: o agente escolhe duas ou três famílias do catálogo instalado, com funções de display, título e corpo. Escolhas incompatíveis passam por um resolvedor com justificativa registrada.
- Cores do briefing com prioridade: fundo, leitura, destaque principal e apoio. Relação entre as cores, contraste e quantidade de painéis preenchidos orientam a composição; grupos de cartões recebem tratamento consistente.
- Combinação opcional de referências compatíveis: a família principal permanece na capa, no fechamento e na maioria dos slides. Um complemento justificado pode ocupar até 30% dos módulos internos.
- Ajuste de texto com larguras extraídas dos TTFs instalados. Fontes sem peso 700 não recebem negrito sintético. Legendas de fotos em modo `contain` acompanham o tamanho efetivamente ocupado pela imagem.
- Dashboard com prévia que explica a prioridade das cores e acompanha a mesma política do renderizador.

O catálogo contém Anton, Barlow Condensed, DM Serif Display, Poppins, Montserrat e Manrope, com dez arquivos TTF verificados por hash e suas licenças. A identidade tipográfica e a paleta são globais ao projeto, inclusive nos módulos complementares.

## Evidências antes da publicação

| Verificação | Resultado |
| --- | --- |
| Matriz de composição | 240 decks, 1.920 slides, 15.918 elementos de texto; nenhuma falha |
| Composição com complemento | 60 decks da matriz |
| Famílias e paletas | Dez famílias, seis paletas, quatro variantes de conteúdo/tipografia |
| Renderização com o processor candidato | Cinco decks completos: 40 páginas, PDF, PPTX e miniaturas |
| Revisão visual | Todas as 40 páginas finais inspecionadas individualmente |
| Conteúdo PDF | 468 parágrafos do PPTX encontrados nas páginas correspondentes do PDF |
| Fontes PDF | Todas as fontes encontradas incorporadas como subconjuntos com mapa Unicode |
| PPTX | Oito slides por deck, texto nativo editável, integridade ZIP e hashes dos arquivos conferidos |
| Dashboard | 87 verificações em sete cenários, sem erros JavaScript de página |

Os cenários da dashboard cobrem adaptação da paleta, desktop, celular, largura de 320 px, geração existente, nova versão de material antigo e recuperação de limite do provedor. Esse teste usa respostas controladas da API; o teste real de geração em produção é registrado separadamente abaixo.

As provas visuais incluem uma combinação serifada em marsala, uma combinação condensada em fundo escuro, uma combinação sem serifa em azul, uma identidade expressiva em neon e cartões arredondados em marsala. As fotos dessas provas são exemplos conhecidos do Pexels; a pertinência semântica da busca real deve ser avaliada na apresentação de produção.

### Problemas encontrados e corrigidos

1. A legenda de uma imagem contida podia ocupar uma faixa fora da foto. Sua posição agora deriva da proporção original e da área efetivamente renderizada.
2. A troca de fonte podia introduzir quebras automáticas diferentes das previstas. O ajuste agora mede os avanços reais dos glifos dos TTFs instalados, com margem conservadora.
3. Anton e DM Serif Display podiam receber negrito sintético. A escolha agora respeita os pesos disponíveis no catálogo.
4. Um limite de área aplicado cartão a cartão deixava etapas iguais com preenchimentos inconsistentes. O cálculo agora trata os grupos repetidos em conjunto.
5. Algumas composições com dois cartões privilegiavam a cor de apoio. A ordem dos painéis foi ajustada para dar presença ao destaque principal.
6. A busca real do Pexels retornou descrições em português para consultas em inglês. Um vocabulário bilíngue de assuntos passou a ligar os termos visuais; a seleção continua exigindo pertinência e origem na busca do próprio slide.
7. Uma legenda horizontal imprimia `purpose`, metadado interno. Ela agora usa `image_caption` ou a indicação pública “Imagem ilustrativa.”.
8. A copy inventou um e-mail de exemplo no fechamento. A validação agora exige que e-mails sejam fornecidos literalmente no briefing, rejeita placeholders e encaminha os slides afetados para a revisão existente. Contatos legítimos fornecidos continuam aceitos.
9. Garantias de resultado em benefícios de piloto recebem orientação explícita e uma verificação conservadora de expressões como “garantindo coerência”. Essa verificação não substitui revisão factual completa.

As regressões adicionais cobrem legenda horizontal vazia, ausência de metadados internos, e-mail inventado, e-mail legítimo, garantia de piloto e revisão direcionada. A revisão usa a resposta aprovada do provedor e mantém a direção visual e os slides já aprovados.

## Publicação na VPS

- Frontend publicado: `index-DYr5zyVu.js`, em `https://outdeck.figueira.cloud`.
- Processor publicado: imagem `outdeck-processor:project-design-20261006`, no container canônico `outdeck-processor-reference-v4`.
- Workflow: `outdeckrefv5a1005`, 45 nós, webhook `pptx-generate-reference-v5`.
- Nove corpos de Code nodes foram substituídos: seis de direção/composição e três da validação/revisão de copy. Os 36 nós restantes, conexões, credenciais, callbacks, modelo e lógica de recuperação do Workers AI foram preservados.
- O export imediatamente anterior à publicação foi comparado à versão revisada. O export publicado teve nós e conexões conferidos e sua versão ativa confirmada.
- A API e o banco não sofreram migração neste release. A API mantém sua imagem anterior.
- Backup operacional privado: `/root/outdeck-release-20261006/project-design`, com frontend anterior, exports antes/depois e configuração do processor. O container anterior ficou parado, sem reinício automático, para retorno.
- O container candidato e os diretórios isolados de prova foram removidos após baixar as evidências, liberando 68.874.349 bytes nesses diretórios. Os arquivos reais da apresentação de teste e os backups foram mantidos.

## Teste real após a publicação

Apresentação criada pela API: **Linha Clara: estratégia e criação**, oito slides, briefing editorial sobre uma proposta de campanha para uma marca de produtos artesanais.

- Apresentação: `42c5e91e-7168-4e45-b283-a4e4a54022e3`.
- Primeira geração: `f7f32a44-0820-426e-8eb7-050c67c65dc8`, concluída. Encontrou a incompatibilidade de idioma na pertinência das fotos; ela foi corrigida.
- Segundo reteste: `598f6eee-6459-4d93-aeb9-758121bffa01`, concluído, com três fotos selecionadas pelo fluxo real. Encontrou as legendas internas e o contato de exemplo; eles foram corrigidos.
- Paleta enviada: fundo `F4EDE2`, leitura `382824`, principal `7A3444`, apoio `A96D58`.
- As duas primeiras versões tiveram os dez arquivos baixados pela API autenticada e conferidos por SHA-256. Todas as suas 16 páginas foram revisadas visualmente. Seus 119 e 107 parágrafos nativos do PPTX foram encontrados nas páginas correspondentes do PDF.
- A primeira versão confirmou a textura Cloudinary em modo repetição, com bloco de 0,65 polegada e opacidade de 0,09. A segunda adotou a referência `brand_mono`, com fundo limpo, sem exigir textura em toda composição.
- O segundo reteste escolheu DM Serif Display, Poppins e Manrope, sem fallback tipográfico; a composição usou DM Serif Display e Manrope nos slots necessários. Preservou os quatro valores da paleta, com estratégia `balanced`.
- Reteste final: `b8dfd09e-894f-4b5d-bd64-558ee11dffc6`, concluído em 100%. Execução n8n `11620`, status `success`, de 15:14:03 a 15:16:17 UTC, encerrada em `Status - COMPLETED`.
- A versão final combinou `resume_olive` com um módulo `campaign_cream`. O resolvedor ajustou a fonte display solicitada para Barlow Condensed, mantendo Poppins e Manrope, porque a geometria principal exige títulos condensados. A substituição está registrada na auditoria.
- Os dez arquivos finais foram baixados pela API e tiveram seus hashes conferidos. As oito páginas foram inspecionadas individualmente: sem corte de texto, sobreposição ou deformação de imagens observados. Os 104 parágrafos nativos foram encontrados no PDF, com as fontes incorporadas.
- O reteste final contém três fotos, sem e-mail inventado, placeholder de contato ou legenda interna. A revisão direcionada corrigiu somente a capa e manteve a direção visual. As respostas de copy e revisão do Workers AI retornaram HTTP 200.
- Somando provas controladas e três versões reais, foram inspecionadas 64 páginas e conferidos 798 parágrafos entre PPTX e PDF. As versões iniciais preservam os defeitos encontrados como evidência; a versão mais recente contém as correções.

[Abrir a apresentação de validação na dashboard](https://outdeck.figueira.cloud/#/presentations/42c5e91e-7168-4e45-b283-a4e4a54022e3).

## Limites práticos

- O catálogo de fontes é curado e instalado, não uma busca livre em todo o Google Fonts. Acrescentar famílias exige incluir arquivos, licenças, metadados e métricas no processor.
- As fontes ficam incorporadas no PDF. O PPTX referencia as famílias; a edição em outro computador exige essas fontes instaladas para preservar a aparência.
- Texto longo pode levar a um módulo maior e mais simples para manter legibilidade e conteúdo completo. A decisão aparece na auditoria da composição.
- O teste da matriz cobre os cenários descritos; não garante ausência de falhas em todo briefing possível. Disponibilidade e cota do provedor de IA continuam sendo dependências externas.
- Misturas seguem compatibilidade editorial e permanecem opcionais. Um pedido de complemento incompatível mantém a família principal e registra o motivo.
- Os controles de copy verificam estrutura e erros conhecidos; não são uma prova completa de factualidade ou qualidade editorial. Formulações persuasivas e escolhas de fotos continuam precisando da revisão humana prevista no briefing.

## Organização no GitHub

PRs abertas antes da implementação:

- [PR 1 — tipografia por projeto](https://github.com/soulucasmacedo/outdeck/pull/1).
- [PR 2 — hierarquia adaptável de cores](https://github.com/soulucasmacedo/outdeck/pull/2).
- [PR 3 — combinação coerente de referências](https://github.com/soulucasmacedo/outdeck/pull/3).

A pilha de PRs permite revisar as mudanças separadamente. A validação deste relatório corresponde à pilha completa no ramo `feat/coherent-style-mixing`. Os commits `4189431` e `06a3cdc` registram métricas reais e seleção bilíngue de fotos; o refinamento de copy, o relatório e os scripts finais seguem no mesmo ramo. Exports privados, credenciais, imagens e arquivos gerados são excluídos do Git.
