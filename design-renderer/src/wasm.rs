use crate::{AssetStore, ResolvedScene, Viewport, render_viewport_cpu};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use wasm_bindgen::{Clamped, JsCast, prelude::*};

#[wasm_bindgen]
pub struct DesignRenderer {
    canvas: web_sys::HtmlCanvasElement,
    scene: Option<ResolvedScene>,
    assets: AssetStore,
    #[cfg(feature = "gpu")]
    gpu: Option<crate::gpu::GpuCompositor>,
    context: Option<web_sys::CanvasRenderingContext2d>,
    reason: Option<String>,
}
fn error(e: impl std::fmt::Display) -> JsValue {
    js_sys::Error::new(&e.to_string()).into()
}
#[wasm_bindgen]
impl DesignRenderer {
    pub async fn create(
        canvas: web_sys::HtmlCanvasElement,
        force_cpu: bool,
    ) -> Result<DesignRenderer, JsValue> {
        #[cfg(feature = "gpu")]
        let (gpu, reason) = if force_cpu {
            (None, Some("CPU requested".into()))
        } else {
            match crate::gpu::GpuCompositor::for_canvas(canvas.clone()).await {
                Ok(g) => (Some(g), None),
                Err(e) => (None, Some(e.to_string())),
            }
        };
        #[cfg(not(feature = "gpu"))]
        let reason = Some("GPU feature disabled".into());
        #[cfg(feature = "gpu")]
        let cpu = gpu.is_none();
        #[cfg(not(feature = "gpu"))]
        let cpu = true;
        let context = if cpu {
            Some(
                canvas
                    .get_context("2d")?
                    .ok_or_else(|| error("CPU canvas context unavailable"))?
                    .dyn_into::<web_sys::CanvasRenderingContext2d>()?,
            )
        } else {
            None
        };
        Ok(Self {
            canvas,
            scene: None,
            assets: AssetStore::default(),
            #[cfg(feature = "gpu")]
            gpu,
            context,
            reason,
        })
    }
    #[wasm_bindgen(getter)]
    pub fn backend(&self) -> String {
        if self.context.is_some() {
            "cpu"
        } else {
            "webgpu"
        }
        .into()
    }
    #[wasm_bindgen(getter)]
    pub fn fallback_reason(&self) -> Option<String> {
        self.reason.clone()
    }
    pub fn set_document(&mut self, document: &str, resources: &str) -> Result<(), JsValue> {
        let document: design_core::DesignDocument =
            serde_json::from_str(document).map_err(error)?;
        let scene = design_core::resolve_document(&document).map_err(error)?;
        let resources: BTreeMap<String, String> = serde_json::from_str(resources).map_err(error)?;
        let mut assets = AssetStore::default();
        let mut size = 0;
        for (id, bytes) in resources {
            let bytes = STANDARD.decode(bytes).map_err(error)?;
            size += bytes.len();
            if size > 128 * 1024 * 1024 {
                return Err(error("Resource budget exceeds 128 MiB"));
            }
            assets.insert(id, bytes);
        }
        self.scene = Some(scene);
        self.assets = assets;
        Ok(())
    }
    pub fn render(&self, viewport: &str) -> Result<(), JsValue> {
        let viewport: Viewport = serde_json::from_str(viewport).map_err(error)?;
        let scene = self
            .scene
            .as_ref()
            .ok_or_else(|| error("Document not loaded"))?;
        if self.canvas.width() != viewport.width {
            self.canvas.set_width(viewport.width);
        }
        if self.canvas.height() != viewport.height {
            self.canvas.set_height(viewport.height);
        }
        #[cfg(feature = "gpu")]
        if let Some(gpu) = &self.gpu {
            return gpu.present(scene, &viewport, &self.assets).map_err(error);
        }
        let pixels = render_viewport_cpu(scene, &viewport, &self.assets).map_err(error)?;
        let data = web_sys::ImageData::new_with_u8_clamped_array_and_sh(
            Clamped(&pixels.rgba),
            pixels.width,
            pixels.height,
        )?;
        self.context
            .as_ref()
            .ok_or_else(|| error("Renderer destroyed"))?
            .put_image_data(&data, 0., 0.)?;
        Ok(())
    }
    /// Bounds first, then the same one-pixel geometry raster. This includes paths, rotation and clipping.
    pub fn hit_test(&self, x: f64, y: f64) -> Result<String, JsValue> {
        let Some(scene) = &self.scene else {
            return Ok("null".into());
        };
        let value = serde_json::to_value(scene).map_err(error)?;
        fn local(n: &Value, x: f64, y: f64) -> Option<(f64, f64)> {
            let t = n["transform"].as_array()?;
            let a: Vec<f64> = t.iter().filter_map(Value::as_f64).collect();
            if a.len() != 6 {
                return None;
            }
            let det = a[0] * a[3] - a[1] * a[2];
            if det.abs() < 1e-9 {
                return None;
            }
            let (dx, dy) = (x - a[4], y - a[5]);
            Some((
                (a[3] * dx - a[2] * dy) / det,
                (-a[1] * dx + a[0] * dy) / det,
            ))
        }
        fn hit(
            nodes: &[Value],
            scene: &Value,
            assets: &AssetStore,
            x: f64,
            y: f64,
            camera: &str,
        ) -> Option<String> {
            for n in nodes.iter().rev() {
                let node = &n["node"];
                if node["visible"] == false {
                    continue;
                }
                let (lx, ly) = local(n, x, y)?;
                let w = node["frame"]["w"].as_f64()?;
                let h = node["frame"]["h"].as_f64()?;
                let inside = lx >= 0. && ly >= 0. && lx <= w && ly <= h;
                if node["kind"] == "group" && node["clip_content"] == true && !inside {
                    continue;
                }
                if let Some(id) = hit(
                    crate::svg::array(&n["children"]),
                    scene,
                    assets,
                    x,
                    y,
                    camera,
                ) {
                    return Some(id);
                }
                if inside {
                    if let Ok(Some(layer)) =
                        crate::raster::render_node(n, scene, assets, camera, 1, 1)
                    {
                        if layer.rgba.get(3).copied().unwrap_or(0) > 8 {
                            return node["id"].as_str().map(str::to_owned);
                        }
                    }
                }
            }
            None
        }
        for board in crate::svg::array(&value["artboards"]).iter().rev() {
            let bx = crate::svg::num(&board["frame"], "x", 0.);
            let by = crate::svg::num(&board["frame"], "y", 0.);
            let (lx, ly) = (x - bx, y - by);
            if board["clip_content"] == true
                && (lx < 0.
                    || ly < 0.
                    || lx > crate::svg::num(board, "width", 0.)
                    || ly > crate::svg::num(board, "height", 0.))
            {
                continue;
            }
            if let Some(node) = hit(
                crate::svg::array(&board["nodes"]),
                &value,
                &self.assets,
                lx,
                ly,
                &format!("translate({} {})", -lx, -ly),
            ) {
                return Ok(json!({"nodeId":node,"artboardId":board["id"]}).to_string());
            }
        }
        Ok("null".into())
    }
}
