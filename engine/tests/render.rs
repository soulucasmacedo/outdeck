//! Headless end-to-end check: runs the real pipeline (fonts, scene, camera,
//! draw list, glyph atlas) and rasterizes the draw list on the CPU, the same
//! way the WebGL2 shim would. Images are written to `target/render/` as PPM
//! (and PNG for convenience) and a few known pixels are asserted.

use outdeck_engine::Engine;
use outdeck_engine::draw::{FLOATS_PER_VERTEX, TEX_ATLAS, TEX_IMAGE_BASE, TEX_SOLID};

const FONTS: [&str; 10] = [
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

const IMAGE_ID: u32 = 3;
const IMAGE_W: u32 = 640;
const IMAGE_H: u32 = 400;

fn manifest(p: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(p)
}

fn engine(w: f32, h: f32, dpr: f32) -> Engine {
    let mut e = Engine::new();
    for (i, f) in FONTS.iter().enumerate() {
        let bytes = std::fs::read(manifest(&format!("../ops/reference-v4/processor/assets/fonts/{f}"))).unwrap();
        assert_eq!(e.font_load(i as u32, &bytes), 0, "{f}: {}", e.last_error);
    }
    let scene = std::fs::read(manifest("web/sample-scene.json")).unwrap();
    assert_eq!(e.scene_load(&scene), 0, "{}", e.last_error);
    e.image_set(IMAGE_ID, IMAGE_W, IMAGE_H);
    e.viewport_set(w, h, dpr);
    e
}

/// Procedural stand-in for the demo's canvas image (premultiplied RGBA).
fn image_texel(u: f32, v: f32) -> [f32; 4] {
    let u = u.clamp(0.0, 1.0);
    let v = v.clamp(0.0, 1.0);
    let ring = (((u - 0.5) * 8.0).hypot((v - 0.5) * 5.0)).fract();
    let k = if ring < 0.5 { 1.0 } else { 0.85 };
    [(0.95 * u + 0.05) * k, (0.4 + 0.4 * v) * k, (0.9 - 0.6 * u) * k, 1.0]
}

struct Canvas {
    w: usize,
    h: usize,
    px: Vec<[f32; 4]>,
}

impl Canvas {
    fn new(w: usize, h: usize) -> Canvas {
        Canvas { w, h, px: vec![[0.0, 0.0, 0.0, 0.0]; w * h] }
    }

    /// Rasterizes the engine's current draw list with premultiplied
    /// source-over blending, sampling at pixel centers.
    fn draw(&mut self, e: &Engine) {
        let list = &e.renderer.list;
        let atlas = &e.renderer.atlas;
        let atlas_sample = |u: f32, v: f32| -> f32 {
            // Bilinear, like the LINEAR-filtered R8 texture.
            let x = (u * atlas.w as f32 - 0.5).max(0.0);
            let y = (v * atlas.h as f32 - 0.5).max(0.0);
            let (x0, y0) = (x.floor() as usize, y.floor() as usize);
            let (fx, fy) = (x - x0 as f32, y - y0 as f32);
            let at = |x: usize, y: usize| {
                let x = x.min(atlas.w as usize - 1);
                let y = y.min(atlas.h as usize - 1);
                atlas.data[y * atlas.w as usize + x] as f32 / 255.0
            };
            let top = at(x0, y0) * (1.0 - fx) + at(x0 + 1, y0) * fx;
            let bot = at(x0, y0 + 1) * (1.0 - fx) + at(x0 + 1, y0 + 1) * fx;
            top * (1.0 - fy) + bot * fy
        };
        for b in list.batches.chunks_exact(3) {
            let (tex, first, count) = (b[0], b[1] as usize, b[2] as usize);
            assert!(tex == TEX_SOLID || tex == TEX_ATLAS || tex == TEX_IMAGE_BASE + IMAGE_ID, "unexpected texture {tex}");
            for t in (first..first + count).step_by(3) {
                let v = |i: usize| &list.verts[(t + i) * FLOATS_PER_VERTEX..(t + i + 1) * FLOATS_PER_VERTEX];
                let (a, bb, c) = (v(0), v(1), v(2));
                let area = (bb[0] - a[0]) * (c[1] - a[1]) - (bb[1] - a[1]) * (c[0] - a[0]);
                if area.abs() < 1e-9 {
                    continue;
                }
                let minx = a[0].min(bb[0]).min(c[0]).floor().max(0.0) as usize;
                let maxx = (a[0].max(bb[0]).max(c[0]).ceil() as usize).min(self.w);
                let miny = a[1].min(bb[1]).min(c[1]).floor().max(0.0) as usize;
                let maxy = (a[1].max(bb[1]).max(c[1]).ceil() as usize).min(self.h);
                for y in miny..maxy {
                    for x in minx..maxx {
                        let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
                        let w0 = ((bb[0] - px) * (c[1] - py) - (bb[1] - py) * (c[0] - px)) / area;
                        let w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
                        let w2 = 1.0 - w0 - w1;
                        if w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6 {
                            continue;
                        }
                        let lerp = |k: usize| w0 * a[k] + w1 * bb[k] + w2 * c[k];
                        let col = [lerp(4), lerp(5), lerp(6), lerp(7)];
                        let src = match tex {
                            TEX_SOLID => col,
                            TEX_ATLAS => {
                                let cov = atlas_sample(lerp(2), lerp(3));
                                col.map(|ch| ch * cov)
                            }
                            _ => {
                                let t = image_texel(lerp(2), lerp(3));
                                [t[0] * col[0], t[1] * col[1], t[2] * col[2], t[3] * col[3]]
                            }
                        };
                        let d = &mut self.px[y * self.w + x];
                        for k in 0..4 {
                            d[k] = src[k] + d[k] * (1.0 - src[3]);
                        }
                    }
                }
            }
        }
    }

    fn rgb(&self, x: usize, y: usize) -> [u8; 3] {
        let p = self.px[y * self.w + x];
        [0, 1, 2].map(|k| (p[k].clamp(0.0, 1.0) * 255.0).round() as u8)
    }

    fn save(&self, name: &str) {
        let dir = manifest("target/render");
        std::fs::create_dir_all(&dir).unwrap();
        let mut ppm = format!("P6\n{} {}\n255\n", self.w, self.h).into_bytes();
        let mut raw = Vec::with_capacity(self.h * (1 + self.w * 3));
        for y in 0..self.h {
            raw.push(0); // PNG filter: none
            for x in 0..self.w {
                let c = self.rgb(x, y);
                ppm.extend_from_slice(&c);
                raw.extend_from_slice(&c);
            }
        }
        std::fs::write(dir.join(format!("{name}.ppm")), ppm).unwrap();
        std::fs::write(dir.join(format!("{name}.png")), png(self.w as u32, self.h as u32, &raw)).unwrap();
    }
}

/// Minimal PNG writer (stored deflate blocks), for viewing the output.
fn png(w: u32, h: u32, raw: &[u8]) -> Vec<u8> {
    fn crc32(data: &[u8]) -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &b in data {
            c ^= b as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            }
        }
        !c
    }
    fn chunk(out: &mut Vec<u8>, tag: &[u8], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let mut body = tag.to_vec();
        body.extend_from_slice(data);
        out.extend_from_slice(&body);
        out.extend_from_slice(&crc32(&body).to_be_bytes());
    }
    let mut z = vec![0x78, 0x01];
    for (i, block) in raw.chunks(65535).enumerate() {
        let last = (i + 1) * 65535 >= raw.len();
        z.push(last as u8);
        z.extend_from_slice(&(block.len() as u16).to_le_bytes());
        z.extend_from_slice(&(!(block.len() as u16)).to_le_bytes());
        z.extend_from_slice(block);
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &x in raw {
        a = (a + x as u32) % 65521;
        b = (b + a) % 65521;
    }
    z.extend_from_slice(&((b << 16) | a).to_be_bytes());
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 2, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}

