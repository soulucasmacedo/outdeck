# 1. Product Requirements Document (PRD) - MVP
**Produto:** PPTX Studio (Internal Presentation Generation Platform)  
**Versão:** 1.0.0 (MVP)  
**Status:** Aprovado para Engenharia  
**Data:** 2026-08-18  

---

## 1.1. Visão Geral e Problema
Equipes internas despendem horas excessivas na formatação manual, alinhamento visual e estruturação de narrativas em apresentações executivas, comerciais e técnicas. As ferramentas atuais de IA de mercado sofrem com:
1. Falta de consistência com os templates e diretrizes de marca (brand guidelines) da empresa.
2. Inflexibilidade no pós-geração (dificuldade de editar arquivos `.pptx` nativos sem quebrar layouts).
3. Custos recorrentes elevados e risco de vazamento de dados confidenciais em SaaS de terceiros.

O **PPTX Studio** é uma plataforma interna e self-hosted projetada para automatizar a geração de decks de apresentação de alto impacto a partir de briefings, dados brutos ou tópicos simples, gerando arquivos `.pptx` 100% nativos e editáveis, mantendo estrita aderência visual e controle de dados.

---

## 1.2. Personas e Casos de Uso

### Personas Principais
1. **Tech Lead / Engenheiro de Soluções:** Precisa converter atas técnicas, RFCs ou arquiteturas em decks para stakeholders não técnicos rapidamente.
2. **Executivo de Vendas / CS:** Precisa de apresentações comerciais personalizadas por cliente com dados pré-preenchidos e métricas padronizadas.
3. **Product Manager:** Precisa gerar apresentações de roadmap, revisões de sprint e discovery com estruturas pré-definidas.

### Casos de Uso do MVP
- **UC-01 (Geração a partir de Prompt/Briefing):** O usuário informa tema, audiência, quantidade de slides e tom; o sistema gera a estrutura, copy e renderiza o `.pptx`.
- **UC-02 (Geração a partir de Texto/Documento):** O usuário cola um texto longo (ata, relatório) e o n8n sintetiza os tópicos distribuídos em slides.
- **UC-03 (Aplicação de Template/Tema):** O usuário escolhe entre temas corporativos pré-definidos (cores primárias, secundárias, tipografia, backgrounds).
- **UC-04 (Preview e Edição Estrutural):** O usuário visualiza o outline gerado (slide a slide), edita títulos, bullet points e notas antes ou após o processamento.
- **UC-05 (Download Multiformato):** O usuário faz download do `.pptx` editável e de thumbnails/previews dos slides.

---

## 1.3. Escopo: MVP vs. Pós-MVP

| Funcionalidade / Recurso | No Escopo (MVP) | Fora de Escopo (Pós-MVP) |
| :--- | :---: | :---: |
| Autenticação interna por JWT / Credenciais simples | ✅ | SSO SAML / OAuth Google / Azure AD |
| Criação e Gestão de Projetos e Apresentações | ✅ | Colaboração em tempo real (multi-cursor / WebRTC) |
| Input de briefing textual / prompt estruturado | ✅ | Leitura direta de gravações de áudio / vídeo |
| Orquestração de LLM e parsing de slides via n8n | ✅ | Treinamento de modelo proprietário (fine-tuning) |
| Renderização nativa de `.pptx` (layouts, textos, tabelas, formas) | ✅ | Animações e transições complexas customizadas |
| Upload de Assets (Logotipos, Imagens estáticas) | ✅ | Geração de imagens vetoriais via GenAI in-app |
| Acompanhamento do progresso do Job em tempo real (SSE) | ✅ | Histórico com diff visual slide-a-slide tipo Figma |
| Histórico de Revisões e Rollback de especificação | ✅ | Integração direta com Google Slides API |
| Exportação em arquivo `.pptx` e thumbnails de slides | ✅ | Exportação para formato de vídeo narrado (.mp4) |
| Execução em VPS única com Docker Compose | ✅ | Cluster distribuído Kubernetes multirregião |

---

