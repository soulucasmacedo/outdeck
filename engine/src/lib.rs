//! OutDeck canvas engine.
//!
//! Pure-Rust (std only) scene renderer compiled to `wasm32-unknown-unknown`.
//! The browser side (`web/engine.ts`) feeds fonts, the scene JSON and image
//! sizes through linear memory and draws the produced triangle list with
//! WebGL2. See `CONTRACT.md` for the full API.
//!
//! [`Engine`] holds all state and is usable natively (tests, headless
//! rendering); the `extern "C"` functions at the bottom are thin wrappers
//! around a thread-local instance.

// `!(x > 0.0)` is used on purpose: it also rejects NaN coming from JS.
#![allow(clippy::neg_cmp_op_on_partial_ord)]

pub mod draw;
pub mod font;
pub mod geom;
pub mod json;
pub mod raster;
pub mod scene;
pub mod text;
pub mod viewport;

use std::cell::RefCell;
use std::collections::HashMap;

use draw::{FrameInput, Renderer, resolve_font};
use font::Font;
use geom::Affine;
use scene::{Scene, handle_points};
use text::{Align, EMU_PER_PT};
use viewport::{Viewport, WorldInfo};

/// Highest accepted font id + 1.
pub const MAX_FONTS: usize = 32;
/// `hit_test` element value for the slide background.
pub const HIT_BACKGROUND: u32 = 0xFFFF_FFFF;

/// Pick tolerance for thin elements and handle radius, in CSS pixels.
const PICK_TOLERANCE_CSS: f64 = 4.0;
const HANDLE_RADIUS_CSS: f64 = 6.0;

pub struct Engine {
    pub fonts: Vec<Option<Font>>,
    pub scene: Option<Scene>,
    pub images: HashMap<u32, (u32, u32)>,
    pub view: Viewport,
    pub selection: Option<(usize, usize)>,
    pub renderer: Renderer,
    pub last_error: String,
}

impl Default for Engine {
    fn default() -> Self {
        Engine {
            fonts: (0..MAX_FONTS).map(|_| None).collect(),
            scene: None,
            images: HashMap::new(),
            view: Viewport::default(),
            selection: None,
            renderer: Renderer::default(),
            last_error: String::new(),
        }
    }
}

impl Engine {
    pub fn new() -> Engine {
        Engine::default()
    }

    fn fail(&mut self, code: i32, msg: String) -> i32 {
        self.last_error = msg;
        code
    }

    pub fn font_load(&mut self, id: u32, bytes: &[u8]) -> i32 {
        if id as usize >= MAX_FONTS {
            return self.fail(-1, format!("font_id fora do intervalo: {id}"));
        }
        match Font::parse(bytes.to_vec()) {
            Ok(f) => {
                self.fonts[id as usize] = Some(f);
                // Fallback resolution may change: drop cached layouts and glyphs.
                if let Some(s) = &mut self.scene {
                    s.slides.iter_mut().flat_map(|s| s.elements.iter_mut()).for_each(|e| e.layout = None);
                }
                self.renderer.clear_glyph_cache();
                0
            }
            Err(e) => self.fail(e.code(), format!("fonte {id}: {e}")),
        }
    }

    pub fn scene_load(&mut self, bytes: &[u8]) -> i32 {
        let value = match json::parse(bytes) {
            Ok(v) => v,
            Err(e) => return self.fail(-1, e.to_string()),
        };
        match Scene::from_json(&value) {
            Ok(scene) => {
                if let Some((s, e)) = self.selection
                    && scene.slides.get(s).is_none_or(|sl| e >= sl.elements.len()) {
                        self.selection = None;
                    }
                self.scene = Some(scene);
                if !self.view.placed {
                    self.camera_fit_all();
                }
                0
            }
            Err(msg) => self.fail(-2, msg),
        }
    }

    pub fn image_set(&mut self, texture_id: u32, width: u32, height: u32) {
        self.images.insert(texture_id, (width, height));
    }

    fn world_info(&self) -> WorldInfo {
        match &self.scene {
            Some(s) => WorldInfo { slide_w: s.slide_w, slide_h: s.slide_h, bounds: s.bounds() },
            None => WorldInfo { slide_w: 12192000.0, slide_h: 6858000.0, bounds: (0.0, 0.0, 12192000.0, 6858000.0) },
        }
    }

