# Validação e ativação do Design Studio

O fluxo novo fica desligado por padrão. A ativação exige a migration aditiva
`003_design_studio.sql`, o binário `design-core`, o build WASM do renderer e
`DESIGN_STUDIO_ENABLED=1` na API. O frontend consulta a flag em `/studio/config`.
O editor anterior e seus documentos permanecem acessíveis. Importar um deck cria
outro documento e preserva elementos incompatíveis com avisos explícitos.

```sh
cargo build --locked --manifest-path design-core/Cargo.toml
cd packages/design-model && npm ci && npm run build
cd ../../api && npm ci --install-links && npm run build
cd ../pptx-studio/apps/web && npm ci
node ../../../engine/build.mjs
# Instale o CLI exatamente na mesma versão do renderer.
cargo install wasm-bindgen-cli --version 0.2.116 --locked
node ../../../design-renderer/build.mjs
npm run build
```

Para desenvolvimento, configure um PostgreSQL isolado e uma conta autenticada
na API, e rode API e Vite. O novo estúdio exige um usuário também em
desenvolvimento: `ALLOW_INSECURE_DEV` não fornece um responsável válido para
os documentos. Abra
`#/design`. A biblioteca cria apresentação, post quadrado, story e A4. Os tamanhos
podem ser alterados nas propriedades; a fonte de verdade usa pixels lógicos.

```sh
# Banco descartável com nome outdeck_design_test_* ou outdeck_reliability_test_*
# Aplique as migrations em ordem, incluindo a criação prévia da role pptx_studio.
cd api
node --test scripts/test-design-documents.cjs
```

Esses testes usam o núcleo nativo real, sem IA. Verificam autorização, concorrência,
recibos idempotentes, atomicidade, cancelamento e histórico. A CI usa um PostgreSQL
de serviço separado. A configuração de produção e seu banco não são utilizados.

O renderer atual combina rasterização vetorial/tipográfica em Rust e composição
WebGPU própria. O modo CPU é identificado na interface quando a GPU não está
disponível. Não há suporte prometido a CMYK, colaboração simultânea ou equivalência
integral ao Illustrator. Conteúdo `legacy` exige revisão, pois armazenamento
conservador não garante representação visual no novo renderer.

Antes de ativar em produção: revisar a pilha dos cinco PRs, criar backup, aplicar
migrations, disponibilizar os binários e assets gerados e executar o smoke com
provider simulado. A criação dos PRs não executa esses passos em produção.
