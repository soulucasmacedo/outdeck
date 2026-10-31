# OutDeck Engine: contrato WASM ↔ TypeScript

Motor de canvas do estúdio. Rust compilado para `wasm32-unknown-unknown`, **sem crates externas** (só `std`/`core`/`alloc`) e sem wasm-bindgen: a fronteira é `extern "C"` + memória linear. O navegador entra apenas com APIs nativas (WebGL2, `createImageBitmap`, eventos).

## Layout do repositório

```
engine/
  CONTRACT.md            este arquivo
  Cargo.toml             crate `outdeck-engine`, cdylib, sem [dependencies]
  src/                   lib.rs, json.rs, font.rs, raster.rs, text.rs, geom.rs, scene.rs, viewport.rs, draw.rs
  web/engine.ts          shim TS (WebGL2 + carregamento do wasm), sem dependências
  web/demo.html          página de demonstração standalone
  build.mjs              cargo build --release --target wasm32-unknown-unknown e cópia para
                         pptx-studio/apps/web/public/engine/outdeck_engine.wasm
```

## Unidades

- Documento em **EMU** (914400 por polegada, 12700 por pt). Slide 16:9 = 12192000 × 6858000 EMU.
- O motor mantém uma câmera em "mundo" (EMU). Tela em pixels CSS × `dpr`.
- Slides dispostos em uma linha horizontal no mundo, com espaçamento de 10% da largura do slide, na ordem recebida.

## Cena (JSON enviado por `scene_load`)

```json
{
  "slide_w": 12192000, "slide_h": 6858000,
  "slides": [{
    "id": "s1", "background": "F5EFE6",
    "elements": [
      { "id": "e1", "kind": "rect|round_rect|ellipse|line|cut_rect|text|image|placeholder",
        "x": 0, "y": 0, "w": 0, "h": 0, "rotation": 0, "opacity": 1, "z": 0,
        "fill": "C49A78", "fill_alpha": 1, "stroke": "000000", "stroke_width": 0, "corner_radius": 0.15,

        "text": "Linha 1\nLinha 2", "font_id": 4, "size_pt": 18, "color": "382824",
        "align": "left|center|right|justify", "valign": "top|middle|bottom",
        "line_height": 1.15, "margin": 0,

        "texture_id": 3, "fit": "cover|contain",
        "label": "Gráfico" }
    ]
  }]
}
```

- `fill`/`stroke` ausentes = sem preenchimento/contorno. Cores sem `#`.
- `z` define a ordem dentro do slide (estável para empates). `rotation` em graus, em torno do centro.
- `text`: quebra automática pela largura `w - 2*margin`; `\n` força nova linha. Sem negrito/itálico sintéticos: o peso vem do `font_id`.
- `image`: `texture_id` registrado pelo TS via `image_set`. `corner_radius` 0..0.25 da menor dimensão.
- `placeholder`: caixa com borda tracejada e `label` centralizado (usado para chart, d3_visual, three_scene enquanto não há render nativo).

## Fontes (ids fixos)

| id | arquivo | | id | arquivo |
|---|---|---|---|---|
| 0 | Anton-Regular.ttf | | 5 | Manrope-Bold.ttf |
| 1 | BarlowCondensed-Regular.ttf | | 6 | Montserrat-Regular.ttf |
| 2 | BarlowCondensed-Bold.ttf | | 7 | Montserrat-Bold.ttf |
| 3 | DMSerifDisplay-Regular.ttf | | 8 | Poppins-Regular.ttf |
| 4 | Manrope-Regular.ttf | | 9 | Poppins-Bold.ttf |

Arquivos servidos em `/fonts/<arquivo>` pelo app web. O parser precisa de: `head`, `maxp`, `hhea`, `hmtx`, `cmap` (formatos 4 e 12), `loca`, `glyf` **incluindo glifos compostos** (os acentos do português costumam ser compostos), `kern` formato 0 quando existir e pares de kerning do `GPOS` (lookup tipo 2, formatos 1 e 2) quando existir. Métricas de linha: `hhea` ascender/descender/lineGap.

