//! Geometry helpers: affine transforms, colors and shape polygons.

use std::f64::consts::PI;

/// 2D affine transform: `x' = a*x + c*y + e`, `y' = b*x + d*y + f`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Affine {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
    pub f: f64,
}

impl Affine {
    pub const IDENTITY: Affine = Affine { a: 1.0, b: 0.0, c: 0.0, d: 1.0, e: 0.0, f: 0.0 };

    pub fn translate(x: f64, y: f64) -> Affine {
        Affine { e: x, f: y, ..Affine::IDENTITY }
    }

    pub fn scale(s: f64) -> Affine {
        Affine { a: s, d: s, ..Affine::IDENTITY }
    }

    /// Clockwise rotation in a y-down coordinate system (PowerPoint convention).
    pub fn rotate_deg(deg: f64) -> Affine {
        let (s, c) = (deg * PI / 180.0).sin_cos();
        Affine { a: c, b: s, c: -s, d: c, e: 0.0, f: 0.0 }
    }

    /// Returns the transform that applies `self` first, then `next`.
    pub fn then(&self, next: &Affine) -> Affine {
        Affine {
            a: next.a * self.a + next.c * self.b,
            b: next.b * self.a + next.d * self.b,
            c: next.a * self.c + next.c * self.d,
            d: next.b * self.c + next.d * self.d,
            e: next.a * self.e + next.c * self.f + next.e,
            f: next.b * self.e + next.d * self.f + next.f,
        }
    }

    pub fn apply(&self, x: f64, y: f64) -> (f64, f64) {
        (self.a * x + self.c * y + self.e, self.b * x + self.d * y + self.f)
    }

    /// Applies only the linear part (for direction vectors).
    pub fn apply_vec(&self, x: f64, y: f64) -> (f64, f64) {
        (self.a * x + self.c * y, self.b * x + self.d * y)
    }

    pub fn invert(&self) -> Option<Affine> {
        let det = self.a * self.d - self.b * self.c;
        if det.abs() < 1e-300 || !det.is_finite() {
            return None;
        }
        let id = 1.0 / det;
        let a = self.d * id;
        let b = -self.b * id;
        let c = -self.c * id;
        let d = self.a * id;
        Some(Affine { a, b, c, d, e: -(a * self.e + c * self.f), f: -(b * self.e + d * self.f) })
    }

    pub fn is_axis_aligned(&self) -> bool {
        self.b.abs() < 1e-9 && self.c.abs() < 1e-9
    }
}

/// Element frame in slide space (EMU) with rotation around its center.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub rotation: f64,
}

impl Frame {
    /// Transform from element-local coordinates (origin at the frame's
    /// top-left, unrotated) to slide coordinates.
    pub fn local_to_slide(&self) -> Affine {
        let (cx, cy) = (self.w * 0.5, self.h * 0.5);
        Affine::translate(-cx, -cy)
            .then(&Affine::rotate_deg(self.rotation))
            .then(&Affine::translate(self.x + cx, self.y + cy))
    }

    /// Axis-aligned bounds of the rotated frame in slide space.
    pub fn bounds(&self) -> (f64, f64, f64, f64) {
        let t = self.local_to_slide();
        let pts = [t.apply(0.0, 0.0), t.apply(self.w, 0.0), t.apply(self.w, self.h), t.apply(0.0, self.h)];
        let mut b = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for (x, y) in pts {
            b.0 = b.0.min(x);
            b.1 = b.1.min(y);
            b.2 = b.2.max(x);
            b.3 = b.3.max(y);
        }
        b
    }
}

