// OutDeck canvas engine — WebGL2 shim around the Rust/WASM core.
// Dependency-free; see engine/CONTRACT.md for the WASM API it wraps.

// ---------------------------------------------------------------------------
// Scene types (mirror the JSON accepted by `scene_load`)
// ---------------------------------------------------------------------------

export type EngineElementKind =
  | "rect"
  | "round_rect"
  | "ellipse"
  | "line"
  | "cut_rect"
  | "text"
  | "image"
  | "placeholder";

export type EngineAlign = "left" | "center" | "right" | "justify";
export type EngineVAlign = "top" | "middle" | "bottom";
export type EngineFit = "cover" | "contain";

/** Element in slide coordinates (EMU). Colors are `RRGGBB` without `#`. */
export interface EngineElement {
  id: string;
  kind: EngineElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise, around the frame center. */
  rotation?: number;
  opacity?: number;
  z?: number;
  fill?: string | null;
  fill_alpha?: number;
  stroke?: string | null;
  /** EMU. */
  stroke_width?: number;
  /** Fraction of the smaller frame side. */
  corner_radius?: number;
  text?: string;
  font_id?: number;
  size_pt?: number;
  color?: string;
  align?: EngineAlign;
  valign?: EngineVAlign;
  line_height?: number;
  /** EMU. */
  margin?: number;
  texture_id?: number;
  fit?: EngineFit;
  label?: string;
}

export interface EngineSlide {
  id: string;
  background: string;
  elements: EngineElement[];
}

export interface EngineScene {
  slide_w: number;
  slide_h: number;
  slides: EngineSlide[];
}

/** Font files by fixed engine font id (index). */
export const ENGINE_FONTS: readonly string[] = [
  "Anton-Regular.ttf",
  "BarlowCondensed-Regular.ttf",
  "BarlowCondensed-Bold.ttf",
  "DMSerifDisplay-Regular.ttf",
  "Manrope-Regular.ttf",
  "Manrope-Bold.ttf",
  "Montserrat-Regular.ttf",
  "Montserrat-Bold.ttf",
  "Poppins-Regular.ttf",
  "Poppins-Bold.ttf",
];

/** `hitTest(...).element` value for the slide background. */
export const BACKGROUND_ELEMENT = 0xffffffff;

// ---------------------------------------------------------------------------
// WASM exports
// ---------------------------------------------------------------------------

interface EngineExports {
  memory: WebAssembly.Memory;
  alloc(len: number): number;
  dealloc(ptr: number, len: number): void;
  font_load(id: number, ptr: number, len: number): number;
  scene_load(ptr: number, len: number): number;
  last_error_ptr(): number;
  last_error_len(): number;
  image_set(textureId: number, width: number, height: number): void;
  viewport_set(w: number, h: number, dpr: number): void;
  camera_pan(dx: number, dy: number): void;
  camera_zoom(factor: number, cx: number, cy: number): void;
  camera_fit_all(): void;
  camera_focus_slide(index: number): void;
  camera_get(outPtr: number): void;
  hit_test(x: number, y: number): bigint;
  selection_set(slide: number, element: number): void;
  handle_hit(x: number, y: number): number;
  screen_to_world(x: number, y: number, outPtr: number): void;
  slide_origin(slide: number, outPtr: number): void;
  element_set_frame(slide: number, element: number, x: number, y: number, w: number, h: number): void;
  frame(): number;
  vertices_ptr(): number;
  vertices_len(): number;
  batches_ptr(): number;
  batches_len(): number;
  atlas_ptr(): number;
  atlas_width(): number;
  atlas_height(): number;
  atlas_dirty(): number;
  text_measure(fontId: number, sizePt: number, maxWidthEmu: number, ptr: number, len: number, outPtr: number): number;
}

const VERTEX_SHADER = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
in vec4 a_color;
uniform vec2 u_size;
out vec2 v_uv;
out vec4 v_color;
void main() {
  vec2 clip = a_pos / u_size * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
}`;

// u_mode: 0 = solid, 1 = glyph atlas (R channel is coverage), 2 = RGBA image.
const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec2 v_uv;
in vec4 v_color;
uniform sampler2D u_tex;
uniform int u_mode;
out vec4 o_color;
void main() {
  if (u_mode == 0) {
    o_color = v_color;
  } else if (u_mode == 1) {
    o_color = v_color * texture(u_tex, v_uv).r;
  } else {
    o_color = texture(u_tex, v_uv) * v_color;
  }
}`;

const FLOATS_PER_VERTEX = 8;
const SCRATCH_BYTES = 32;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("OutdeckEngine: falha ao criar shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`OutdeckEngine: erro de shader: ${log ?? ""}`);
  }
  return sh;
}

