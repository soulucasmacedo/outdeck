//! Draw-list construction: tessellation with antialiased fringes, the glyph
//! atlas and the per-frame scene painter.
//!
//! Output format (consumed by the WebGL2 shim): interleaved vertices
//! `[x, y, u, v, r, g, b, a]` in device pixels with premultiplied color, and
//! batches `[texture, first_vertex, vertex_count]` of non-indexed triangles.

use std::collections::HashMap;

use crate::font::Font;
use crate::geom::{
    Affine, Rgba, cut_rect_poly, ellipse_poly, premul, rect_poly, round_rect_poly, scale_color,
};
use crate::raster::{GlyphBitmap, rasterize_outline};
use crate::scene::{Element, Fit, Kind, LayoutCache, Scene, handle_points};
use crate::text::{Align, EMU_PER_PT, VAlign, layout};
use crate::viewport::Viewport;

pub const TEX_SOLID: u32 = 0;
pub const TEX_ATLAS: u32 = 1;
pub const TEX_IMAGE_BASE: u32 = 2;

pub const FLOATS_PER_VERTEX: usize = 8;

const WORLD_BG: [u8; 3] = [0x2b, 0x20, 0x1f];
const ACCENT: [u8; 3] = [0x3b, 0x82, 0xf6];
const PLACEHOLDER_INK: [u8; 3] = [0x8a, 0x7a, 0x72];
const IMAGE_PENDING: [u8; 3] = [0xd9, 0xd2, 0xcb];
const LOD_BAR: [u8; 3] = [0x96, 0x96, 0x96];

/// Default font id for placeholders and missing fonts (Manrope Regular).
pub const DEFAULT_FONT: u32 = 4;

/// Largest em size rasterized into the atlas; bigger text is scaled quads.
const MAX_GLYPH_EM_PX: f64 = 256.0;

/// Slide height (CSS px) below which text turns into gray bars.
const LOD_TEXT_PX: f64 = 24.0;
/// Slide height (CSS px) below which elements are skipped entirely.
const LOD_ELEMENTS_PX: f64 = 3.0;

#[derive(Clone, Copy, Debug)]
pub struct Vtx {
    pub x: f64,
    pub y: f64,
    pub u: f64,
    pub v: f64,
    pub c: Rgba,
}

impl Vtx {
    fn solid(p: (f64, f64), c: Rgba) -> Vtx {
        Vtx { x: p.0, y: p.1, u: 0.0, v: 0.0, c }
    }
}

type UvFn<'a> = Option<&'a dyn Fn(f64, f64) -> (f64, f64)>;

// ---------------------------------------------------------------------------
// Draw list and tessellation
// ---------------------------------------------------------------------------

#[derive(Default)]
pub struct DrawList {
    pub verts: Vec<f32>,
    pub batches: Vec<u32>,
}

/// Convex polygon prepared for offsetting: deduplicated points, outward
/// miter vectors and an inner-radius estimate.
struct Prepared {
    pts: Vec<(f64, f64)>,
    miters: Vec<(f64, f64)>,
    r_in: f64,
}

fn prepare(input: &[(f64, f64)]) -> Option<Prepared> {
    let mut pts: Vec<(f64, f64)> = Vec::with_capacity(input.len());
    let close = |a: (f64, f64), b: (f64, f64)| (a.0 - b.0).hypot(a.1 - b.1) <= 1e-4;
    for &q in input {
        if !(q.0.is_finite() && q.1.is_finite()) {
            return None;
        }
        if pts.last().is_none_or(|&l| !close(l, q)) {
            pts.push(q);
        }
    }
    while pts.len() > 1 && close(pts[0], pts[pts.len() - 1]) {
        pts.pop();
    }
    let n = pts.len();
    if n < 3 {
        return None;
    }
    let mut area2 = 0.0;
    let mut perimeter = 0.0;
    for i in 0..n {
        let (a, b) = (pts[i], pts[(i + 1) % n]);
        area2 += a.0 * b.1 - b.0 * a.1;
        perimeter += (b.0 - a.0).hypot(b.1 - a.1);
    }
    if area2.abs() < 1e-6 || perimeter <= 0.0 {
        return None;
    }
    let orient = area2.signum();
    let normals: Vec<(f64, f64)> = (0..n)
        .map(|i| {
            let (a, b) = (pts[i], pts[(i + 1) % n]);
            let (dx, dy) = (b.0 - a.0, b.1 - a.1);
            let len = dx.hypot(dy);
            (dy / len * orient, -dx / len * orient)
        })
        .collect();
    let miters = (0..n)
        .map(|i| {
            let (p, q) = (normals[(i + n - 1) % n], normals[i]);
            let k = (1.0 + p.0 * q.0 + p.1 * q.1).max(0.1);
            ((p.0 + q.0) / k, (p.1 + q.1) / k)
        })
        .collect();
    // Inner radius: area/perimeter bound, tightened by the smallest
    // thickness along a sample of edge normals (thin shapes).
    let mut r_in = area2.abs() / perimeter;
    let step = (n / 16).max(1);
    for i in (0..n).step_by(step) {
        let (nx, ny) = normals[i];
        let base = pts[i];
        let depth = pts.iter().map(|p| -((p.0 - base.0) * nx + (p.1 - base.1) * ny)).fold(0.0, f64::max);
        r_in = r_in.min(depth * 0.5);
    }
    Some(Prepared { pts, miters, r_in })
}