## Exports (`extern "C"`)

Memória e entrada:

| função | descrição |
|---|---|
| `alloc(len: u32) -> *mut u8`, `dealloc(ptr, len)` | buffers para o TS escrever bytes |
| `font_load(id: u32, ptr, len) -> i32` | 0 = ok, <0 = erro de parse |
| `scene_load(ptr, len) -> i32` | JSON UTF-8 acima; 0 = ok, <0 = erro (posição em `last_error_ptr/len`) |
| `last_error_ptr() -> *const u8`, `last_error_len() -> u32` | mensagem do último erro |
| `image_set(texture_id: u32, width: u32, height: u32)` | informa dimensões naturais da imagem (para `cover`/`contain`) |

Câmera:

| função | descrição |
|---|---|
| `viewport_set(w_css: f32, h_css: f32, dpr: f32)` | |
| `camera_pan(dx_css: f32, dy_css: f32)` | |
| `camera_zoom(factor: f32, cx_css: f32, cy_css: f32)` | zoom ancorado no ponto; limites 0.02–64× do "fit" |
| `camera_fit_all()`, `camera_focus_slide(index: u32)` | |
| `camera_get(out_ptr: *mut f32)` | escreve `[x, y, scale]` |

Interação:

| função | descrição |
|---|---|
| `hit_test(x_css, y_css) -> i64` | `(slide << 32) | element` do elemento mais acima no ponto (respeita rotação); `-1` se nada; elemento `0xFFFFFFFF` = fundo do slide |
| `selection_set(slide: i32, element: i32)` | `-1` limpa; o motor desenha contorno e 8 alças |
| `handle_hit(x_css, y_css) -> i32` | 0..7 (NW, N, NE, E, SE, S, SW, W) da seleção atual, `-1` se nenhuma |
| `screen_to_world(x_css, y_css, out_ptr: *mut f64)` | escreve `[x_emu, y_emu]` no mundo |
| `slide_origin(slide: u32, out_ptr: *mut f64)` | origem do slide no mundo (EMU) |
| `element_set_frame(slide, element, x, y, w, h: f64)` | pré-visualização local durante arrasto (EMU relativos ao slide) |

Desenho:

| função | descrição |
|---|---|
| `frame() -> u32` | monta a lista de desenho para a câmera atual; retorna nº de lotes |
| `vertices_ptr() -> *const f32`, `vertices_len() -> u32` | vértices intercalados `[x, y, u, v, r, g, b, a]`, `x/y` em pixels de dispositivo, cor pré-multiplicada |
| `batches_ptr() -> *const u32`, `batches_len() -> u32` | trios `[textura, primeiro_vértice, quantidade]`; textura `0` = cor sólida, `1` = atlas de glifos (canal alfa), `>= 2` = `texture_id` de imagem + 2 |
| `atlas_ptr() -> *const u8`, `atlas_width() -> u32`, `atlas_height() -> u32`, `atlas_dirty() -> u32` | atlas R8 de glifos; `atlas_dirty` zera ao ser lido |

Texto (para o editor e, depois, para o composer no servidor):

| função | descrição |
|---|---|
| `text_measure(font_id, size_pt: f32, max_width_emu: f64, ptr, len, out_ptr: *mut f64) -> u32` | quebra o texto UTF-8; retorna nº de linhas e escreve `[largura_max_emu, altura_total_emu]` |

## Regras de render

- Antialias em formas (cobertura analítica nas bordas ou 1 px de rampa) e em glifos (rasterizador de cobertura por scanline com acumulação de área).
- Glifos rasterizados no tamanho em pixels de dispositivo arredondado para 0,5 px; cache no atlas; atlas cresce até 4096² e, cheio, é limpo e refeito.
- Culling de slides e elementos fora da tela; abaixo de ~24 px de altura de slide, texto vira barras cinza (nível de detalhe).
- Fundo do mundo `#2b201f`; slides com sombra suave.
- `opacity` multiplica a cor; `fill_alpha` idem.

## Shim TS (`engine/web/engine.ts`)

