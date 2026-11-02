# Homologação isolada do documento nativo

`stage.py` cria uma rede, banco, volumes e containers com o label
`outdeck.environment=design-stage`. API e frontend escutam apenas no loopback da
VPS (8096/8097). A produção não é substituída, migrada ou reiniciada.

O pacote `outdeck-api` do CI contém a imagem pronta, manifesto de revisões e
checksum. `outdeck-web` contém o frontend do mesmo run. O build fica no CI para
evitar pressão de memória e disco na VPS. Prepare `source.tar` somente com as
migrations da revisão informada no manifesto e `web.tar` com o conteúdo do
artefato web. Links e caminhos inseguros são recusados.

Copie os artefatos e scripts para `/root/outdeck-design-stage-<12 caracteres da revisão>`
e execute `python3 stage.py <diretório>`. A configuração privada reutiliza a conta
de conversa da API e a credencial Cloudflare específica dos dois nós do OutDeck
no n8n; exporta somente o workflow e a credencial referenciados, removendo os
temporários. Não exporta todas as credenciais e não publica workflows.

O banco e os tokens de serviço são novos. Os arquivos de configuração têm
permissão 0600 e os tokens não aparecem nos relatórios. O diretório privado é
0700. O script compara fingerprints das contas para impedir compartilhamento
acidental de cota. Configure `DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN=1` para aceite
limitado; valores inválidos falham antes de chamar o provedor.

`acceptance.mjs` testa o backend real e o Chrome. O ledger guarda IDs idempotentes
antes das requisições; reexecutar a mesma rodada não repete turnos já concluídos.
Use `DESIGN_ACCEPTANCE_ROUND` para identificar uma rodada nova **somente quando
essa nova despesa estiver autorizada**. O teste faz um turno de geração e um de
conversa; a edição de cantos é determinística. Ele verifica o refinamento real
das oito páginas, o canvas e os arquivos exportados. OAuth é simulado apenas no
navegador automatizado; a API real recebe um token próprio da homologação.

O transporte usa funções nativas no endpoint compatível do Workers AI, conforme
a [documentação Cloudflare](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/)
e as [capacidades do modelo](https://developers.cloudflare.com/workers-ai/models/gpt-oss-120b/).
Texto de conversa não precisa ser JSON. Propostas de ferramentas passam pelos
validadores e pelo Rust antes de serem executadas.

`DESIGN_STUDIO_ACCEPTANCE=1` junto com `DESIGN_AI_CAPTURE_DIR` permite registrar
somente resposta final, propostas de ferramentas e uso, dentro do volume privado
de storage. Tokens e campos de raciocínio privado não são gravados. Esse diagnóstico
é desligado por padrão e não é servido pelas rotas de mídia.

`patch-runtime.py` é uma ferramenta temporária de homologação para três módulos
JavaScript com hashes conhecidos. Ela só aceita containers rotulados, preserva a
API anterior e faz rollback se o novo processo não ficar saudável. Não é um
procedimento de publicação em produção.

`core-wasm-cli.cjs` e `replay-captured.cjs` são auxiliares temporários do aceite:
o primeiro executa o mesmo núcleo Rust compilado fora da VPS; o segundo reaplica
somente operações já capturadas, sem consultar o provedor. O replay exige o
modo de aceite, um documento existente e um ID persistido antes da execução.

Para substituir esses overlays por um build imutável, copie os artefatos API e
web do mesmo CI para `candidates/<12 caracteres da revisão>` dentro do diretório
da homologação. Execute `refresh.py <diretório da homologação> <revisão completa>`.
O script verifica checksum, revisão da imagem e propriedade dos containers,
preserva os anteriores para rollback e usa o mesmo banco e storage isolados.
Nenhuma migration ou chamada de IA é executada; o diagnóstico privado é desligado.

Para parar o ambiente, execute `stage.py <diretório> --stop`. Os volumes ficam
preservados para inspecionar as evidências. Não use prune global de volumes ou
containers para limpar essa VPS compartilhada.
