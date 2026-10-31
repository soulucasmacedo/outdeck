//! Area-coverage scanline rasterizer (signed-area accumulation).
//!
//! Each line segment deposits, per scanline, the signed area it covers into an
//! accumulation buffer; a running prefix sum over each row then yields exact
//! coverage for non-zero-ish fills (|winding| clamped to 1), which is what
//! TrueType outlines need. Quadratic curves are flattened adaptively.

use crate::font::{Outline, Seg};

pub struct Rasterizer {
    w: usize,
    h: usize,
    /// Row stride is `w + 2`, so deposits at `x1i <= w + 1` stay in the row.
    acc: Vec<f32>,
}

impl Rasterizer {
    pub fn new(w: usize, h: usize) -> Rasterizer {
        Rasterizer { w, h, acc: vec![0.0; (w + 2) * h] }
    }

    fn stride(&self) -> usize {
        self.w + 2
    }

    /// Adds a line segment in bitmap coordinates (y down).
    pub fn line(&mut self, x0: f32, y0: f32, x1: f32, y1: f32) {
        if !(x0.is_finite() && y0.is_finite() && x1.is_finite() && y1.is_finite()) {
            return;
        }
        if (y0 - y1).abs() < 1e-6 {
            return;
        }
        let (dir, x0, y0, x1, y1) = if y0 < y1 { (1.0, x0, y0, x1, y1) } else { (-1.0, x1, y1, x0, y0) };
        let wmax = self.w as f32;
        let dxdy = (x1 - x0) / (y1 - y0);
        let y_start = y0.max(0.0);
        let y_end = y1.min(self.h as f32);
        if y_start >= y_end {
            return;
        }
        let stride = self.stride();
        let mut x = x0 + (y_start - y0) * dxdy;
        let mut y = y_start.floor() as usize;
        while (y as f32) < y_end {
            let row_top = (y as f32).max(y_start);
            let row_bot = ((y + 1) as f32).min(y_end);
            let dy = row_bot - row_top;
            let xnext = x + dxdy * dy;
            let d = dy * dir;
            // Clamp horizontally: geometry left of 0 behaves like x = 0 (area
            // still accounted), geometry right of w falls off the bitmap.
            let xa = x.clamp(0.0, wmax);
            let xb = xnext.clamp(0.0, wmax);
            let (xl, xr) = if xa < xb { (xa, xb) } else { (xb, xa) };
            let row = &mut self.acc[y * stride..(y + 1) * stride];
            let xl_floor = xl.floor();
            let xli = xl_floor as usize;
            let xr_ceil = xr.ceil();
            let xri = xr_ceil as usize;
            if xri <= xli + 1 {
                // Segment within one pixel column: split by the mean x.
                let xm = 0.5 * (xl + xr) - xl_floor;
                row[xli] += d * (1.0 - xm);
                row[xli + 1] += d * xm;
            } else {
                // Spans several columns: trapezoid areas per column.
                let s = 1.0 / (xr - xl);
                let x0f = xl - xl_floor;
                let a0 = 0.5 * s * (1.0 - x0f) * (1.0 - x0f);
                let x1f = xr - xr_ceil + 1.0;
                let am = 0.5 * s * x1f * x1f;
                row[xli] += d * a0;
                if xri == xli + 2 {
                    row[xli + 1] += d * (1.0 - a0 - am);
                } else {
                    let a1 = s * (1.5 - x0f);
                    row[xli + 1] += d * (a1 - a0);
                    for cell in &mut row[xli + 2..xri - 1] {
                        *cell += d * s;
                    }
                    let a2 = a1 + (xri - xli - 3) as f32 * s;
                    row[xri - 1] += d * (1.0 - a2 - am);
                }
                row[xri] += d * am;
            }
            x = xnext;
            y += 1;
        }
    }

    /// Adds a quadratic Bézier, flattened so the chord error stays < ~0.1 px.
    pub fn quad(&mut self, x0: f32, y0: f32, cx: f32, cy: f32, x1: f32, y1: f32) {
        let ddx = x0 - 2.0 * cx + x1;
        let ddy = y0 - 2.0 * cy + y1;
        let dev = (ddx * ddx + ddy * ddy).sqrt();
        let n = ((dev * 2.5).sqrt().ceil() as usize).clamp(1, 64);
        let (mut px, mut py) = (x0, y0);
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let mt = 1.0 - t;
            let qx = mt * mt * x0 + 2.0 * mt * t * cx + t * t * x1;
            let qy = mt * mt * y0 + 2.0 * mt * t * cy + t * t * y1;
            self.line(px, py, qx, qy);
            px = qx;
            py = qy;
        }
    }

    /// Resolves accumulated area into 8-bit coverage, row by row.
    pub fn coverage(&self, out: &mut [u8]) {
        let stride = self.stride();
        for y in 0..self.h {
            let mut acc = 0.0f32;
            let row = &self.acc[y * stride..(y + 1) * stride];
            for (x, cell) in row.iter().take(self.w).enumerate() {
                acc += cell;
                let c = acc.abs().min(1.0);
                if let Some(px) = out.get_mut(y * self.w + x) {
                    *px = (c * 255.0 + 0.5) as u8;
                }
            }
        }
    }
}