## 1.4. Requisitos Funcionais (RF)

- **RF-01 (Autenticação e Sessão):** O sistema deve autenticar usuários via e-mail e senha com JWT, emitindo access e refresh tokens.
- **RF-02 (Gestão de Projetos):** Usuários podem criar, listar, renomear e arquivar projetos que agrupam apresentações.
- **RF-03 (Configuração de Apresentação):** Criação de apresentação vinculada a projeto com tema corporativo (cores, fontes, proporção 16:9).
- **RF-04 (Disparo de Jobs Assíncronos):** A solicitação de geração de apresentação cria um registro de `job` e despacha para o n8n sem bloquear a requisição HTTP.
- **RF-05 (Acompanhamento em Tempo Real):** O frontend deve consumir Server-Sent Events (SSE) via `GET /api/v1/jobs/:id/events/stream` para atualizar a barra de progresso e etapa atual.
- **RF-06 (Gerenciamento de Slide Specs):** Estrutura de slides representada em JSON estruturado com título, layout (`title`, `content_bullets`, `two_columns`, `stat_highlight`, `table`, `closing`), corpo, notas e metadados.
- **RF-07 (Versionamento e Revisões):** Cada alteração ou nova geração de slides deve gerar uma `revision` snapshot imutável associada à apresentação.
- **RF-08 (Processamento PPTX):** O microserviço `pptx-processor` deve compilar as `slide_specs` e assets em um arquivo `.pptx` binário íntegro e extrair thumbnails de preview.
- **RF-09 (Download Seguro):** Os downloads de `.pptx` e thumbnails devem ser servidos por URLs autenticadas ou com tokens temporários/assinados.
- **RF-10 (Tratamento de Falhas, Resiliência e Cancelamento):** Permitir o cancelamento de jobs em execução e fornecer mensagens de erro legíveis com código de suporte. Caso uma nova geração falhe para uma apresentação que já possuía uma versão estável anterior, a versão anterior deve permanecer disponível para download/visualização (`status = ready`), exibindo alerta contextual de falha da última tentativa.


---

## 1.5. Requisitos Não-Funcionais (RNF)

- **RNF-01 (Performance de Renderização):** A geração do arquivo `.pptx` pelo `pptx-processor` para um deck de até 15 slides deve levar menos de 4 segundos após o recebimento das specs.
- **RNF-02 (Tempo Total de Geração LLM + PPTX):** O pipeline completo (orquestração n8n + LLM + pptx-processor) não deve exceder 45 segundos para 10-15 slides.
- **RNF-03 (Concorrência do MVP):** Suporte a pelo menos 5 gerações simultâneas na VPS (4 vCPUs / 8 GB RAM) sem degradação do serviço de API.
- **RNF-04 (Compatibilidade de Arquivo):** Os arquivos `.pptx` gerados devem abrir perfeitamente sem alertas de integridade no Microsoft PowerPoint (Office 365 / 2019+), Apple Keynote, Google Slides e LibreOffice Impress.
- **RNF-05 (Resiliência e Idempotência):** Jobs com falhas transitórias em chamadas de LLM devem suportar retentativas automáticas configuráveis via n8n sem duplicar registros no banco.
- **RNF-06 (Segurança e Isolamento):** Comunicação entre serviços na VPS deve ocorrer na rede interna do Docker (`studio-net`), expondo publicamente apenas a porta do frontend/proxy reverso (Nginx/Traefik).

---

## 1.6. Métricas de Sucesso do MVP (KPIs)

1. **Job Success Rate (JSR):** $\ge 95\%$ dos jobs finalizados com status `completed` na primeira tentativa ou após retry automático.
2. **Tempo Médio de Geração (End-to-End Latency):** $\le 30$ segundos para apresentações padrão de 10 slides.
3. **Taxa de Integridade PPTX:** $100\%$ dos arquivos gerados abertos sem erros de validação XML de OpenXML/PPTX.
4. **Adoção Interna:** Redução declarada de pelo menos $70\%$ no tempo gasto por membros do time na criação do primeiro rascunho de slides.
