# Validação do Reference Studio v4 — 04/10/2026

## Implantação

- Workflow: `outdeckrefv4a1004`, 34 nodes, webhook `pptx-generate-reference-v4`.
- Renderer separado: `outdeck-processor-reference-v4`.
- Comparação dos nodes, connections e settings do workflow editorial anterior: **sem alterações**.
- Na primeira implantação isolada, a API principal mantinha o webhook anterior. Após a conexão autorizada com a dashboard, usa `N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4`.
- Renderer anterior continua com `pptx-processor:artdirection-v3-20261004`.

## Verificações

| Verificação | Resultado |
| --- | --- |
| 56 canvases, oito por família | Limites, títulos completos, contraste e ausência de sobreposição entre caixas de texto passaram |
| JSON interrompido, fragmentos de código e copy superficial | Rejeitados antes da composição |
| Foto selecionada sem importação | Rejeitada antes da renderização |
| PDF ausente ou prévias incompletas | Rejeitados antes do status COMPLETED |
| Manrope e Montserrat | Pesos estáticos Regular e Bold confirmados por fontconfig |
| Gerações completas de oito slides | Três concluídas: `6dd5402a-65dd-495a-8a5b-343e9cdd125f`, `8e4956cb-f5e5-4ae6-b2f3-2be3e9764e2e`, `083cf6bf-ddb8-415f-949e-1aa09fbf1aa7` |
| Recuperação da copy | A revisão condicional foi acionada nas três gerações e produziu respostas aceitas pelo contrato |
| Galeria final de sete estilos | 21 páginas; PPTX íntegro, PDF e 21 prévias; sem warnings do renderer |
| Inspeção visual | Fotos sem deformação, cena de consulta preservada, texto legível, cantos/sombras/grades e paletas conferidos |

A última geração completa precede os últimos ajustes de acentos visuais e títulos de seção. Esses ajustes foram verificados nos testes locais e na galeria final renderizada, sem novas chamadas ao modelo. As galerias intermediárias sem registro na dashboard foram removidas da VPS.

## Limites observados

A validação estrutural não prova a veracidade da copy. A revisão visual mostrou que o modelo acrescentou relações clínicas não presentes no briefing, apesar das instruções de fonte. Os textos sobre blefaroplastia são **rascunhos de teste**, sem aprovação para publicação médica. A revisão editorial/profissional continua necessária antes da produção.

As sete famílias adaptam hierarquia, tipografia, cores, grades e tratamento fotográfico das referências. Não são reproduções pixel a pixel. A galeria usa o mesmo conteúdo para comparar famílias; ela não deve ser usada como apresentação final de um cliente.

O PPTX mantém textos, formas e fotos editáveis. As fontes precisam estar instaladas no computador que abrirá o arquivo; não há incorporação das fontes no PPTX. O PDF preserva a aparência renderizada.

Consulte `README.md` para escolher uma família na plataforma e localizar os backups da implantação.

## Recuperação da geração da plataforma

A execução `11596` concluiu a geração `5c2d1f8c-21f1-4b04-aaea-befd5a051d32`, com o briefing de automação de marketing do usuário e família `power_lime`. A primeira resposta foi reprovada nos índices JSON `[1,3,4,6]`; a revisão direcionada corrigiu esses quatro slides, preservando os demais. O deck completo passou pelos guards de copy, canvas, assets e exportação. O callback PostgreSQL da API recebeu correção explícita de tipo; todos os callbacks seguintes terminaram sem erro.

Foram gerados PDF, PPTX e oito prévias. Os dez downloads pela API pública autenticada passaram em tamanho e assinatura de arquivo; o banco e a API confirmam a apresentação `ready` e a revisão atual correta. Duas prévias foram inspecionadas visualmente para conferir caixas e quebras de texto. Essa conferência não equivale a aprovação editorial de toda a copy ou de todas as fotografias. A revisão humana permanece necessária.

Os 56 canvases locais e os guards existentes passaram novamente após a alteração. A verificação específica da revisão confirmou contagens reais, preservação dos slides aprovados e rejeição de índices ausentes, duplicados ou não solicitados. Os diagnósticos são recalculados a partir da resposta original, independentemente da mensagem de erro formatada pelo n8n.