impl DrawList {
    pub fn clear(&mut self) {
        self.verts.clear();
        self.batches.clear();
    }

    pub fn vertex_count(&self) -> usize {
        self.verts.len() / FLOATS_PER_VERTEX
    }

    pub fn batch_count(&self) -> usize {
        self.batches.len() / 3
    }

    pub fn tri(&mut self, tex: u32, a: Vtx, b: Vtx, c: Vtx) {
        if a.c[3] <= 0.0 && b.c[3] <= 0.0 && c.c[3] <= 0.0 {
            return;
        }
        let first = self.vertex_count() as u32;
        let n = self.batches.len();
        if n >= 3 && self.batches[n - 3] == tex {
            self.batches[n - 1] += 3;
        } else {
            self.batches.extend_from_slice(&[tex, first, 3]);
        }
        for v in [a, b, c] {
            self.verts.extend_from_slice(&[v.x as f32, v.y as f32, v.u as f32, v.v as f32, v.c[0], v.c[1], v.c[2], v.c[3]]);
        }
    }

    pub fn quad(&mut self, tex: u32, v: [Vtx; 4]) {
        self.tri(tex, v[0], v[1], v[2]);
        self.tri(tex, v[0], v[2], v[3]);
    }

    /// Strip between two rings of equal length (closed).
    fn ring(&mut self, tex: u32, a: &[Vtx], b: &[Vtx]) {
        let n = a.len();
        for i in 0..n {
            let j = (i + 1) % n;
            self.tri(tex, a[i], b[i], b[j]);
            self.tri(tex, a[i], b[j], a[j]);
        }
    }

    /// Fills a convex polygon (device px) with an antialiasing ramp of width
    /// `fringe` centered on the edges. `uv` maps device points to texture
    /// coordinates for textured fills.
    pub fn fill_convex(&mut self, tex: u32, pts: &[(f64, f64)], color: Rgba, fringe: f64, uv: UvFn) {
        let Some(p) = prepare(pts) else { return };
        let half = (fringe * 0.5).max(1e-3);
        let inset = half.min(p.r_in * 0.999);
        // Shapes thinner than the ramp get proportionally less coverage.
        let color = if p.r_in < half { scale_color(color, (p.r_in / half) as f32) } else { color };
        let mk = |q: (f64, f64), c: Rgba| {
            let (u, v) = uv.map_or((0.0, 0.0), |f| f(q.0, q.1));
            Vtx { x: q.0, y: q.1, u, v, c }
        };
        let off = |i: usize, d: f64| (p.pts[i].0 + p.miters[i].0 * d, p.pts[i].1 + p.miters[i].1 * d);
        let n = p.pts.len();
        let inner: Vec<Vtx> = (0..n).map(|i| mk(off(i, -inset), color)).collect();
        let outer: Vec<Vtx> = (0..n).map(|i| mk(off(i, half), [0.0; 4])).collect();
        for i in 1..n - 1 {
            self.tri(tex, inner[0], inner[i], inner[i + 1]);
        }
        self.ring(tex, &inner, &outer);
    }