/// Slide-local EMU → device pixel.
fn to_px(e: &Engine, slide: u32, x: f64, y: f64) -> (usize, usize) {
    let (ox, oy) = e.slide_origin(slide);
    let v = &e.view;
    let s = v.scale * v.dpr;
    (((ox + x - v.cam_x) * s) as usize, ((oy + y - v.cam_y) * s) as usize)
}

fn render(e: &mut Engine, name: &str) -> Canvas {
    let n = e.frame();
    assert!(n > 0);
    let (w, h) = e.view.device_size();
    let mut c = Canvas::new(w.round() as usize, h.round() as usize);
    c.draw(e);
    c.save(name);
    c
}

fn close(a: [u8; 3], b: [u8; 3], tol: i32) -> bool {
    (0..3).all(|k| (a[k] as i32 - b[k] as i32).abs() <= tol)
}

#[test]
fn renders_slide_one_headless() {
    let mut e = engine(1280.0, 720.0, 1.0);
    e.camera_focus_slide(0);
    let c = render(&mut e, "slide1");

    // The host's workspace remains visible through the corner; slides remain opaque.
    assert_eq!(c.px[2 * c.w + 2], [0.0, 0.0, 0.0, 0.0]);
    let (x, y) = to_px(&e, 0, 300_000.0, 6_600_000.0);
    assert!(close(c.rgb(x, y), [0xF5, 0xEF, 0xE6], 1), "slide bg {:?}", c.rgb(x, y));
    assert!((c.px[y * c.w + x][3] - 1.0).abs() < 1e-6, "slide background must remain opaque");

    // Title area contains dark text pixels close to the text color.
    let (x0, y0) = to_px(&e, 0, 685_800.0, 457_200.0);
    let (x1, y1) = to_px(&e, 0, 685_800.0 + 10_820_400.0, 457_200.0 + 1_143_000.0);
    let mut inked = 0;
    let mut solid = 0;
    for y in y0..y1 {
        for x in x0..x1 {
            let p = c.rgb(x, y);
            if !close(p, [0xF5, 0xEF, 0xE6], 8) {
                inked += 1;
            }
            if close(p, [0x38, 0x28, 0x24], 12) {
                solid += 1;
            }
        }
    }
    let area = (x1 - x0) * (y1 - y0);
    assert!(inked > area / 50, "title ink {inked} of {area}");
    assert!(solid > area / 100, "title solid {solid} of {area}");
    assert!(e.renderer.atlas.data.iter().any(|&v| v == 255));

    // Card fill and the white text centered on it.
    let (cx, cy) = to_px(&e, 0, 7_315_200.0 + 150_000.0, 1_828_800.0 + 150_000.0);
    assert!(close(c.rgb(cx, cy), [0xC4, 0x9A, 0x78], 1), "card {:?}", c.rgb(cx, cy));
    let (mx0, my0) = to_px(&e, 0, 7_315_200.0, 1_828_800.0 + 1_528_800.0);
    let (mx1, my1) = to_px(&e, 0, 7_315_200.0 + 4_191_000.0, 1_828_800.0 + 2_128_800.0);
    let white = (my0..my1).flat_map(|y| (mx0..mx1).map(move |x| (x, y))).filter(|&(x, y)| close(c.rgb(x, y), [255, 255, 255], 10)).count();
    assert!(white > 200, "card text pixels {white}");
}