    pub fn viewport_set(&mut self, w_css: f32, h_css: f32, dpr: f32) {
        self.view.set_size(w_css as f64, h_css as f64, dpr as f64);
        if !self.view.placed && self.scene.is_some() {
            self.camera_fit_all();
        }
    }

    pub fn camera_pan(&mut self, dx: f32, dy: f32) {
        self.view.pan(dx as f64, dy as f64);
    }

    pub fn camera_zoom(&mut self, factor: f32, cx: f32, cy: f32) {
        let info = self.world_info();
        self.view.zoom(factor as f64, cx as f64, cy as f64, &info);
    }

    pub fn camera_fit_all(&mut self) {
        let (x0, y0, x1, y1) = self.world_info().bounds;
        self.view.fit_rect(x0, y0, x1, y1);
    }

    pub fn camera_focus_slide(&mut self, index: u32) {
        let Some(s) = &self.scene else { return };
        if index as usize >= s.slides.len() {
            return;
        }
        let (ox, oy) = s.slide_origin(index as usize);
        let (w, h) = (s.slide_w, s.slide_h);
        self.view.fit_rect(ox, oy, ox + w, oy + h);
    }

    pub fn camera_get(&self) -> [f32; 3] {
        [self.view.cam_x as f32, self.view.cam_y as f32, self.view.scale as f32]
    }

    pub fn screen_to_world(&self, x: f64, y: f64) -> (f64, f64) {
        self.view.css_to_world(x, y)
    }

    pub fn slide_origin(&self, slide: u32) -> (f64, f64) {
        self.scene.as_ref().map_or((0.0, 0.0), |s| s.slide_origin(slide as usize))
    }

    /// `(slide << 32) | element`, `HIT_BACKGROUND` for the slide itself, -1 for nothing.
    pub fn hit_test(&self, x_css: f64, y_css: f64) -> i64 {
        let Some(scene) = &self.scene else { return -1 };
        let (wx, wy) = self.view.css_to_world(x_css, y_css);
        let tol = PICK_TOLERANCE_CSS / self.view.scale;
        match scene.hit_test(wx, wy, tol) {
            Some((s, e)) => ((s as i64) << 32) | e.map_or(HIT_BACKGROUND, |e| e as u32) as i64,
            None => -1,
        }
    }

    pub fn selection_set(&mut self, slide: i32, element: i32) {
        self.selection = if slide < 0 || element < 0 { None } else { Some((slide as usize, element as usize)) };
    }

    /// Element-local → CSS pixel transform of an element.
    fn element_to_css(&self, slide: usize, element: usize) -> Option<(Affine, f64, f64)> {
        let scene = self.scene.as_ref()?;
        let el = scene.slides.get(slide)?.elements.get(element)?;
        let (ox, oy) = scene.slide_origin(slide);
        let v = &self.view;
        let w2c = Affine { a: v.scale, b: 0.0, c: 0.0, d: v.scale, e: -v.cam_x * v.scale, f: -v.cam_y * v.scale };
        Some((el.frame.local_to_slide().then(&Affine::translate(ox, oy)).then(&w2c), el.frame.w, el.frame.h))
    }

    /// Handle index 0..7 (NW, N, NE, E, SE, S, SW, W) under the point, or -1.
    pub fn handle_hit(&self, x_css: f64, y_css: f64) -> i32 {
        let Some((s, e)) = self.selection else { return -1 };
        let Some((xf, w, h)) = self.element_to_css(s, e) else { return -1 };
        let unit = |v: (f64, f64)| {
            let l = v.0.hypot(v.1);
            if l > 0.0 { (v.0 / l, v.1 / l) } else { (1.0, 0.0) }
        };
        let (u, v) = (unit(xf.apply_vec(1.0, 0.0)), unit(xf.apply_vec(0.0, 1.0)));
        let mut best = (-1, f64::MAX);
        for (i, (hx, hy)) in handle_points(w, h).into_iter().enumerate() {
            let c = xf.apply(hx, hy);
            let (dx, dy) = (x_css - c.0, y_css - c.1);
            let (du, dv) = (dx * u.0 + dy * u.1, dx * v.0 + dy * v.1);
            if du.abs() <= HANDLE_RADIUS_CSS && dv.abs() <= HANDLE_RADIUS_CSS {
                let d = du.hypot(dv);
                if d < best.1 {
                    best = (i as i32, d);
                }
            }
        }
        best.0
    }

