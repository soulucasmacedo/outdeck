# Capacidade da VPS e homologação — 01/11/2026

Node Banana e Evolution API foram parados por solicitação do usuário, e o restart
automático foi desativado. Containers, imagens, fontes e volumes foram preservados.
A configuração anterior está no diretório privado de auditoria da VPS.

O problema principal de disco era repetição de dependências e caches em versões
antigas de deploy: aproximadamente 11,5 GiB em releases da Esteira IPR e 3 GiB
em releases do Mainflow. Limpeza aplicada:

- Cache antigo e reconstruível do builder Docker e pacotes baixados: cerca de
  570 MiB de espaço efetivo recuperado.
- `node_modules` e `.next/cache` em releases antigos, após conferir processos,
  symlinks ativos e mounts: 9.817.460.736 bytes recuperados.
- Mantidas integralmente a versão ativa e duas versões recentes de rollback de
  cada aplicação; fontes, configurações, bancos e backups não foram removidos.
- Journal revisado com retenção de sete dias; não havia arquivos elegíveis.

Antes: 93% de uso e aproximadamente 3,7 GiB disponíveis. Depois da limpeza:
73% e aproximadamente 13,4 GiB. Após instalar os artefatos de homologação:
74% e aproximadamente 12,8 GiB. Mainflow e Pinkyflow continuaram ativos; OutDeck
respondeu saúde `ok` e banco `ok`, sem trocar imagem ou reiniciar a API.

A homologação usa os artefatos aprovados do CI 41371803753, revisão
`29a641f4018cfc002b374bc956b533b8174b5b4f`, e ambiente separado descrito em
`ops/design-studio/README.md`. As duas contas Workers AI têm fingerprints
diferentes. Nenhuma migration foi aplicada no banco de produção.

A primeira rodada real, limitada a uma chamada por conta, revelou um erro de
contrato que os modelos simulados não expunham: respostas de conversa eram
obrigadas a ser JSON e propostas livres não correspondiam ao schema de ferramentas.
Foi preparado um transporte de funções nativas, com testes offline e diagnóstico
privado. O usuário autorizou apenas mais uma chamada por conta após essa correção.
Os resultados reais da rodada seguinte são registrados no relatório de aceite.

Na segunda rodada, a conversa respondeu e a geração retornou uma função nativa
válida com 24 edições para as oito pranchetas. O núcleo recusou o lote inteiro
porque a alteração parcial de texto não repetia `font_id`. A correção faz os
runs parciais herdarem a tipografia existente, mantendo validação e undo. O lote
capturado foi reaplicado pelo executor real, sem nova consulta ao provedor:
versão 8 → 9, 24 operações confirmadas atomicamente.

O Chrome renderizou esse documento com WebGPU. Uma edição determinística pelo
chat levou os cantos do card a 64 px e a versão a 10. PNG foi baixado pela UI;
PDF vetorial, PPTX híbrido e `.outdeck` foram exportados pelo backend real, com
versão e SHA-256 conferidos. Nenhum erro JavaScript foi registrado.

Consumo total autorizado e realizado: duas chamadas de geração e duas de
conversa, somando as duas rodadas. Replay, navegação e exportações consumiram
zero chamadas de modelo. Isso valida o caminho de execução desse briefing,
não a qualidade geral de todas as respostas. A conversa ainda mencionou
colaboração/aprovação inexistentes; os fatos do produto foram adicionados ao
prompt, sem gastar outra chamada para reavaliar a redação.

Outra correção offline evita criar páginas quadradas quando um deck apenas
menciona posts para Instagram no conteúdo. A proporção padrão agora segue o
primeiro tipo de peça solicitado. As regressões de agente/autorização/transporte
passaram em 30 verificações locais com provedores simulados; o núcleo passou
em sete testes de contrato.