async function instantiate(wasmUrl: string): Promise<WebAssembly.Instance> {
  const imports: WebAssembly.Imports = {};
  if (typeof WebAssembly.instantiateStreaming === "function") {
    try {
      const { instance } = await WebAssembly.instantiateStreaming(fetch(wasmUrl), imports);
      return instance;
    } catch {
      // Wrong MIME type or no streaming support: fall back below.
    }
  }
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`OutdeckEngine: falha ao baixar ${wasmUrl} (${res.status})`);
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), imports);
  return instance;
}

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

export class OutdeckEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly ex: EngineExports;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vbo: WebGLBuffer;
  private readonly atlasTex: WebGLTexture;
  private readonly images = new Map<number, WebGLTexture>();
  private readonly uSize: WebGLUniformLocation | null;
  private readonly uMode: WebGLUniformLocation | null;
  private readonly scratch: number;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();
  private raf = 0;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  private readonly cleanup: Array<() => void> = [];
  private spaceDown = false;
  private panPointer: number | null = null;
  private lastPan: [number, number] = [0, 0];

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, ex: EngineExports) {
    this.canvas = canvas;
    this.gl = gl;
    this.ex = ex;
    this.scratch = ex.alloc(SCRATCH_BYTES);

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!program) throw new Error("OutdeckEngine: falha ao criar programa");
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, "a_pos");
    gl.bindAttribLocation(program, 1, "a_uv");
    gl.bindAttribLocation(program, 2, "a_color");
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`OutdeckEngine: erro ao ligar programa: ${gl.getProgramInfoLog(program) ?? ""}`);
    }
    this.program = program;
    this.uSize = gl.getUniformLocation(program, "u_size");
    this.uMode = gl.getUniformLocation(program, "u_mode");

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    const atlas = gl.createTexture();
    if (!vao || !vbo || !atlas) throw new Error("OutdeckEngine: falha ao criar recursos WebGL");
    this.vao = vao;
    this.vbo = vbo;
    this.atlasTex = atlas;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const stride = FLOATS_PER_VERTEX * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.bindVertexArray(null);

    gl.bindTexture(gl.TEXTURE_2D, atlas);
    this.setSampling(gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "u_tex"), 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied alpha
    gl.disable(gl.DEPTH_TEST);
  }

  /** Creates the engine: WebGL2 context, WASM instance and the 10 fonts. */
  static async create(canvas: HTMLCanvasElement, wasmUrl: string, fontBaseUrl: string): Promise<OutdeckEngine> {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, depth: false, stencil: false });
    if (!gl) throw new Error("OutdeckEngine: WebGL2 indisponível");
    const base = fontBaseUrl.endsWith("/") ? fontBaseUrl : `${fontBaseUrl}/`;
    const [instance, fonts] = await Promise.all([
      instantiate(wasmUrl),
      Promise.all(
        ENGINE_FONTS.map(async (file) => {
          const res = await fetch(base + file);
          if (!res.ok) throw new Error(`OutdeckEngine: falha ao baixar fonte ${file} (${res.status})`);
          return new Uint8Array(await res.arrayBuffer());
        }),
      ),
    ]);
    const engine = new OutdeckEngine(canvas, gl, instance.exports as unknown as EngineExports);
    fonts.forEach((bytes, id) => {
      const rc = engine.withBytes(bytes, (ptr, len) => engine.ex.font_load(id, ptr, len));
      if (rc < 0) throw new Error(`OutdeckEngine: ${engine.lastError()}`);
    });
    engine.attachInput();
    engine.resize();
    return engine;
  }

  // -------------------------------------------------------------------------
  // Memory helpers
  // -------------------------------------------------------------------------

  private withBytes<T>(bytes: Uint8Array, fn: (ptr: number, len: number) => T): T {
    const len = bytes.length;
    const ptr = this.ex.alloc(len);
    if (ptr === 0) throw new Error("OutdeckEngine: sem memória");
    try {
      new Uint8Array(this.ex.memory.buffer, ptr, len).set(bytes);
      return fn(ptr, len);
    } finally {
      this.ex.dealloc(ptr, len);
    }
  }

  private lastError(): string {
    const ptr = this.ex.last_error_ptr();
    const len = this.ex.last_error_len();
    return this.decoder.decode(new Uint8Array(this.ex.memory.buffer, ptr, len));
  }

  private scratchF64(count: number): number[] {
    const view = new DataView(this.ex.memory.buffer, this.scratch, SCRATCH_BYTES);
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(view.getFloat64(i * 8, true));
    return out;
  }

  private setSampling(filter: number): void {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /** Loads a scene; throws with the engine's message on invalid input. */
  setScene(scene: EngineScene): void {
    const bytes = this.encoder.encode(JSON.stringify(scene));
    const rc = this.withBytes(bytes, (ptr, len) => this.ex.scene_load(ptr, len));
    if (rc < 0) throw new Error(this.lastError());
    this.render();
  }

  /**
   * Registers an image texture. For transparent images create the bitmap with
   * `{ premultiplyAlpha: "premultiply" }`; blending assumes premultiplied texels.
   */
  setImage(textureId: number, source: ImageBitmap): void {
    const gl = this.gl;
    let tex = this.images.get(textureId);
    if (!tex) {
      const created = gl.createTexture();
      if (!created) throw new Error("OutdeckEngine: falha ao criar textura");
      tex = created;
      this.images.set(textureId, tex);
    }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.setSampling(gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.ex.image_set(textureId, source.width, source.height);
    this.render();
  }

  /** Reads the canvas CSS size and devicePixelRatio and resizes the backbuffer. */
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
    // Exact backbuffer size so engine device pixels map 1:1.
    this.ex.viewport_set(pw / dpr, ph / dpr, dpr);
    this.render();
  }

  /** Schedules a frame (coalesced with requestAnimationFrame). */
  render(): void {
    if (this.raf !== 0 || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  pan(dx: number, dy: number): void {
    this.ex.camera_pan(dx, dy);
    this.render();
  }

  zoom(factor: number, cx: number, cy: number): void {
    this.ex.camera_zoom(factor, cx, cy);
    this.render();
  }

  fitAll(): void {
    this.ex.camera_fit_all();
    this.render();
  }

  focusSlide(index: number): void {
    this.ex.camera_focus_slide(index);
    this.render();
  }

  /** Topmost element at a CSS point; `element === BACKGROUND_ELEMENT` for the slide itself. */
  hitTest(x: number, y: number): { slide: number; element: number } | null {
    const r = this.ex.hit_test(x, y);
    if (r < 0n) return null;
    return { slide: Number(r >> 32n), element: Number(r & 0xffffffffn) };
  }

  /** Handle index 0..7 (NW, N, NE, E, SE, S, SW, W) of the selection, or -1. */
  handleHit(x: number, y: number): number {
    return this.ex.handle_hit(x, y);
  }

  select(slide: number, element: number): void {
    this.ex.selection_set(slide, element);
    this.render();
  }

  clearSelection(): void {
    this.ex.selection_set(-1, -1);
    this.render();
  }

  screenToWorld(x: number, y: number): [number, number] {
    this.ex.screen_to_world(x, y, this.scratch);
    const [wx, wy] = this.scratchF64(2);
    return [wx ?? 0, wy ?? 0];
  }

  slideOrigin(slide: number): [number, number] {
    this.ex.slide_origin(slide, this.scratch);
    const [x, y] = this.scratchF64(2);
    return [x ?? 0, y ?? 0];
  }

  /** Local preview of an element frame during a drag (EMU, slide-relative). */
  previewFrame(slide: number, element: number, x: number, y: number, w: number, h: number): void {
    this.ex.element_set_frame(slide, element, x, y, w, h);
    this.render();
  }

  measureText(fontId: number, sizePt: number, maxWidthEmu: number, text: string): { lines: number; width: number; height: number } {
    const bytes = this.encoder.encode(text);
    const lines = this.withBytes(bytes, (ptr, len) => this.ex.text_measure(fontId, sizePt, maxWidthEmu, ptr, len, this.scratch));
    const [width, height] = this.scratchF64(2);
    return { lines, width: width ?? 0, height: height ?? 0 };
  }

  /** Camera as `[x, y, scale]`: world EMU at the top-left and CSS px per EMU. */
  camera(): [number, number, number] {
    this.ex.camera_get(this.scratch);
    const view = new DataView(this.ex.memory.buffer, this.scratch, 12);
    return [view.getFloat32(0, true), view.getFloat32(4, true), view.getFloat32(8, true)];
  }

  /** True while a camera pan gesture (middle button or space+drag) is active. */
  get panning(): boolean {
    return this.panPointer !== null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.raf !== 0) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizeObserver?.disconnect();
    for (const fn of this.cleanup) fn();
    this.cleanup.length = 0;
    const gl = this.gl;
    for (const tex of this.images.values()) gl.deleteTexture(tex);
    this.images.clear();
    gl.deleteTexture(this.atlasTex);
    gl.deleteBuffer(this.vbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
    this.ex.dealloc(this.scratch, SCRATCH_BYTES);
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  private draw(): void {
    if (this.destroyed) return;
    const gl = this.gl;
    const ex = this.ex;
    ex.frame();

    if (ex.atlas_dirty() !== 0) {
      const w = ex.atlas_width();
      const h = ex.atlas_height();
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(ex.memory.buffer, ex.atlas_ptr(), w * h));
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }

    // Views are created after all engine calls: memory growth detaches buffers.
    const verts = new Float32Array(ex.memory.buffer, ex.vertices_ptr(), ex.vertices_len());
    const batches = new Uint32Array(ex.memory.buffer, ex.batches_ptr(), ex.batches_len());

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    // The workspace owns the area outside the slide; slide backgrounds remain part of the scene.
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniform2f(this.uSize, this.canvas.width, this.canvas.height);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STREAM_DRAW);
    gl.activeTexture(gl.TEXTURE0);

    for (let i = 0; i + 2 < batches.length; i += 3) {
      const tex = batches[i] ?? 0;
      const first = batches[i + 1] ?? 0;
      const count = batches[i + 2] ?? 0;
      if (tex === 0) {
        gl.uniform1i(this.uMode, 0);
      } else if (tex === 1) {
        gl.uniform1i(this.uMode, 1);
        gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
      } else {
        const img = this.images.get(tex - 2);
        if (!img) continue;
        gl.uniform1i(this.uMode, 2);
        gl.bindTexture(gl.TEXTURE_2D, img);
      }
      gl.drawArrays(gl.TRIANGLES, first, count);
    }
    gl.bindVertexArray(null);
  }

  // -------------------------------------------------------------------------
  // Camera gestures
  // -------------------------------------------------------------------------

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): void;
  private listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void;
  private listen(target: HTMLElement | Window, type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    target.addEventListener(type, fn, opts);
    this.cleanup.push(() => target.removeEventListener(type, fn, opts));
  }

  private local(e: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private attachInput(): void {
    const c = this.canvas;

    this.listen(
      c,
      "wheel",
      (e) => {
        e.preventDefault();
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? c.clientHeight : 1;
        const dy = e.deltaY * unit;
        // Trackpad pinch arrives as ctrl+wheel with small deltas: be more sensitive.
        const k = e.ctrlKey ? 0.01 : 0.0015;
        const [x, y] = this.local(e);
        this.zoom(Math.exp(-dy * k), x, y);
      },
      { passive: false },
    );

    this.listen(c, "pointerdown", (e) => {
      const pan = e.button === 1 || (e.button === 0 && this.spaceDown);
      if (!pan) return;
      e.preventDefault();
      this.panPointer = e.pointerId;
      this.lastPan = [e.clientX, e.clientY];
      c.setPointerCapture(e.pointerId);
      c.style.cursor = "grabbing";
    });
    this.listen(c, "pointermove", (e) => {
      if (this.panPointer !== e.pointerId) return;
      const dx = e.clientX - this.lastPan[0];
      const dy = e.clientY - this.lastPan[1];
      this.lastPan = [e.clientX, e.clientY];
      if (dx !== 0 || dy !== 0) this.pan(dx, dy);
    });
    const endPan = (e: PointerEvent) => {
      if (this.panPointer !== e.pointerId) return;
      this.panPointer = null;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      c.style.cursor = this.spaceDown ? "grab" : "";
    };
    this.listen(c, "pointerup", endPan);
    this.listen(c, "pointercancel", endPan);
    // Middle-click autoscroll would fight the pan gesture.
    this.listen(c, "mousedown", (e) => {
      if (e.button === 1) e.preventDefault();
    });

    this.listen(window, "keydown", (e) => {
      if (e.code !== "Space" || isEditableTarget(e.target)) return;
      if (!c.matches(":hover") && document.activeElement !== c) return;
      e.preventDefault();
      if (!this.spaceDown) {
        this.spaceDown = true;
        if (this.panPointer === null) c.style.cursor = "grab";
      }
    });
    this.listen(window, "keyup", (e) => {
      if (e.code !== "Space") return;
      this.spaceDown = false;
      if (this.panPointer === null) c.style.cursor = "";
    });
    this.listen(window, "blur", () => {
      this.spaceDown = false;
    });

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(c);
    }
    // devicePixelRatio changes (browser zoom, moving between monitors).
    const watchDpr = () => {
      const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      const onChange = () => {
        this.resize();
        watchDpr();
      };
      mq.addEventListener("change", onChange, { once: true });
      this.cleanup.push(() => mq.removeEventListener("change", onChange));
    };
    watchDpr();
  }
}
