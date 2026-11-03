# Proposta visual antes da aprovação

O usuário pediu uma mudança de rumo: autoria, direção de arte e acabamento
extraordinário são a meta. Recursos de edição e aprovação técnica são parte
da execução, mas não demonstram essa qualidade. A proposta anterior mostrava
um plano textual e só construía as páginas depois da aprovação, deixando a
decisão visual sem uma imagem para comparar com a referência.

As cenas livres agora são renderizadas antes de aparecerem como propostas
aprováveis no chat. Cada página tem uma prévia privada, ampliável e restaurada
após recarregar. A imagem vem do mesmo documento preparado com fontes, fotos,
curvas, máscaras e efeitos que a aprovação executará. O projeto persistido
continua intacto até o usuário aprovar. Revisar ou descartar não aplica a cena.

O renderer limita o lado maior da prévia a 960 px, conserva a proporção,
verifica PNG/dimensões/recibo/SHA-256 e usa o cache autenticado por ator e
documento, com expiração em 24 horas. As prévias não são apresentadas como
exportações da versão atual do projeto. Falta ou falha de uma prévia impede
registrar a cena como proposta aprovável ou como criação resumível automática.
Não há nova inferência para renderizar ou aprovar a composição.

O contexto criativo também prioriza ideia visível, adequação ao assunto,
relações próprias entre imagem/tipo, surpresa com controle e acabamento.
Fragmentos de caixa/seta/lápis só aparecem quando seus exemplos são relevantes
à linguagem selecionada; uma direção fotográfica deixa de recebê-los como
repertório padrão. As perguntas de crítica não geram um placar automático nem
impõem uma grade, quantidade de objetos, técnica ou estética obrigatória.

Verificação: teste com fontes reais, curvas e máscara confirma a prévia antes
da mutação, a privacidade e a aprovação sem novo processamento. Outro teste
valida proporção e interrupção. O navegador verifica ampliação, persistência
após recarga, versão móvel e aprovação do mesmo plano, sem IA externa.
As cenas do teste de interface são fixtures identificadas; não são novas
artes autônomas ou evidência de nível artístico.

Quando a cena tem uma relação visual contraditória, o chat pode conservar
uma prévia como **rascunho em revisão**, com o problema indicado e sem botão
de aprovação. Isso permite discutir a imagem em vez de esconder a tentativa
atrás de um erro textual. O rascunho não vira cena resumível automaticamente;
descartá-lo também não usa inferência nem altera o projeto.

A mudança abre uma revisão visual concreta pelo usuário. **Ainda não há
crítica artística automática da imagem renderizada.** O modelo de geração
atual continua sem comprovar o patamar solicitado. O orçamento de teste
continua consumido nas 16 tentativas registradas; esta revisão não fez
chamadas adicionais nem publicação em produção.