    pub fn element_set_frame(&mut self, slide: u32, element: u32, x: f64, y: f64, w: f64, h: f64) {
        if ![x, y, w, h].iter().all(|v| v.is_finite()) {
            return;
        }
        let el = self.scene.as_mut().and_then(|s| s.slides.get_mut(slide as usize)).and_then(|s| s.elements.get_mut(element as usize));
        if let Some(el) = el {
            el.frame.x = x;
            el.frame.y = y;
            el.frame.w = w;
            el.frame.h = h;
        }
    }

    pub fn frame(&mut self) -> u32 {
        if !self.view.placed && self.scene.is_some() {
            self.camera_fit_all();
        }
        let input = FrameInput { fonts: &self.fonts, images: &self.images, view: &self.view, selection: self.selection };
        self.renderer.frame(self.scene.as_mut(), &input)
    }

    /// Returns `(lines, max_width_emu, total_height_emu)`.
    pub fn text_measure(&self, font_id: u32, size_pt: f32, max_width_emu: f64, text: &str) -> (u32, f64, f64) {
        let Some((_, font)) = resolve_font(&self.fonts, font_id) else { return (0, 0.0, 0.0) };
        let size = if size_pt.is_finite() { (size_pt as f64).clamp(0.0, 4000.0) } else { 0.0 };
        let l = text::layout(font, size * EMU_PER_PT, max_width_emu, text, 1.0, Align::Left);
        (l.lines.len() as u32, l.width, l.height)
    }

    pub fn take_atlas_dirty(&mut self) -> bool {
        std::mem::take(&mut self.renderer.atlas.dirty)
    }
}

// ---------------------------------------------------------------------------
// FFI boundary
// ---------------------------------------------------------------------------

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::new());
}

fn with<R>(f: impl FnOnce(&mut Engine) -> R) -> R {
    ENGINE.with(|e| f(&mut e.borrow_mut()))
}

/// Alignment of buffers handed to JS, so `f64` outputs are naturally aligned.
const FFI_ALIGN: usize = 8;

/// # Safety
/// `ptr`/`len` must describe a readable buffer (e.g. from [`alloc`]) that stays
/// valid for the duration of the call.
unsafe fn ffi_bytes<'a>(ptr: *const u8, len: u32) -> &'a [u8] {
    if ptr.is_null() || len == 0 {
        &[]
    } else {
        // SAFETY: guaranteed by the caller.
        unsafe { std::slice::from_raw_parts(ptr, len as usize) }
    }
}

/// # Safety
/// `ptr` must be null or point to `vals.len()` writable elements.
unsafe fn ffi_write<T: Copy>(ptr: *mut T, vals: &[T]) {
    if ptr.is_null() {
        return;
    }
    for (i, v) in vals.iter().enumerate() {
        // SAFETY: guaranteed by the caller; unaligned writes tolerate any JS offset.
        unsafe { ptr.add(i).write_unaligned(*v) };
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: u32) -> *mut u8 {
    let Ok(layout) = std::alloc::Layout::from_size_align(len.max(1) as usize, FFI_ALIGN) else {
        return std::ptr::null_mut();
    };
    // SAFETY: layout has a non-zero size.
    unsafe { std::alloc::alloc(layout) }
}

/// # Safety
/// `ptr` must come from [`alloc`] with the same `len`, and not be freed twice.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: u32) {
    if ptr.is_null() {
        return;
    }
    if let Ok(layout) = std::alloc::Layout::from_size_align(len.max(1) as usize, FFI_ALIGN) {
        // SAFETY: guaranteed by the caller.
        unsafe { std::alloc::dealloc(ptr, layout) };
    }
}

/// # Safety
/// `ptr`/`len` must describe a readable buffer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn font_load(id: u32, ptr: *const u8, len: u32) -> i32 {
    // SAFETY: forwarded caller contract.
    let bytes = unsafe { ffi_bytes(ptr, len) };
    with(|e| e.font_load(id, bytes))
}

/// # Safety
/// `ptr`/`len` must describe a readable buffer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn scene_load(ptr: *const u8, len: u32) -> i32 {
    // SAFETY: forwarded caller contract.
    let bytes = unsafe { ffi_bytes(ptr, len) };
    with(|e| e.scene_load(bytes))
}

