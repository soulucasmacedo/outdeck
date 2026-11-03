# Processamento de imagens do OutDeck

Recorte real em CPU com BiRefNet General Lite. O serviço aceita bytes de
imagens autorizadas pela API; não busca URLs nem recebe caminhos de arquivos.
O original é mantido e o resultado é um PNG com alfa, proveniência, medidas
do primeiro plano e avisos sobre pouca separação de sujeito/fundo.

O modelo tem 224 MB e SHA-256 fixo em `models.json`. O runtime não baixa
modelos automaticamente. Há uma inferência por vez, até 12 MB/20 MP por
imagem e refinamento limitado de borda. Não há chamada a serviço de IA pago.

## Desenvolvimento local

```powershell
python -m venv tmp/design-image-runtime
tmp/design-image-runtime/Scripts/python -m pip install -r ops/design-images/requirements.txt
node ops/design-images/download-model.cjs tmp/design-image-models
$env:DESIGN_IMAGE_PYTHON = (Resolve-Path tmp/design-image-runtime/Scripts/python.exe).Path
$env:DESIGN_IMAGE_MODEL_ROOT = (Resolve-Path tmp/design-image-models).Path
```

Execute a API com essas variáveis. A alternativa persistente carrega o modelo
uma vez:

```powershell
tmp/design-image-runtime/Scripts/python ops/design-images/worker.py --serve --port 8091
```

Nesse caso configure `DESIGN_IMAGE_WORKER_URL=http://127.0.0.1:8091` na API.
`DESIGN_IMAGE_WORKER_TOKEN`, quando definido, deve ser igual nos dois
processos. `DESIGN_IMAGE_THREADS` limita as threads CPU (padrão 2).

## Contêiner

```sh
docker build -f ops/design-images/Dockerfile -t outdeck-images:local .
```

O worker deve compartilhar a rede interna da API, sem publicar a porta 8091
no host. Configure a API com `DESIGN_IMAGE_WORKER_URL=http://NOME_INTERNO:8091`
e o mesmo token. O contêiner pode usar filesystem read-only e `/tmp` em tmpfs.
Dimensione memória/CPU do serviço separadamente da aplicação. A configuração
é necessária para habilitar recortes; sem ela a ferramenta falha preservando
a foto original. Nenhuma alteração em produção é feita por estes arquivos.

## Verificação

```powershell
tmp/design-image-runtime/Scripts/python -m unittest discover -s ops/design-images -p test_worker.py
```

Esses testes usam logits sintéticos para os contratos e o processamento do
alfa; não avaliam qualidade do modelo. O smoke real usa uma foto autorizada,
o modelo verificado e o mesmo cliente da API. Inspecione o resultado sobre
fundos claro e escuro, principalmente cabelo, tecido e oclusões. O recorte
não reconstrói áreas escondidas e não substitui uma boa escolha de fotografia.

O ensaio completo de recorte, máscaras, curvas e exportação está documentado em
[`docs/changes/15-image-compositing-production.md`](../../docs/changes/15-image-compositing-production.md).