    /// Strokes the outline of a convex polygon (device px), centered on the edges.
    pub fn stroke_convex(&mut self, pts: &[(f64, f64)], width: f64, color: Rgba, fringe: f64) {
        let Some(p) = prepare(pts) else { return };
        if !(width > 0.0) {
            return;
        }
        let half = fringe * 0.5;
        let (core, color) = if width >= fringe { (width * 0.5 - half, color) } else { (0.0, scale_color(color, (width / fringe) as f32)) };
        let n = p.pts.len();
        let ring_at = |d: f64, c: Rgba| -> Vec<Vtx> {
            (0..n).map(|i| Vtx::solid((p.pts[i].0 + p.miters[i].0 * d, p.pts[i].1 + p.miters[i].1 * d), c)).collect()
        };
        let o2 = ring_at(core + half, [0.0; 4]);
        let o1 = ring_at(core, color);
        let i1 = ring_at(-core.min(p.r_in), color);
        let i2 = ring_at(-(core + half).min(p.r_in), [0.0; 4]);
        self.ring(TEX_SOLID, &o2, &o1);
        if core > 0.0 {
            self.ring(TEX_SOLID, &o1, &i1);
        }
        self.ring(TEX_SOLID, &i1, &i2);
    }

    /// Straight segment with butt caps (device px).
    pub fn line_seg(&mut self, a: (f64, f64), b: (f64, f64), width: f64, color: Rgba) {
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let len = dx.hypot(dy);
        if !(len > 1e-6) || !(width > 0.0) {
            return;
        }
        let hw = width * 0.5;
        let (nx, ny) = (-dy / len * hw, dx / len * hw);
        let quad = [(a.0 + nx, a.1 + ny), (b.0 + nx, b.1 + ny), (b.0 - nx, b.1 - ny), (a.0 - nx, a.1 - ny)];
        self.fill_convex(TEX_SOLID, &quad, color, 1.0, None);
    }
}

// ---------------------------------------------------------------------------
// Glyph atlas
// ---------------------------------------------------------------------------

const ATLAS_START: u32 = 512;
pub const ATLAS_MAX: u32 = 4096;
const ATLAS_GAP: u32 = 1;

struct Shelf {
    y: u32,
    h: u32,
    x: u32,
}

/// R8 glyph atlas with shelf packing; grows by doubling up to 4096².
pub struct Atlas {
    pub w: u32,
    pub h: u32,
    pub data: Vec<u8>,
    shelves: Vec<Shelf>,
    bottom: u32,
    pub dirty: bool,
}

impl Default for Atlas {
    fn default() -> Self {
        Atlas {
            w: ATLAS_START,
            h: ATLAS_START,
            data: vec![0; (ATLAS_START * ATLAS_START) as usize],
            shelves: Vec::new(),
            bottom: 0,
            dirty: true,
        }
    }
}

impl Atlas {
    pub fn reset(&mut self) {
        self.data.fill(0);
        self.shelves.clear();
        self.bottom = 0;
        self.dirty = true;
    }

    fn grow(&mut self) -> bool {
        let (nw, nh) = if self.w <= self.h { (self.w * 2, self.h) } else { (self.w, self.h * 2) };
        if nw > ATLAS_MAX || nh > ATLAS_MAX {
            return false;
        }
        let mut data = vec![0u8; (nw * nh) as usize];
        for y in 0..self.h as usize {
            let (src, dst) = (y * self.w as usize, y * nw as usize);
            data[dst..dst + self.w as usize].copy_from_slice(&self.data[src..src + self.w as usize]);
        }
        self.data = data;
        self.w = nw;
        self.h = nh;
        self.dirty = true;
        true
    }

    /// Reserves a `w`×`h` rectangle; `None` when the atlas is full at max size.
    pub fn alloc(&mut self, w: u32, h: u32) -> Option<(u32, u32)> {
        let (gw, gh) = (w + ATLAS_GAP, h + ATLAS_GAP);
        if gw > ATLAS_MAX || gh > ATLAS_MAX {
            return None;
        }
        loop {
            let best = self
                .shelves
                .iter_mut()
                .filter(|s| s.h >= gh && s.h <= gh + gh / 2 + 4 && s.x + gw <= self.w)
                .min_by_key(|s| s.h);
            if let Some(s) = best {
                let pos = (s.x, s.y);
                s.x += gw;
                return Some(pos);
            }
            let shelf_h = (gh + 3) & !3;
            if self.bottom + shelf_h <= self.h && gw <= self.w {
                let y = self.bottom;
                self.shelves.push(Shelf { y, h: shelf_h, x: gw });
                self.bottom += shelf_h;
                return Some((0, y));
            }
            if !self.grow() {
                return None;
            }
        }
    }

    fn blit(&mut self, x: u32, y: u32, bmp: &GlyphBitmap) {
        for row in 0..bmp.h {
            let dst = (y as usize + row) * self.w as usize + x as usize;
            let src = row * bmp.w;
            if let (Some(d), Some(s)) = (self.data.get_mut(dst..dst + bmp.w), bmp.data.get(src..src + bmp.w)) {
                d.copy_from_slice(s);
            }
        }
        self.dirty = true;
    }
}

