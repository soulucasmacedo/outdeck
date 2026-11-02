# Banco de ideias e aprovação da direção de arte

Data: 02/11/2026. Primeira entrega vertical do plano de referências. Hospedagem
continua na VPS. O compositor livre com paths/imagens/constraints e a revisão
visual automática do deck são etapas seguintes; esta entrega não declara esses
recursos concluídos.

## O que muda

- Área administrativa **Banco de ideias**, com importação de JSON do Gemini,
  contrato/prompt para download, imagem opcional, busca, rascunho, aprovação e
  arquivamento. Backend exige administrador ou conta de serviço.
- Contrato `outdeck.reference/1` validado antes de qualquer consulta de IA;
  original preservado, versões imutáveis por revisão, deduplicação por hash
  canônico e controle de concorrência. A listagem carrega resumos, não o acervo
  completo. Só referências publicadas entram no contexto do agente.
- Organização textual e visual pela conta separada. Jobs são reservados no
  PostgreSQL antes da chamada; limite diário de tentativas, idempotência e
  resultado desconhecido explícito. Falhas não alteram o original nem trocam
  de conta. Toda saída de IA volta a `needs_review`; o modelo não publica.
- Proposta de criação versionada e ligada a hash/versão do documento. Botões
  de aprovar, revisar e descartar enviam ações estruturadas. Regex reconhece
  respostas naturais exatas; negação e ressalvas pedem revisão. Cliques repetidos
  não duplicam páginas; propostas antigas não sobrescrevem mudanças manuais.
- O plano completo é salvo antes da aprovação. A execução desse plano acontece
  sem outra consulta ao modelo. Interrupções preservam os commits e a retomada
  continua pelas páginas faltantes. Edições pontuais não exigem nova proposta.
- Contexto global inclui objetos/textos das várias páginas. Paleta e tipografia
  sem restrição local têm alcance global por padrão; títulos locais preservam
  o alcance da página. Interface oferece Seleção/Página/Apresentação/Pela conversa.
  Edição global de títulos cobra os alvos restantes antes de alegar conclusão.
- Direções podem escolher seis cores HEX próprias e uma fonte já registrada;
  essas decisões são compiladas em objetos nativos, com metadados por página.
  Esta fase ainda usa os seis tipos de layout existentes; a biblioteca não
  equivale a um novo compositor arbitrário nem a treinamento automático.
- Botões de aprovação ficam fora da rolagem da conversa. No celular, enquanto
  há proposta pendente, o chat ganha espaço e o canvas fica compacto.

## Configuração somente no backend

```dotenv
DESIGN_REFERENCES_ENABLED=1
DESIGN_ART_DIRECTION_APPROVAL=1
WORKERS_AI_VISION_ACCOUNT_ID=<conta-separada>
WORKERS_AI_VISION_API_TOKEN=<token-da-conta-separada>
WORKERS_AI_VISION_MODEL=@cf/meta/llama-3.2-11b-vision-instruct
REFERENCES_AI_ENABLED=0
WORKERS_AI_VISION_LICENSE_ACCEPTED=0
REFERENCES_AI_DAILY_CALL_LIMIT=10
```

O alias local `TOKEN_DOIS_WORKERAI` só é mapeado para o token de visão quando
há um `WORKERS_AI_VISION_ACCOUNT_ID` explícito. Nenhuma credencial é enviada ao
frontend. A configuração rejeita reutilização de conta/token do chat ou da
geração. `.env.local` permanece ignorado no Git; o contexto Docker exclui `.env*`.

Aplique `api/migrations/005_design_references.sql` antes de habilitar a biblioteca.
A migration é aditiva e usa as roles existentes. API anterior continua funcionando
se houver rollback; manter as tabelas novas não exige restaurar todo o banco.

O token fornecido foi verificado como ativo e o schema do modelo foi lido na
conta informada, com HTTP 200. Essas consultas de metadados não executam inferência.
O adaptador usa imagem como `data:` URI em mensagem multimodal, conforme o schema
consultado, evitando o payload antigo de lista de bytes.

`REFERENCES_AI_ENABLED` e o aceite da licença são opt-in; o usuário aceitou a
licença e autorizou duas requisições nesta sessão. A ativação inicial respondeu
403/5016, mas a análise visual subsequente foi aceita. A integração foi verificada
com exatamente duas requisições ao provedor: JSON válido, origem preservada,
27,73 s e 68,44 neurons informados na análise. Não houve terceira requisição.
Não há aceite automático de termos. A biblioteca manual funciona mesmo sem
ativação. O limite é de **tentativas**, não uma
garantia de consumo em neurons; a franquia de 10 mil neurons é compartilhada
pelos modelos da conta. Não há fallback pago implementado.

## Verificação

- Regressões offline: agente, escopo, proposta, aprovação/replay, conflito com
  mudança manual, autenticação e transporte.
- Testes da biblioteca: contrato, hash estável, trechos limitados, credenciais
  separadas, licenciamento não automático, payload multimodal, erros de provedor,
  ausência de retries, ACL administrativa e replay após mudança de versão.
- Integração PostgreSQL em banco `outdeck_*_test_*`: deduplicação, publicação,
  busca, revisão, concorrência, histórico e orçamento persistente.
- Chrome com Rust/WASM reais: proposta sobrevive a recarga; documento permanece
  sem páginas geradas antes de aprovar; aprovação constrói seis páginas sem
  outra chamada; troca de título com card selecionado; dashboard importa/publica
  JSON sem IA; botões de aprovação visíveis no desktop e celular.
- A análise visual real autorizada usou uma imagem sintética do OutDeck, com
  uma requisição de ativação e uma análise. Isso verifica integração/formato;
  não equivale a um benchmark geral de qualidade de direção de arte.

## Operação da VPS

O usuário autorizou descartar o container e os dados do Node Banana. Foram
removidos somente `node-banana-node-banana-1` e `/root/node-banana`, após validar
ID, estado parado, ausência de volumes/uso por outros containers e processos.
Outras imagens/containers permaneceram iguais. Esta etapa liberou cerca de
2,95 GB; incluindo a remoção anterior da imagem, aproximadamente 3,87 GB.
Evolution, bancos, volumes, backups e caches não foram removidos.