/// A rasterized glyph bitmap with its placement relative to the pen origin.
#[derive(Debug, Clone)]
pub struct GlyphBitmap {
    pub w: usize,
    pub h: usize,
    /// Offset of the bitmap's left edge from the pen x (pixels).
    pub left: i32,
    /// Offset of the bitmap's top edge above the baseline (pixels, y up).
    pub top: i32,
    pub data: Vec<u8>,
}

/// Rasterizes an outline at `scale` pixels per font unit with 1 px padding.
pub fn rasterize_outline(o: &Outline, scale: f32) -> Option<GlyphBitmap> {
    if o.is_empty() || !(scale > 0.0) {
        return None;
    }
    let left = (o.x_min * scale).floor() as i32 - 1;
    let right = (o.x_max * scale).ceil() as i32 + 1;
    let top = (o.y_max * scale).ceil() as i32 + 1;
    let bottom = (o.y_min * scale).floor() as i32 - 1;
    let w = (right - left).max(1) as usize;
    let h = (top - bottom).max(1) as usize;
    if w > 2048 || h > 2048 {
        return None;
    }
    let mut r = Rasterizer::new(w, h);
    let tx = |x: f32| x * scale - left as f32;
    let ty = |y: f32| top as f32 - y * scale;
    for s in &o.segs {
        match *s {
            Seg::Line { x0, y0, x1, y1 } => r.line(tx(x0), ty(y0), tx(x1), ty(y1)),
            Seg::Quad { x0, y0, cx, cy, x1, y1 } => r.quad(tx(x0), ty(y0), tx(cx), ty(cy), tx(x1), ty(y1)),
        }
    }
    let mut data = vec![0u8; w * h];
    r.coverage(&mut data);
    Some(GlyphBitmap { w, h, left, top, data })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(r: &mut Rasterizer, x0: f32, y0: f32, x1: f32, y1: f32) {
        r.line(x0, y0, x1, y0);
        r.line(x1, y0, x1, y1);
        r.line(x1, y1, x0, y1);
        r.line(x0, y1, x0, y0);
    }

    #[test]
    fn filled_square_has_full_inside_and_half_edges() {
        let mut r = Rasterizer::new(10, 10);
        square(&mut r, 2.5, 2.5, 7.5, 7.5);
        let mut out = vec![0u8; 100];
        r.coverage(&mut out);
        let at = |x: usize, y: usize| out[y * 10 + x];
        assert_eq!(at(4, 4), 255);
        assert_eq!(at(5, 6), 255);
        assert_eq!(at(0, 0), 0);
        assert_eq!(at(9, 9), 0);
        assert_eq!(at(8, 5), 0);
        // Edges cover half a pixel, corners a quarter.
        for v in [at(2, 5), at(7, 5), at(5, 2), at(5, 7)] {
            assert!((v as i32 - 128).abs() <= 2, "edge {v}");
        }
        assert!((at(2, 2) as i32 - 64).abs() <= 2, "corner {}", at(2, 2));
    }

    #[test]
    fn winding_direction_does_not_matter() {
        let mut r = Rasterizer::new(8, 8);
        // Counter-clockwise version of the same square.
        r.line(2.0, 2.0, 2.0, 6.0);
        r.line(2.0, 6.0, 6.0, 6.0);
        r.line(6.0, 6.0, 6.0, 2.0);
        r.line(6.0, 2.0, 2.0, 2.0);
        let mut out = vec![0u8; 64];
        r.coverage(&mut out);
        assert_eq!(out[3 * 8 + 3], 255);
        assert_eq!(out[3 * 8 + 6], 0);
        assert_eq!(out[3 * 8 + 1], 0);
    }

    #[test]
    fn diagonal_edge_is_antialiased_and_total_area_matches() {
        // Right triangle with legs of 8 px: area 32.
        let mut r = Rasterizer::new(10, 10);
        r.line(1.0, 1.0, 9.0, 9.0);
        r.line(9.0, 9.0, 1.0, 9.0);
        r.line(1.0, 9.0, 1.0, 1.0);
        let mut out = vec![0u8; 100];
        r.coverage(&mut out);
        let total: f32 = out.iter().map(|&v| v as f32 / 255.0).sum();
        assert!((total - 32.0).abs() < 0.2, "area {total}");
        // Pixels crossed by the diagonal are half covered.
        assert!((out[4 * 10 + 4] as i32 - 128).abs() <= 3);
    }

    #[test]
    fn out_of_bounds_geometry_is_clipped_safely() {
        let mut r = Rasterizer::new(4, 4);
        square(&mut r, -10.0, -10.0, 20.0, 20.0);
        r.line(f32::NAN, 0.0, 1.0, 1.0);
        let mut out = vec![0u8; 16];
        r.coverage(&mut out);
        assert!(out.iter().all(|&v| v == 255));
    }
}