#[derive(Clone, Copy, Debug)]
struct Slot {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    left: i32,
    top: i32,
}

/// (font id, glyph id, em size in half pixels)
type GlyphKey = (u32, u16, u32);

// ---------------------------------------------------------------------------
// Frame painter
// ---------------------------------------------------------------------------

pub struct FrameInput<'a> {
    pub fonts: &'a [Option<Font>],
    pub images: &'a HashMap<u32, (u32, u32)>,
    pub view: &'a Viewport,
    pub selection: Option<(usize, usize)>,
}

#[derive(Default)]
pub struct Renderer {
    pub list: DrawList,
    pub atlas: Atlas,
    glyphs: HashMap<GlyphKey, Option<Slot>>,
    overflow: bool,
}

/// Resolves a font id, falling back to the default font, then any font.
pub fn resolve_font(fonts: &[Option<Font>], id: u32) -> Option<(u32, &Font)> {
    let get = |i: u32| fonts.get(i as usize).and_then(|f| f.as_ref()).map(|f| (i, f));
    get(id).or_else(|| get(DEFAULT_FONT)).or_else(|| fonts.iter().enumerate().find_map(|(i, f)| f.as_ref().map(|f| (i as u32, f))))
}

/// Device-space AABB of a local rectangle under `xf`.
fn device_bounds(xf: &Affine, x0: f64, y0: f64, x1: f64, y1: f64) -> (f64, f64, f64, f64) {
    let pts = [xf.apply(x0, y0), xf.apply(x1, y0), xf.apply(x1, y1), xf.apply(x0, y1)];
    pts.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |b, p| (b.0.min(p.0), b.1.min(p.1), b.2.max(p.0), b.3.max(p.1)))
}

fn unit(v: (f64, f64)) -> (f64, f64) {
    let l = v.0.hypot(v.1);
    if l > 0.0 { (v.0 / l, v.1 / l) } else { (1.0, 0.0) }
}

struct TextSpec {
    font_id: u32,
    size_pt: f64,
    color: [u8; 3],
    align: Align,
    valign: VAlign,
    line_height: f64,
    margin: f64,
    /// Use the placeholder label instead of `text`.
    label: bool,
}

fn text_spec(el: &Element) -> Option<TextSpec> {
    match el.kind {
        Kind::Text if !el.text.is_empty() => Some(TextSpec {
            font_id: el.font_id,
            size_pt: el.size_pt.unwrap_or(18.0),
            color: el.color.unwrap_or([0, 0, 0]),
            align: el.align,
            valign: el.valign,
            line_height: el.line_height,
            margin: el.margin,
            label: false,
        }),
        Kind::Placeholder if !el.label.is_empty() => Some(TextSpec {
            font_id: DEFAULT_FONT,
            size_pt: el.size_pt.unwrap_or(14.0),
            color: el.color.unwrap_or(PLACEHOLDER_INK),
            align: Align::Center,
            valign: VAlign::Middle,
            line_height: 1.0,
            margin: el.margin,
            label: true,
        }),
        _ => None,
    }
}

impl Renderer {
    /// Builds the draw list; returns the number of batches.
    pub fn frame(&mut self, mut scene: Option<&mut Scene>, inp: &FrameInput) -> u32 {
        for attempt in 0..2 {
            self.list.clear();
            self.overflow = false;
            self.paint(scene.as_deref_mut(), inp);
            if !self.overflow || attempt == 1 {
                break;
            }
            // Atlas full: start over with an empty atlas, once.
            self.atlas.reset();
            self.glyphs.clear();
        }
        self.normalize_atlas_uvs();
        self.list.batch_count() as u32
    }

    /// Glyph UVs are emitted in atlas pixels (the atlas may grow mid-frame);
    /// normalize them with the final atlas size.
    fn normalize_atlas_uvs(&mut self) {
        let (iw, ih) = (1.0 / self.atlas.w as f32, 1.0 / self.atlas.h as f32);
        for b in self.list.batches.as_chunks::<3>().0 {
            if b[0] != TEX_ATLAS {
                continue;
            }
            let (first, count) = (b[1] as usize, b[2] as usize);
            for v in first..first + count {
                let o = v * FLOATS_PER_VERTEX;
                if let Some(uv) = self.list.verts.get_mut(o + 2..o + 4) {
                    uv[0] *= iw;
                    uv[1] *= ih;
                }
            }
        }
    }