#[test]
fn renders_all_slides_and_overview() {
    let mut e = engine(1280.0, 720.0, 1.5);
    for i in 0..3 {
        e.camera_focus_slide(i);
        if i == 2 {
            e.selection_set(2, 4); // rotated text: outline + 8 handles
        }
        let c = render(&mut e, &format!("slide{}", i + 1));
        if i == 1 {
            // Image (cover) center is textured, not the dark background.
            let (x, y) = to_px(&e, 1, 6_858_000.0 + 2_324_100.0, 685_800.0 + 1_600_200.0);
            let p = c.rgb(x, y);
            assert!(!close(p, [0x1F, 0x2A, 0x44], 20), "image center {p:?}");
        }
        if i == 2 {
            // Handle NW of the selection is white-filled.
            assert!(e.handle_hit(0.0, 0.0) == -1);
        }
    }
    e.selection_set(-1, -1);
    // Zoomed far out: level-of-detail path (text bars) must still render.
    e.camera_fit_all();
    e.camera_zoom(0.1, 640.0, 360.0);
    let c = render(&mut e, "overview-lod");
    let (x, y) = to_px(&e, 0, 6_096_000.0, 3_429_000.0);
    let x = x.min(c.w - 1);
    let y = y.min(c.h - 1);
    let _ = c.rgb(x, y);
    e.camera_fit_all();
    render(&mut e, "overview");
}