#[unsafe(no_mangle)]
pub extern "C" fn last_error_ptr() -> *const u8 {
    with(|e| e.last_error.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn last_error_len() -> u32 {
    with(|e| e.last_error.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn image_set(texture_id: u32, width: u32, height: u32) {
    with(|e| e.image_set(texture_id, width, height))
}

#[unsafe(no_mangle)]
pub extern "C" fn viewport_set(w_css: f32, h_css: f32, dpr: f32) {
    with(|e| e.viewport_set(w_css, h_css, dpr))
}

#[unsafe(no_mangle)]
pub extern "C" fn camera_pan(dx_css: f32, dy_css: f32) {
    with(|e| e.camera_pan(dx_css, dy_css))
}

#[unsafe(no_mangle)]
pub extern "C" fn camera_zoom(factor: f32, cx_css: f32, cy_css: f32) {
    with(|e| e.camera_zoom(factor, cx_css, cy_css))
}

#[unsafe(no_mangle)]
pub extern "C" fn camera_fit_all() {
    with(|e| e.camera_fit_all())
}

#[unsafe(no_mangle)]
pub extern "C" fn camera_focus_slide(index: u32) {
    with(|e| e.camera_focus_slide(index))
}

/// # Safety
/// `out_ptr` must be null or point to 3 writable `f32`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn camera_get(out_ptr: *mut f32) {
    let v = with(|e| e.camera_get());
    // SAFETY: forwarded caller contract.
    unsafe { ffi_write(out_ptr, &v) };
}

#[unsafe(no_mangle)]
pub extern "C" fn hit_test(x_css: f32, y_css: f32) -> i64 {
    with(|e| e.hit_test(x_css as f64, y_css as f64))
}

#[unsafe(no_mangle)]
pub extern "C" fn selection_set(slide: i32, element: i32) {
    with(|e| e.selection_set(slide, element))
}

#[unsafe(no_mangle)]
pub extern "C" fn handle_hit(x_css: f32, y_css: f32) -> i32 {
    with(|e| e.handle_hit(x_css as f64, y_css as f64))
}

/// # Safety
/// `out_ptr` must be null or point to 2 writable `f64`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn screen_to_world(x_css: f32, y_css: f32, out_ptr: *mut f64) {
    let (x, y) = with(|e| e.screen_to_world(x_css as f64, y_css as f64));
    // SAFETY: forwarded caller contract.
    unsafe { ffi_write(out_ptr, &[x, y]) };
}

/// # Safety
/// `out_ptr` must be null or point to 2 writable `f64`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn slide_origin(slide: u32, out_ptr: *mut f64) {
    let (x, y) = with(|e| e.slide_origin(slide));
    // SAFETY: forwarded caller contract.
    unsafe { ffi_write(out_ptr, &[x, y]) };
}

#[unsafe(no_mangle)]
pub extern "C" fn element_set_frame(slide: u32, element: u32, x: f64, y: f64, w: f64, h: f64) {
    with(|e| e.element_set_frame(slide, element, x, y, w, h))
}

#[unsafe(no_mangle)]
pub extern "C" fn frame() -> u32 {
    with(|e| e.frame())
}

#[unsafe(no_mangle)]
pub extern "C" fn vertices_ptr() -> *const f32 {
    with(|e| e.renderer.list.verts.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn vertices_len() -> u32 {
    with(|e| e.renderer.list.verts.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn batches_ptr() -> *const u32 {
    with(|e| e.renderer.list.batches.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn batches_len() -> u32 {
    with(|e| e.renderer.list.batches.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn atlas_ptr() -> *const u8 {
    with(|e| e.renderer.atlas.data.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn atlas_width() -> u32 {
    with(|e| e.renderer.atlas.w)
}

#[unsafe(no_mangle)]
pub extern "C" fn atlas_height() -> u32 {
    with(|e| e.renderer.atlas.h)
}

#[unsafe(no_mangle)]
pub extern "C" fn atlas_dirty() -> u32 {
    with(|e| e.take_atlas_dirty() as u32)
}

/// # Safety
/// `ptr`/`len` must describe a readable buffer; `out_ptr` must be null or
/// point to 2 writable `f64`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn text_measure(font_id: u32, size_pt: f32, max_width_emu: f64, ptr: *const u8, len: u32, out_ptr: *mut f64) -> u32 {
    // SAFETY: forwarded caller contract.
    let bytes = unsafe { ffi_bytes(ptr, len) };
    let text = String::from_utf8_lossy(bytes);
    let (lines, w, h) = with(|e| e.text_measure(font_id, size_pt, max_width_emu, &text));
    // SAFETY: forwarded caller contract.
    unsafe { ffi_write(out_ptr, &[w, h]) };
    lines
}