    pub fn clear_glyph_cache(&mut self) {
        self.glyphs.clear();
        self.atlas.reset();
    }

    fn paint(&mut self, scene: Option<&mut Scene>, inp: &FrameInput) {
        let view = inp.view;
        let (dw, dh) = view.device_size();
        let bg = premul(WORLD_BG, 1.0);
        self.list.quad(TEX_SOLID, [Vtx::solid((0.0, 0.0), bg), Vtx::solid((dw, 0.0), bg), Vtx::solid((dw, dh), bg), Vtx::solid((0.0, dh), bg)]);
        let Some(scene) = scene else { return };

        let w2d = view.world_to_device();
        let ds = view.device_scale();
        let slide_css_h = scene.slide_h * view.scale;
        let text_bars = slide_css_h < LOD_TEXT_PX;
        let skip_elements = slide_css_h < LOD_ELEMENTS_PX;
        let (sw, sh) = (scene.slide_w, scene.slide_h);
        let shadow = (sh * ds * 0.04).clamp(2.0, 32.0 * view.dpr);

        for si in 0..scene.slides.len() {
            let (ox, oy) = scene.slide_origin(si);
            let slide_to_dev = Affine::translate(ox, oy).then(&w2d);
            let (x0, y0) = slide_to_dev.apply(0.0, 0.0);
            let (x1, y1) = slide_to_dev.apply(sw, sh);
            let m = shadow * 2.0;
            let slide_visible = x1 + m >= 0.0 && x0 - m <= dw && y1 + m >= 0.0 && y0 - m <= dh;
            let slide = &mut scene.slides[si];
            if slide_visible {
                let off = shadow * 0.3;
                let sh_rect = [(x0, y0 + off), (x1, y0 + off), (x1, y1 + off), (x0, y1 + off)];
                self.list.fill_convex(TEX_SOLID, &sh_rect, [0.0, 0.0, 0.0, 0.45], shadow, None);
                let rect = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)];
                self.list.fill_convex(TEX_SOLID, &rect, premul(slide.background, 1.0), 1.0, None);
            }
            if skip_elements {
                continue;
            }
            // Elements may overhang the slide, so they are culled individually.
            for k in 0..slide.order.len() {
                let ei = slide.order[k];
                if let Some(el) = slide.elements.get_mut(ei) {
                    self.paint_element(el, &slide_to_dev, inp, text_bars);
                }
            }
        }

        if let Some((si, ei)) = inp.selection
            && let Some(el) = scene.slides.get(si).and_then(|s| s.elements.get(ei)) {
                let (ox, oy) = scene.slide_origin(si);
                let xf = el.frame.local_to_slide().then(&Affine::translate(ox, oy)).then(&w2d);
                self.paint_selection(el, &xf, view.dpr);
            }
    }

    fn paint_selection(&mut self, el: &Element, xf: &Affine, dpr: f64) {
        let accent = premul(ACCENT, 1.0);
        let (w, h) = (el.frame.w, el.frame.h);
        let outline: Vec<(f64, f64)> = rect_poly(w, h).iter().map(|&(x, y)| xf.apply(x, y)).collect();
        if prepare(&outline).is_some() {
            self.list.stroke_convex(&outline, 1.5 * dpr, accent, 1.0);
        } else {
            // Degenerate frame (e.g. a horizontal line): draw the diagonal.
            self.list.line_seg(xf.apply(0.0, 0.0), xf.apply(w, h), 1.5 * dpr, accent);
        }
        let u = unit(xf.apply_vec(1.0, 0.0));
        let v = unit(xf.apply_vec(0.0, 1.0));
        let s = 4.0 * dpr;
        for (hx, hy) in handle_points(w, h) {
            let c = xf.apply(hx, hy);
            let p = |a: f64, b: f64| (c.0 + u.0 * a + v.0 * b, c.1 + u.1 * a + v.1 * b);
            let sq = [p(-s, -s), p(s, -s), p(s, s), p(-s, s)];
            self.list.fill_convex(TEX_SOLID, &sq, [1.0; 4], 1.0, None);
            self.list.stroke_convex(&sq, 1.5 * dpr, accent, 1.0);
        }
    }

    fn paint_element(&mut self, el: &mut Element, slide_to_dev: &Affine, inp: &FrameInput, text_bars: bool) {
        if el.opacity <= 0.0 {
            return;
        }
        let view = inp.view;
        let (dw, dh) = view.device_size();
        let ds = view.device_scale();
        let xf = el.frame.local_to_slide().then(slide_to_dev);
        let (w, h) = (el.frame.w, el.frame.h);

        // Vertical extent may grow with overflowing text.
        let (mut top, mut bottom) = (0.0f64.min(h), 0.0f64.max(h));
        let spec = text_spec(el);
        if let Some(spec) = &spec
            && let Some((y0, height)) = ensure_layout(el, spec, inp.fonts) {
                top = top.min(y0);
                bottom = bottom.max(y0 + height);
            }
        let pad = el.stroke_width * ds * 0.5 + 2.0;
        let b = device_bounds(&xf, 0.0f64.min(w), top, 0.0f64.max(w), bottom);
        if b.2 + pad < 0.0 || b.0 - pad > dw || b.3 + pad < 0.0 || b.1 - pad > dh {
            return;
        }

        let opacity = el.opacity;
        let min_side = w.abs().min(h.abs());
        let to_dev = |pts: Vec<(f64, f64)>| -> Vec<(f64, f64)> { pts.into_iter().map(|(x, y)| xf.apply(x, y)).collect() };
        match el.kind {
            Kind::Rect | Kind::RoundRect | Kind::Ellipse | Kind::CutRect => {
                let local = match el.kind {
                    Kind::Rect => rect_poly(w, h),
                    Kind::RoundRect => round_rect_poly(w, h, el.corner_radius.unwrap_or(0.15) * min_side, ds),
                    Kind::Ellipse => ellipse_poly(w, h, ds),
                    _ => cut_rect_poly(w, h, el.corner_radius.unwrap_or(0.15) * min_side),
                };
                let poly = to_dev(local);
                if let Some(fill) = el.fill {
                    self.list.fill_convex(TEX_SOLID, &poly, premul(fill, el.fill_alpha * opacity), 1.0, None);
                }
                if let Some(stroke) = el.stroke
                    && el.stroke_width > 0.0 {
                        self.list.stroke_convex(&poly, el.stroke_width * ds, premul(stroke, opacity), 1.0);
                    }
            }
            Kind::Line => {
                let rgb = el.stroke.or(el.fill).unwrap_or([0, 0, 0]);
                let width = if el.stroke_width > 0.0 { el.stroke_width } else { EMU_PER_PT };
                self.list.line_seg(xf.apply(0.0, 0.0), xf.apply(w, h), width * ds, premul(rgb, opacity));
            }
            Kind::Text => {
                if let Some(fill) = el.fill {
                    self.list.fill_convex(TEX_SOLID, &to_dev(rect_poly(w, h)), premul(fill, el.fill_alpha * opacity), 1.0, None);
                }
                if let Some(spec) = &spec {
                    self.paint_text(el, spec, &xf, inp, text_bars);
                }
                if let (Some(stroke), true) = (el.stroke, el.stroke_width > 0.0) {
                    self.list.stroke_convex(&to_dev(rect_poly(w, h)), el.stroke_width * ds, premul(stroke, opacity), 1.0);
                }
            }
            Kind::Image => self.paint_image(el, &xf, inp, ds),
            Kind::Placeholder => {
                let fill = match el.fill {
                    Some(f) => premul(f, el.fill_alpha * opacity),
                    None => premul(PLACEHOLDER_INK, 0.08 * opacity),
                };
                let poly = to_dev(rect_poly(w, h));
                self.list.fill_convex(TEX_SOLID, &poly, fill, 1.0, None);
                let ink = premul(el.stroke.unwrap_or(PLACEHOLDER_INK), opacity);
                let width = if el.stroke_width > 0.0 { (el.stroke_width * ds).max(1.0) } else { 1.5 * view.dpr };
                self.dashed_outline(&poly, width, ink, view.dpr);
                if let Some(spec) = &spec {
                    self.paint_text(el, spec, &xf, inp, text_bars);
                }
            }
        }
    }

    fn dashed_outline(&mut self, poly: &[(f64, f64)], width: f64, color: Rgba, dpr: f64) {
        let n = poly.len();
        let perimeter: f64 = (0..n).map(|i| (poly[(i + 1) % n].0 - poly[i].0).hypot(poly[(i + 1) % n].1 - poly[i].1)).sum();
        // Bounded dash count keeps extreme zoom levels cheap.
        let unit_len = (10.0 * dpr).max(perimeter / 600.0);
        let (dash, period) = (unit_len * 0.6, unit_len);
        for i in 0..n {
            let (a, b) = (poly[i], poly[(i + 1) % n]);
            let len = (b.0 - a.0).hypot(b.1 - a.1);
            if len <= 0.0 {
                continue;
            }
            let (ux, uy) = ((b.0 - a.0) / len, (b.1 - a.1) / len);
            let mut t = 0.0;
            while t < len {
                let e = (t + dash).min(len);
                self.list.line_seg((a.0 + ux * t, a.1 + uy * t), (a.0 + ux * e, a.1 + uy * e), width, color);
                t += period;
            }
        }
    }

    fn paint_image(&mut self, el: &Element, xf: &Affine, inp: &FrameInput, ds: f64) {
        let (w, h) = (el.frame.w, el.frame.h);
        let radius_frac = el.corner_radius.unwrap_or(0.0).clamp(0.0, 0.5);
        let dims = el.texture_id.and_then(|t| inp.images.get(&t).map(|d| (t, *d)));
        let Some((tid, (iw, ih))) = dims.filter(|(_, (iw, ih))| *iw > 0 && *ih > 0) else {
            // Image not registered yet: neutral box.
            let poly: Vec<_> = round_rect_poly(w, h, radius_frac * w.abs().min(h.abs()), ds).into_iter().map(|(x, y)| xf.apply(x, y)).collect();
            let rgb = el.fill.unwrap_or(IMAGE_PENDING);
            self.list.fill_convex(TEX_SOLID, &poly, premul(rgb, el.opacity), 1.0, None);
            return;
        };
        let (iw, ih) = (iw as f64, ih as f64);
        // Local rectangle to draw and the UV rectangle mapped onto it.
        let (rx, ry, rw, rh, u0, v0, u1, v1) = match el.fit {
            Fit::Cover => {
                let s = (w / iw).max(h / ih);
                let (vw, vh) = (w / s / iw, h / s / ih);
                (0.0, 0.0, w, h, (1.0 - vw) * 0.5, (1.0 - vh) * 0.5, (1.0 + vw) * 0.5, (1.0 + vh) * 0.5)
            }
            Fit::Contain => {
                let s = (w / iw).min(h / ih);
                let (cw, ch) = (iw * s, ih * s);
                ((w - cw) * 0.5, (h - ch) * 0.5, cw, ch, 0.0, 0.0, 1.0, 1.0)
            }
        };
        if !(rw.abs() > 0.0 && rh.abs() > 0.0) {
            return;
        }
        let r = radius_frac * rw.abs().min(rh.abs());
        let poly: Vec<_> = round_rect_poly(rw, rh, r, ds).into_iter().map(|(x, y)| xf.apply(rx + x, ry + y)).collect();
        let Some(inv) = xf.invert() else { return };
        let uv = move |x: f64, y: f64| {
            let (lx, ly) = inv.apply(x, y);
            (u0 + (lx - rx) / rw * (u1 - u0), v0 + (ly - ry) / rh * (v1 - v0))
        };
        let o = el.opacity as f32;
        self.list.fill_convex(TEX_IMAGE_BASE + tid, &poly, [o, o, o, o], 1.0, Some(&uv));
    }

    fn paint_text(&mut self, el: &Element, spec: &TextSpec, xf: &Affine, inp: &FrameInput, text_bars: bool) {
        let Some(cache) = &el.layout else { return };
        let Some((_, font)) = resolve_font(inp.fonts, cache.font) else { return };
        let lay = &cache.layout;
        let (dw, dh) = inp.view.device_size();
        let ds = inp.view.device_scale();
        let inner_w = (el.frame.w - 2.0 * spec.margin).max(0.0);
        let y0 = text_top(el.frame.h, spec, lay.height);
        let color = premul(spec.color, el.opacity);
        let bar = premul(LOD_BAR, 0.6 * el.opacity);
        let px_em = lay.em * ds;
        for (i, line) in lay.lines.iter().enumerate() {
            if line.glyphs.is_empty() {
                continue;
            }
            let lx = spec.margin + lay.line_offset(line, spec.align, inner_w);
            let line_top = y0 + i as f64 * lay.line_height;
            let b = device_bounds(xf, lx, line_top, lx + line.width, line_top + lay.line_height);
            if b.2 < 0.0 || b.0 > dw || b.3 < 0.0 || b.1 > dh {
                continue;
            }
            let base = line_top + lay.baseline;
            if text_bars || px_em < 1.0 {
                let (t, bt) = (base - lay.em * 0.55, base - lay.em * 0.05);
                let quad = [xf.apply(lx, t), xf.apply(lx + line.width, t), xf.apply(lx + line.width, bt), xf.apply(lx, bt)];
                self.list.fill_convex(TEX_SOLID, &quad, bar, 1.0, None);
                continue;
            }
            for g in &line.glyphs {
                self.glyph(cache.font, font, g.gid, px_em, xf, lx + g.x, base, color);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn glyph(&mut self, fid: u32, font: &Font, gid: u16, px_em: f64, xf: &Affine, x: f64, y: f64, color: Rgba) {
        let half = (px_em * 2.0).round().max(1.0);
        let (key_half, k) = if half > MAX_GLYPH_EM_PX * 2.0 { ((MAX_GLYPH_EM_PX * 2.0) as u32, px_em / MAX_GLYPH_EM_PX) } else { (half as u32, 1.0) };
        let Some(slot) = self.glyph_slot(fid, font, gid, key_half) else { return };
        let (mut ox, mut oy) = xf.apply(x, y);
        let u = unit(xf.apply_vec(1.0, 0.0));
        let v = unit(xf.apply_vec(0.0, 1.0));
        if xf.is_axis_aligned() && xf.a > 0.0 && xf.d > 0.0 {
            // Unrotated text: snap the pen to whole pixels for crisp glyphs.
            ox = ox.round();
            oy = oy.round();
        }
        let (l, t) = (slot.left as f64 * k, -(slot.top as f64) * k);
        let (gw, gh) = (slot.w as f64 * k, slot.h as f64 * k);
        let p = |a: f64, b: f64| (ox + u.0 * a + v.0 * b, oy + u.1 * a + v.1 * b);
        let (sx, sy) = (slot.x as f64, slot.y as f64);
        let (ex, ey) = (sx + slot.w as f64, sy + slot.h as f64);
        let mk = |q: (f64, f64), u: f64, v: f64| Vtx { x: q.0, y: q.1, u, v, c: color };
        self.list.quad(
            TEX_ATLAS,
            [mk(p(l, t), sx, sy), mk(p(l + gw, t), ex, sy), mk(p(l + gw, t + gh), ex, ey), mk(p(l, t + gh), sx, ey)],
        );
    }

    fn glyph_slot(&mut self, fid: u32, font: &Font, gid: u16, half_px: u32) -> Option<Slot> {
        let key = (fid, gid, half_px);
        if let Some(s) = self.glyphs.get(&key) {
            return *s;
        }
        let scale = half_px as f32 * 0.5 / font.units_per_em as f32;
        let Some(bmp) = rasterize_outline(&font.outline(gid), scale) else {
            self.glyphs.insert(key, None);
            return None;
        };
        let Some((x, y)) = self.atlas.alloc(bmp.w as u32, bmp.h as u32) else {
            self.overflow = true;
            return None;
        };
        self.atlas.blit(x, y, &bmp);
        let slot = Slot { x, y, w: bmp.w as u32, h: bmp.h as u32, left: bmp.left, top: bmp.top };
        self.glyphs.insert(key, Some(slot));
        Some(slot)
    }
}

/// Top of the text block inside the element (local EMU) for its valign.
fn text_top(frame_h: f64, spec: &TextSpec, text_h: f64) -> f64 {
    let inner_h = frame_h - 2.0 * spec.margin;
    spec.margin
        + match spec.valign {
            VAlign::Top => 0.0,
            VAlign::Middle => (inner_h - text_h) * 0.5,
            VAlign::Bottom => inner_h - text_h,
        }
}

/// Makes sure `el.layout` matches the current width and font; returns the
/// text block's top and height in element-local EMU.
fn ensure_layout(el: &mut Element, spec: &TextSpec, fonts: &[Option<Font>]) -> Option<(f64, f64)> {
    let (fid, font) = resolve_font(fonts, spec.font_id)?;
    let wrap = (el.frame.w - 2.0 * spec.margin).max(0.0);
    let valid = el.layout.as_ref().is_some_and(|c| c.font == fid && c.wrap == wrap);
    if !valid {
        let text = if spec.label { &el.label } else { &el.text };
        // A zero wrap width would disable wrapping; use a tiny width instead.
        let lay = layout(font, spec.size_pt * EMU_PER_PT, wrap.max(1.0), text, spec.line_height, spec.align);
        el.layout = Some(LayoutCache { wrap, font: fid, layout: lay });
    }
    let h = el.layout.as_ref()?.layout.height;
    Some((text_top(el.frame.h, spec, h), h))
}