/// Distance from point to segment.
pub fn dist_to_segment(px: f64, py: f64, ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    let (dx, dy) = (bx - ax, by - ay);
    let len2 = dx * dx + dy * dy;
    let t = if len2 > 0.0 { (((px - ax) * dx + (py - ay) * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
    let (qx, qy) = (ax + t * dx - px, ay + t * dy - py);
    (qx * qx + qy * qy).sqrt()
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

/// Premultiplied RGBA in 0..1.
pub type Rgba = [f32; 4];

pub const TRANSPARENT: Rgba = [0.0; 4];

pub fn parse_hex(s: &str) -> Option<[u8; 3]> {
    let s = s.strip_prefix('#').unwrap_or(s);
    if s.len() != 6 || !s.is_ascii() {
        return None;
    }
    let byte = |i: usize| u8::from_str_radix(&s[i..i + 2], 16).ok();
    Some([byte(0)?, byte(2)?, byte(4)?])
}

pub fn premul(rgb: [u8; 3], alpha: f64) -> Rgba {
    let a = alpha.clamp(0.0, 1.0) as f32;
    [rgb[0] as f32 / 255.0 * a, rgb[1] as f32 / 255.0 * a, rgb[2] as f32 / 255.0 * a, a]
}

pub fn scale_color(c: Rgba, k: f32) -> Rgba {
    [c[0] * k, c[1] * k, c[2] * k, c[3] * k]
}

// ---------------------------------------------------------------------------
// Shape polygons (element-local coordinates)
// ---------------------------------------------------------------------------

/// Number of segments for a circular arc of radius `r_px` pixels spanning
/// `angle` radians so the sagitta stays around 0.2 px.
pub fn arc_segments(r_px: f64, angle: f64) -> usize {
    if !(r_px > 0.5) {
        return 1;
    }
    let step = 2.0 * (1.0 - 0.2 / r_px).clamp(-1.0, 1.0).acos();
    ((angle / step.max(1e-3)).ceil() as usize).clamp(1, 128)
}

pub fn rect_poly(w: f64, h: f64) -> Vec<(f64, f64)> {
    vec![(0.0, 0.0), (w, 0.0), (w, h), (0.0, h)]
}

/// Rounded rectangle; `r` in local units, `px_per_unit` controls tessellation.
pub fn round_rect_poly(w: f64, h: f64, r: f64, px_per_unit: f64) -> Vec<(f64, f64)> {
    let r = r.clamp(0.0, w.min(h) * 0.5);
    if r <= 0.0 {
        return rect_poly(w, h);
    }
    let n = arc_segments(r * px_per_unit, PI * 0.5);
    let mut pts = Vec::with_capacity(4 * (n + 1));
    // Corner centers clockwise from top-right (y down), each sweeping 90°.
    let corners = [(w - r, r, -0.5 * PI), (w - r, h - r, 0.0), (r, h - r, 0.5 * PI), (r, r, PI)];
    for (cx, cy, a0) in corners {
        for i in 0..=n {
            let a = a0 + (i as f64 / n as f64) * PI * 0.5;
            pts.push((cx + r * a.cos(), cy + r * a.sin()));
        }
    }
    pts
}

pub fn ellipse_poly(w: f64, h: f64, px_per_unit: f64) -> Vec<(f64, f64)> {
    let (rx, ry) = (w * 0.5, h * 0.5);
    let n = (arc_segments(rx.max(ry) * px_per_unit, 2.0 * PI)).max(8);
    (0..n)
        .map(|i| {
            let a = i as f64 / n as f64 * 2.0 * PI;
            (rx + rx * a.cos(), ry + ry * a.sin())
        })
        .collect()
}

/// Rectangle with its top-right corner cut by `cut` units.
pub fn cut_rect_poly(w: f64, h: f64, cut: f64) -> Vec<(f64, f64)> {
    let cut = cut.clamp(0.0, w.min(h));
    if cut <= 0.0 {
        return rect_poly(w, h);
    }
    vec![(0.0, 0.0), (w - cut, 0.0), (w, cut), (w, h), (0.0, h)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn affine_compose_and_invert() {
        let t = Affine::rotate_deg(30.0).then(&Affine::scale(2.0)).then(&Affine::translate(5.0, -3.0));
        let inv = t.invert().unwrap();
        let (x, y) = t.apply(1.5, 2.5);
        let (bx, by) = inv.apply(x, y);
        assert!((bx - 1.5).abs() < 1e-9 && (by - 2.5).abs() < 1e-9);
        // 90° clockwise in y-down: +x maps to +y.
        let (x, y) = Affine::rotate_deg(90.0).apply(1.0, 0.0);
        assert!(x.abs() < 1e-12 && (y - 1.0).abs() < 1e-12);
    }

    #[test]
    fn hex_colors() {
        assert_eq!(parse_hex("C49A78"), Some([0xC4, 0x9A, 0x78]));
        assert_eq!(parse_hex("#ffffff"), Some([255, 255, 255]));
        assert_eq!(parse_hex("12345"), None);
        assert_eq!(parse_hex("zzzzzz"), None);
        assert_eq!(parse_hex("ççç"), None);
    }

    #[test]
    fn rotated_frame_bounds() {
        let f = Frame { x: 0.0, y: 0.0, w: 2.0, h: 2.0, rotation: 45.0 };
        let (x0, _, x1, _) = f.bounds();
        assert!((x1 - x0 - 2.0 * 2f64.sqrt()).abs() < 1e-9);
    }
}