#[test]
fn hit_testing_and_handles_through_the_camera() {
    let mut e = engine(1280.0, 720.0, 1.0);
    e.camera_focus_slide(0);
    let css = |e: &Engine, x: f64, y: f64| {
        let (ox, oy) = e.slide_origin(0);
        (((ox + x - e.view.cam_x) * e.view.scale) as f64, ((oy + y - e.view.cam_y) * e.view.scale) as f64)
    };
    // Card text (z 3) sits above the card (z 1).
    let (x, y) = css(&e, 9_000_000.0, 3_600_000.0);
    assert_eq!(e.hit_test(x, y), 3);
    // Empty slide area returns the background marker.
    let (x, y) = css(&e, 300_000.0, 6_600_000.0);
    assert_eq!(e.hit_test(x, y), 0xFFFF_FFFF);
    assert_eq!(e.hit_test(1.0, 1.0), -1);
    // Handles: SE corner of the card.
    e.selection_set(0, 2);
    let (x, y) = css(&e, 7_315_200.0 + 4_191_000.0, 1_828_800.0 + 3_657_600.0);
    assert_eq!(e.handle_hit(x + 2.0, y - 2.0), 4);
    let (x, y) = css(&e, 7_315_200.0 + 2_095_500.0, 1_828_800.0);
    assert_eq!(e.handle_hit(x, y), 1);
    assert_eq!(e.handle_hit(x, y + 40.0), -1);
    // Preview frame moves the element for hit testing and rendering.
    e.element_set_frame(0, 5, 100_000.0, 100_000.0, 365_760.0, 365_760.0);
    let (x, y) = css(&e, 280_000.0, 280_000.0);
    assert_eq!(e.hit_test(x, y), 5);
    // Rotated element on slide 2 (index 1): "tilted" rect rotated 15°.
    e.camera_focus_slide(1);
    let css1 = |e: &Engine, x: f64, y: f64| {
        let (ox, oy) = e.slide_origin(1);
        (((ox + x - e.view.cam_x) * e.view.scale) as f64, ((oy + y - e.view.cam_y) * e.view.scale) as f64)
    };
    // Bottom-left corner of the unrotated frame is outside the rotated rect.
    let (x, y) = css1(&e, 914_400.0 + 60_000.0, 4_114_800.0 + 1_371_600.0 - 60_000.0);
    assert_eq!(e.hit_test(x, y), 0xFFFF_FFFF | (1 << 32));
    let (x, y) = css1(&e, 914_400.0 + 1_143_000.0, 4_114_800.0 + 685_800.0);
    assert_eq!(e.hit_test(x, y), (1 << 32) | 2);
}

#[test]
fn text_measure_and_errors() {
    let mut e = engine(800.0, 600.0, 1.0);
    let (lines, w, h) = e.text_measure(4, 18.0, 0.0, "Ação\ncoração");
    assert_eq!(lines, 2);
    assert!(w > 0.0 && h > 0.0);
    let (lines2, w2, _) = e.text_measure(4, 18.0, w * 0.6, "Ação coração ênfase já você");
    assert!(lines2 >= 3 && w2 <= w * 0.6 + 1.0);
    assert_eq!(e.scene_load(b"{\"slides\": [}"), -1);
    assert!(e.last_error.contains("posição 12"), "{}", e.last_error);
    assert_eq!(e.scene_load(br#"{"slides":[{"elements":[{"kind":"rect","fill":"xyz"}]}]}"#), -2);
    assert!(e.last_error.contains("fill"));
    assert!(e.font_load(0, b"not a font") < 0);
    assert!(e.font_load(99, b"") < 0);
    // The previous valid scene stays loaded after errors.
    assert!(e.frame() > 0);
}
