//! Scene model, JSON decoding and hit testing.

use crate::geom::{Frame, dist_to_segment, parse_hex};
use crate::json::Value;
use crate::text::{Align, TextLayout, VAlign};

/// Gap between slides as a fraction of the slide width.
pub const SLIDE_GAP: f64 = 0.1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Rect,
    RoundRect,
    Ellipse,
    Line,
    CutRect,
    Text,
    Image,
    Placeholder,
}

impl Kind {
    fn parse(s: &str) -> Option<Kind> {
        Some(match s {
            "rect" => Kind::Rect,
            "round_rect" => Kind::RoundRect,
            "ellipse" => Kind::Ellipse,
            "line" => Kind::Line,
            "cut_rect" => Kind::CutRect,
            "text" => Kind::Text,
            "image" => Kind::Image,
            "placeholder" => Kind::Placeholder,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fit {
    Cover,
    Contain,
}

#[derive(Debug, Clone)]
pub struct Element {
    pub id: String,
    pub kind: Kind,
    pub frame: Frame,
    pub opacity: f64,
    pub z: f64,
    pub fill: Option<[u8; 3]>,
    pub fill_alpha: f64,
    pub stroke: Option<[u8; 3]>,
    /// EMU.
    pub stroke_width: f64,
    pub corner_radius: Option<f64>,
    pub text: String,
    pub font_id: u32,
    pub size_pt: Option<f64>,
    pub color: Option<[u8; 3]>,
    pub align: Align,
    pub valign: VAlign,
    pub line_height: f64,
    /// EMU.
    pub margin: f64,
    pub texture_id: Option<u32>,
    pub fit: Fit,
    pub label: String,
    /// Cached text layout (invalidated on width or font changes).
    pub layout: Option<LayoutCache>,
}

/// Text layout memoized per element, keyed by wrap width and resolved font.
#[derive(Debug, Clone)]
pub struct LayoutCache {
    pub wrap: f64,
    pub font: u32,
    pub layout: TextLayout,
}

#[derive(Debug, Clone)]
pub struct Slide {
    pub id: String,
    pub background: [u8; 3],
    pub elements: Vec<Element>,
    /// Element indices in paint order (stable by `z`).
    pub order: Vec<usize>,
}

#[derive(Debug, Clone)]
pub struct Scene {
    pub slide_w: f64,
    pub slide_h: f64,
    pub slides: Vec<Slide>,
}

/// Small helper that tracks the JSON path for error messages.
struct Ctx<'a> {
    v: &'a Value,
    path: String,
}

impl<'a> Ctx<'a> {
    fn err(&self, key: &str, what: &str) -> String {
        format!("{}.{}: {}", self.path, key, what)
    }

    /// Present and non-null value for `key`.
    fn opt(&self, key: &str) -> Option<&'a Value> {
        self.v.get(key).filter(|v| !v.is_null())
    }

    fn num(&self, key: &str, default: f64) -> Result<f64, String> {
        match self.opt(key) {
            None => Ok(default),
            Some(v) => match v.as_f64() {
                Some(n) if n.is_finite() => Ok(n),
                _ => Err(self.err(key, "número esperado")),
            },
        }
    }

    fn opt_num(&self, key: &str) -> Result<Option<f64>, String> {
        match self.opt(key) {
            None => Ok(None),
            Some(_) => self.num(key, 0.0).map(Some),
        }
    }

    fn string(&self, key: &str) -> Result<String, String> {
        match self.opt(key) {
            None => Ok(String::new()),
            Some(v) => v.as_str().map(str::to_owned).ok_or_else(|| self.err(key, "texto esperado")),
        }
    }

    fn color(&self, key: &str) -> Result<Option<[u8; 3]>, String> {
        match self.opt(key) {
            None => Ok(None),
            Some(v) => match v.as_str() {
                Some("") => Ok(None),
                Some(s) => parse_hex(s).map(Some).ok_or_else(|| self.err(key, "cor inválida (esperado RRGGBB)")),
                None => Err(self.err(key, "cor inválida (esperado RRGGBB)")),
            },
        }
    }

    fn enum_str<T>(&self, key: &str, default: T, map: &[(&str, T)]) -> Result<T, String>
    where
        T: Copy,
    {
        match self.opt(key) {
            None => Ok(default),
            Some(v) => {
                let s = v.as_str().ok_or_else(|| self.err(key, "texto esperado"))?;
                map.iter().find(|(k, _)| *k == s).map(|(_, t)| *t).ok_or_else(|| self.err(key, "valor desconhecido"))
            }
        }
    }
}

impl Scene {
    pub fn from_json(root: &Value) -> Result<Scene, String> {
        let ctx = Ctx { v: root, path: "cena".into() };
        if !matches!(root, Value::Obj(_)) {
            return Err("cena: objeto esperado".into());
        }
        let slide_w = ctx.num("slide_w", 12192000.0)?;
        let slide_h = ctx.num("slide_h", 6858000.0)?;
        if !(slide_w > 0.0 && slide_h > 0.0) {
            return Err("cena: slide_w e slide_h devem ser positivos".into());
        }
        let slides_v = match ctx.opt("slides") {
            None => &[][..],
            Some(v) => v.as_array().ok_or_else(|| ctx.err("slides", "lista esperada"))?,
        };
        let mut slides = Vec::with_capacity(slides_v.len());
        for (si, sv) in slides_v.iter().enumerate() {
            let sctx = Ctx { v: sv, path: format!("slides[{si}]") };
            if !matches!(sv, Value::Obj(_)) {
                return Err(format!("{}: objeto esperado", sctx.path));
            }
            let els_v = match sctx.opt("elements") {
                None => &[][..],
                Some(v) => v.as_array().ok_or_else(|| sctx.err("elements", "lista esperada"))?,
            };
            let mut elements = Vec::with_capacity(els_v.len());
            for (ei, ev) in els_v.iter().enumerate() {
                let ectx = Ctx { v: ev, path: format!("slides[{si}].elements[{ei}]") };
                elements.push(parse_element(&ectx)?);
            }
            let mut order: Vec<usize> = (0..elements.len()).collect();
            // Stable sort keeps the received order for equal z.
            order.sort_by(|&a, &b| elements[a].z.total_cmp(&elements[b].z));
            slides.push(Slide {
                id: sctx.string("id")?,
                background: sctx.color("background")?.unwrap_or([255, 255, 255]),
                elements,
                order,
            });
        }
        Ok(Scene { slide_w, slide_h, slides })
    }

    pub fn slide_origin(&self, index: usize) -> (f64, f64) {
        (index as f64 * self.slide_w * (1.0 + SLIDE_GAP), 0.0)
    }

    pub fn bounds(&self) -> (f64, f64, f64, f64) {
        let n = self.slides.len().max(1) as f64;
        (0.0, 0.0, n * self.slide_w + (n - 1.0) * self.slide_w * SLIDE_GAP, self.slide_h)
    }

    /// Topmost element under the world point, honoring rotation and z order.
    /// `tol` is the pick tolerance in EMU for thin elements (lines).
    /// Returns `(slide, Some(element))`, `(slide, None)` for the background.
    pub fn hit_test(&self, wx: f64, wy: f64, tol: f64) -> Option<(usize, Option<usize>)> {
        for (si, slide) in self.slides.iter().enumerate() {
            let (ox, oy) = self.slide_origin(si);
            let (lx, ly) = (wx - ox, wy - oy);
            for &ei in slide.order.iter().rev() {
                if element_contains(&slide.elements[ei], lx, ly, tol) {
                    return Some((si, Some(ei)));
                }
            }
        }
        for si in 0..self.slides.len() {
            let (ox, oy) = self.slide_origin(si);
            if wx >= ox && wx <= ox + self.slide_w && wy >= oy && wy <= oy + self.slide_h {
                return Some((si, None));
            }
        }
        None
    }
}

/// Selection handle positions (NW, N, NE, E, SE, S, SW, W) in element-local
/// coordinates.
pub fn handle_points(w: f64, h: f64) -> [(f64, f64); 8] {
    let (cx, cy) = (w * 0.5, h * 0.5);
    [(0.0, 0.0), (cx, 0.0), (w, 0.0), (w, cy), (w, h), (cx, h), (0.0, h), (0.0, cy)]
}

/// Point (slide coordinates) inside the element's rotated frame.
pub fn element_contains(e: &Element, x: f64, y: f64, tol: f64) -> bool {
    let f = &e.frame;
    let Some(inv) = f.local_to_slide().invert() else { return false };
    let (lx, ly) = inv.apply(x, y);
    if e.kind == Kind::Line {
        let reach = tol.max(e.stroke_width * 0.5);
        return dist_to_segment(lx, ly, 0.0, 0.0, f.w, f.h) <= reach;
    }
    // Thin frames still get a minimum pick size.
    let (tx, ty) = (if f.w.abs() < tol * 2.0 { tol } else { 0.0 }, if f.h.abs() < tol * 2.0 { tol } else { 0.0 });
    lx >= -tx && lx <= f.w + tx && ly >= -ty && ly <= f.h + ty
}

fn parse_element(c: &Ctx) -> Result<Element, String> {
    if !matches!(c.v, Value::Obj(_)) {
        return Err(format!("{}: objeto esperado", c.path));
    }
    let kind_s = c.opt("kind").and_then(Value::as_str).ok_or_else(|| c.err("kind", "tipo ausente"))?;
    let kind = Kind::parse(kind_s).ok_or_else(|| c.err("kind", "tipo desconhecido"))?;
    let font_id = c.num("font_id", 4.0)?;
    let texture_id = c.opt_num("texture_id")?;
    let to_u32 = |v: f64, key: &str| -> Result<u32, String> {
        if v >= 0.0 && v <= u32::MAX as f64 - 2.0 && v.fract() == 0.0 { Ok(v as u32) } else { Err(c.err(key, "inteiro não negativo esperado")) }
    };
    Ok(Element {
        id: c.string("id")?,
        kind,
        frame: Frame {
            x: c.num("x", 0.0)?,
            y: c.num("y", 0.0)?,
            w: c.num("w", 0.0)?,
            h: c.num("h", 0.0)?,
            rotation: c.num("rotation", 0.0)?,
        },
        opacity: c.num("opacity", 1.0)?.clamp(0.0, 1.0),
        z: c.num("z", 0.0)?,
        fill: c.color("fill")?,
        fill_alpha: c.num("fill_alpha", 1.0)?.clamp(0.0, 1.0),
        stroke: c.color("stroke")?,
        stroke_width: c.num("stroke_width", 0.0)?.max(0.0),
        corner_radius: c.opt_num("corner_radius")?.map(|r| r.max(0.0)),
        text: c.string("text")?,
        font_id: to_u32(font_id, "font_id")?,
        size_pt: c.opt_num("size_pt")?.map(|s| s.clamp(0.0, 4000.0)),
        color: c.color("color")?,
        align: c.enum_str(
            "align",
            Align::Left,
            &[("left", Align::Left), ("center", Align::Center), ("right", Align::Right), ("justify", Align::Justify)],
        )?,
        valign: c.enum_str("valign", VAlign::Top, &[("top", VAlign::Top), ("middle", VAlign::Middle), ("bottom", VAlign::Bottom)])?,
        line_height: c.num("line_height", 1.0)?,
        margin: c.num("margin", 0.0)?.max(0.0),
        texture_id: texture_id.map(|t| to_u32(t, "texture_id")).transpose()?,
        fit: c.enum_str("fit", Fit::Cover, &[("cover", Fit::Cover), ("contain", Fit::Contain)])?,
        label: c.string("label")?,
        layout: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::parse;

    fn scene(json: &str) -> Result<Scene, String> {
        Scene::from_json(&parse(json.as_bytes()).map_err(|e| e.to_string())?)
    }

    const SAMPLE: &str = r#"{"slide_w": 1000, "slide_h": 500, "slides": [
        {"id": "a", "background": "F5EFE6", "elements": [
            {"id": "under", "kind": "rect", "x": 100, "y": 100, "w": 400, "h": 200, "z": 0},
            {"id": "rot", "kind": "rect", "x": 200, "y": 150, "w": 400, "h": 20, "rotation": 90, "z": 5},
            {"id": "ln", "kind": "line", "x": 600, "y": 300, "w": 100, "h": 100, "z": 1}
        ]},
        {"id": "b", "elements": []}
    ]}"#;

    #[test]
    fn decodes_scene_and_orders_by_z() {
        let s = scene(SAMPLE).unwrap();
        assert_eq!(s.slides.len(), 2);
        assert_eq!(s.slides[0].background, [0xF5, 0xEF, 0xE6]);
        assert_eq!(s.slides[0].order, vec![0, 2, 1]);
        assert_eq!(s.slides[1].background, [255, 255, 255]);
        assert_eq!(s.slide_origin(1).0, 1100.0);
    }

    #[test]
    fn hit_test_respects_rotation_and_z() {
        let s = scene(SAMPLE).unwrap();
        // The rotated bar (400x20 rotated 90°) is vertical, centered at (400, 160):
        // it spans x 390..410 and y -40..360.
        assert_eq!(s.hit_test(400.0, 120.0, 1.0), Some((0, Some(1))));
        assert_eq!(s.hit_test(400.0, 0.0, 1.0), Some((0, Some(1))));
        // Inside the unrotated frame of the bar but outside its rotated shape.
        assert_eq!(s.hit_test(250.0, 160.0, 1.0), Some((0, Some(0))));
        assert_eq!(s.hit_test(550.0, 160.0, 1.0), Some((0, None)));
        // Line from (600,300) to (700,400).
        assert_eq!(s.hit_test(650.0, 351.0, 3.0), Some((0, Some(2))));
        assert_eq!(s.hit_test(690.0, 310.0, 3.0), Some((0, None)));
        // Second slide background, then the gap between slides.
        assert_eq!(s.hit_test(1200.0, 100.0, 1.0), Some((1, None)));
        assert_eq!(s.hit_test(1050.0, 100.0, 1.0), None);
    }

    #[test]
    fn validation_errors_name_the_field() {
        let e = scene(r#"{"slides":[{"elements":[{"kind":"blob"}]}]}"#).unwrap_err();
        assert!(e.contains("slides[0].elements[0].kind"), "{e}");
        let e = scene(r#"{"slides":[{"elements":[{"kind":"rect","fill":"red"}]}]}"#).unwrap_err();
        assert!(e.contains("fill"), "{e}");
        let e = scene(r#"{"slides":[{"elements":[{"kind":"rect","x":"1"}]}]}"#).unwrap_err();
        assert!(e.contains(".x"), "{e}");
        assert!(scene(r#"[1]"#).is_err());
        assert!(scene(r#"{"slide_w": 0}"#).is_err());
        // Nulls are treated as absent.
        assert!(scene(r#"{"slides":[{"elements":[{"kind":"rect","fill":null,"stroke":""}]}]}"#).is_ok());
    }
}