```ts
export class OutdeckEngine {
  static create(canvas: HTMLCanvasElement, wasmUrl: string, fontBaseUrl: string): Promise<OutdeckEngine>;
  setScene(scene: EngineScene): void;          // lança Error com a mensagem do motor
  setImage(textureId: number, source: ImageBitmap): void;
  resize(): void;                              // lê clientWidth/Height e devicePixelRatio
  render(): void;                              // agenda um frame (requestAnimationFrame, coalescido)
  pan(dx: number, dy: number): void; zoom(factor: number, cx: number, cy: number): void;
  fitAll(): void; focusSlide(index: number): void;
  hitTest(x: number, y: number): { slide: number; element: number } | null;
  handleHit(x: number, y: number): number;
  select(slide: number, element: number): void; clearSelection(): void;
  screenToWorld(x: number, y: number): [number, number];
  slideOrigin(slide: number): [number, number];
  previewFrame(slide: number, element: number, x: number, y: number, w: number, h: number): void;
  measureText(fontId: number, sizePt: number, maxWidthEmu: number, text: string): { lines: number; width: number; height: number };
  destroy(): void;
}
```

O shim registra os gestos de câmera (roda = zoom ancorado no cursor, arrastar com botão do meio ou espaço+arrastar = pan, pinça em trackpad via `ctrlKey` na roda). Seleção e arrasto de elementos ficam com o app, que usa `hitTest`/`handleHit`/`previewFrame` e emite comandos.

## Desvios e esclarecimentos (implementação v1)

Desvio:

- **Limite inferior de zoom**: `0.02×` do fit de um slide, ou o fit de todos os slides se este for menor (senão decks com mais de ~45 slides não caberiam em "ver tudo"). O limite superior segue `64×` do fit de um slide.

Esclarecimentos (pontos que o contrato não fixava):

- `stroke_width` e `margin` em EMU. `line` sem `stroke_width` usa 1 pt; cor = `stroke`, senão `fill`, senão preto.
- `corner_radius` (fração da menor dimensão) vale também para `cut_rect` (tamanho do corte, canto superior direito); padrão 0.15 em `round_rect`/`cut_rect`, 0 em `image`. Imagens arredondadas são recortadas de verdade (não aproximadas).
- Padrões: `opacity` 1, `fill_alpha` 1, `font_id` 4, `size_pt` 18 (14 no `placeholder`), `color` preto, `align` left, `valign` top, `line_height` 1 (multiplicador de ascender−descender+lineGap do `hhea`, com meia-entrelinha acima e abaixo), `fit` cover, `background` branco. `null` equivale a ausente.
- Códigos de erro: `scene_load` −1 = JSON inválido (mensagem com a posição em bytes), −2 = cena inválida (mensagem com o caminho, ex. `slides[0].elements[3].fill`). `font_load` −1 = id fora de 0..31, −2 truncada, −3 não-TrueType (CFF/TTC), −4 tabela ausente, −5 tabela inválida. Em erro, a cena/fonte anterior é mantida.
- Fonte ausente cai para a fonte 4 e depois para qualquer fonte carregada.
- `camera_get` devolve `[x, y, scale]` = ponto do mundo (EMU) no canto superior esquerdo e pixels CSS por EMU. Antes de qualquer posicionamento, a câmera faz "ver tudo" ao receber cena/viewport.
- `hit_test`/`handle_hit`/`screen_to_world` recebem coordenadas CSS em `f32`. No shim, `hitTest().element === BACKGROUND_ELEMENT` (`0xFFFFFFFF`) para o fundo. O shim também expõe `camera()`, `panning`, `ENGINE_FONTS` e `BACKGROUND_ELEMENT`.
- Glifos acima de 256 px de em são rasterizados a 256 px e escalados (pode suavizar em zoom extremo). Kerning: `GPOS` tem precedência sobre `kern` quando ambos existem.
- Arquivos extras: `web/demo.js`, `web/sample-scene.json`, `serve.mjs`, `tests/render.rs` (render headless em CPU, imagens em `target/render/`).
