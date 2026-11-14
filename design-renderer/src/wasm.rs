use crate::{AssetStore, ResolvedScene, Viewport, render_viewport_cpu};
use base64::{Engine as _, engine::general_purpose::STANDARD};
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
    /// Replace the scene while retaining already decoded image and font bytes.
    pub fn set_scene(&mut self, document: &str) -> Result<(), JsValue> {
        let document: design_core::DesignDocument =
            serde_json::from_str(document).map_err(error)?;
        self.scene = Some(design_core::resolve_document(&document).map_err(error)?);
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
    /// Select the uppermost visible, unlocked node using renderer geometry.
    pub fn hit_test(&self, x: f64, y: f64) -> Result<String, JsValue> {
        let Some(scene) = &self.scene else {
            return Ok("null".into());
        };
        let hit = crate::hit_test(scene, &self.assets, x, y).map_err(error)?;
        serde_json::to_string(&hit).map_err(error)
    }
}
