//! Viewport and camera: maps world space (EMU) to CSS and device pixels.

use crate::geom::Affine;

/// Zoom limits relative to the scale that fits one slide in the viewport.
const MIN_ZOOM: f64 = 0.02;
const MAX_ZOOM: f64 = 64.0;
/// Fraction of the viewport used when fitting content.
const FIT_FILL: f64 = 0.9;

#[derive(Debug, Clone, Copy)]
pub struct Viewport {
    pub w_css: f64,
    pub h_css: f64,
    pub dpr: f64,
    /// World coordinate (EMU) at the viewport's top-left corner.
    pub cam_x: f64,
    pub cam_y: f64,
    /// CSS pixels per EMU.
    pub scale: f64,
    /// False until the camera was positioned (by a fit or an explicit call).
    pub placed: bool,
}

impl Default for Viewport {
    fn default() -> Self {
        Viewport { w_css: 800.0, h_css: 600.0, dpr: 1.0, cam_x: 0.0, cam_y: 0.0, scale: 1.0e-4, placed: false }
    }
}

/// World extents needed for fitting and zoom limits.
#[derive(Debug, Clone, Copy)]
pub struct WorldInfo {
    pub slide_w: f64,
    pub slide_h: f64,
    /// Bounding box of all slides: (x0, y0, x1, y1).
    pub bounds: (f64, f64, f64, f64),
}

impl Viewport {
    pub fn set_size(&mut self, w_css: f64, h_css: f64, dpr: f64) {
        let ok = |v: f64, min: f64| if v.is_finite() && v >= min { v } else { min };
        // Keep the world point at the viewport center fixed across resizes.
        let (cx, cy) = self.css_to_world(self.w_css * 0.5, self.h_css * 0.5);
        self.w_css = ok(w_css, 1.0);
        self.h_css = ok(h_css, 1.0);
        self.dpr = ok(dpr, 0.25).min(8.0);
        if self.placed {
            self.cam_x = cx - self.w_css * 0.5 / self.scale;
            self.cam_y = cy - self.h_css * 0.5 / self.scale;
        }
    }

    pub fn css_to_world(&self, x: f64, y: f64) -> (f64, f64) {
        (self.cam_x + x / self.scale, self.cam_y + y / self.scale)
    }

    /// World (EMU) to device pixels.
    pub fn world_to_device(&self) -> Affine {
        let s = self.scale * self.dpr;
        Affine { a: s, b: 0.0, c: 0.0, d: s, e: -self.cam_x * s, f: -self.cam_y * s }
    }

    /// Device pixels per EMU.
    pub fn device_scale(&self) -> f64 {
        self.scale * self.dpr
    }

    pub fn device_size(&self) -> (f64, f64) {
        (self.w_css * self.dpr, self.h_css * self.dpr)
    }

    fn fit_scale(&self, w: f64, h: f64) -> f64 {
        if !(w > 0.0 && h > 0.0) {
            return self.scale;
        }
        (self.w_css * FIT_FILL / w).min(self.h_css * FIT_FILL / h)
    }

    fn scale_limits(&self, world: &WorldInfo) -> (f64, f64) {
        let slide_fit = self.fit_scale(world.slide_w, world.slide_h);
        let (x0, y0, x1, y1) = world.bounds;
        let all_fit = self.fit_scale(x1 - x0, y1 - y0);
        ((slide_fit * MIN_ZOOM).min(all_fit), slide_fit * MAX_ZOOM)
    }

    pub fn fit_rect(&mut self, x0: f64, y0: f64, x1: f64, y1: f64) {
        let s = self.fit_scale(x1 - x0, y1 - y0);
        if !(s.is_finite() && s > 0.0) {
            return;
        }
        self.scale = s;
        self.cam_x = (x0 + x1) * 0.5 - self.w_css * 0.5 / s;
        self.cam_y = (y0 + y1) * 0.5 - self.h_css * 0.5 / s;
        self.placed = true;
    }

    pub fn pan(&mut self, dx_css: f64, dy_css: f64) {
        if dx_css.is_finite() && dy_css.is_finite() {
            self.cam_x -= dx_css / self.scale;
            self.cam_y -= dy_css / self.scale;
        }
    }

    /// Zooms by `factor` keeping the world point under (cx, cy) fixed.
    pub fn zoom(&mut self, factor: f64, cx: f64, cy: f64, world: &WorldInfo) {
        if !(factor.is_finite() && factor > 0.0 && cx.is_finite() && cy.is_finite()) {
            return;
        }
        let (min, max) = self.scale_limits(world);
        let new_scale = (self.scale * factor).clamp(min, max);
        let (wx, wy) = self.css_to_world(cx, cy);
        self.scale = new_scale;
        self.cam_x = wx - cx / new_scale;
        self.cam_y = wy - cy / new_scale;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn world() -> WorldInfo {
        WorldInfo { slide_w: 12192000.0, slide_h: 6858000.0, bounds: (0.0, 0.0, 12192000.0, 6858000.0) }
    }

    #[test]
    fn zoom_keeps_anchor_fixed_and_clamps() {
        let mut v = Viewport::default();
        v.set_size(1000.0, 500.0, 2.0);
        let w = world();
        v.fit_rect(0.0, 0.0, w.slide_w, w.slide_h);
        let before = v.css_to_world(300.0, 200.0);
        v.zoom(3.0, 300.0, 200.0, &w);
        let after = v.css_to_world(300.0, 200.0);
        assert!((before.0 - after.0).abs() < 1e-3 && (before.1 - after.1).abs() < 1e-3);
        let fit = v.scale / 3.0;
        v.zoom(1e9, 0.0, 0.0, &w);
        assert!((v.scale / fit - 64.0).abs() < 1e-9);
        v.zoom(1e-12, 0.0, 0.0, &w);
        assert!((v.scale / fit - 0.02).abs() < 1e-9);
    }
}
