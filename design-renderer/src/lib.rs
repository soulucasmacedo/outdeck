//! Canonical-design renderer independent of PPTX and the legacy engine.
//! Raster primitives use resvg; layer/backdrop composition runs in WGSL on WebGPU.
//! The same layer graph has an explicit deterministic CPU compositor for export/fallback.

pub use design_core::ResolvedScene;
pub use resvg::usvg;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, fmt, sync::Arc};

#[cfg(feature = "gpu")]
pub mod gpu;
mod raster;
mod svg;
mod hit;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use raster::{render_scene_cpu, render_viewport_cpu};
pub use svg::scene_artboard_svg;
pub use hit::{Hit, hit_test};

pub const BUILTIN_MANROPE: &[u8] = include_bytes!("../assets/Manrope-Regular.ttf");

#[derive(Debug)]
pub enum RenderError {
    InvalidScene(String),
    MissingAsset(String),
    MissingFont(String),
    Unsupported(String),
    Raster(String),
    Gpu(String),
}
impl fmt::Display for RenderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (code, detail) = match self {
            Self::InvalidScene(s) => ("INVALID_SCENE", s),
            Self::MissingAsset(s) => ("MISSING_ASSET", s),
            Self::MissingFont(s) => ("MISSING_FONT", s),
            Self::Unsupported(s) => ("UNSUPPORTED_RENDER_FEATURE", s),
            Self::Raster(s) => ("RASTER_FAILED", s),
            Self::Gpu(s) => ("GPU_UNAVAILABLE", s),
        };
        write!(f, "{code}: {detail}")
    }
}
impl std::error::Error for RenderError {}
pub type RenderResult<T> = Result<T, RenderError>;

#[derive(Clone)]
pub struct AssetStore {
    pub bytes: BTreeMap<String, Vec<u8>>,
    fontdb: std::sync::OnceLock<Arc<usvg::fontdb::Database>>,
}
impl Default for AssetStore {
    fn default() -> Self {
        let mut bytes = BTreeMap::new();
        bytes.insert("asset:manrope".into(), BUILTIN_MANROPE.to_vec());
        bytes.insert(
            "catalog/Manrope-Regular.ttf".into(),
            BUILTIN_MANROPE.to_vec(),
        );
        Self {
            bytes,
            fontdb: std::sync::OnceLock::new(),
        }
    }
}
impl AssetStore {
    pub fn insert(&mut self, id: impl Into<String>, bytes: Vec<u8>) {
        self.bytes.insert(id.into(), bytes);
        self.fontdb.take();
    }
    pub fn font_database(&self) -> Arc<usvg::fontdb::Database> {
        self.fontdb
            .get_or_init(|| {
                let mut db = usvg::fontdb::Database::new();
                db.load_font_data(BUILTIN_MANROPE.to_vec());
                db.set_sans_serif_family("Manrope");
                for data in self.bytes.values() {
                    if data.starts_with(&[0, 1, 0, 0])
                        || data.starts_with(b"OTTO")
                        || data.starts_with(b"ttcf")
                    {
                        db.load_font_data(data.clone());
                    }
                }
                Arc::new(db)
            })
            .clone()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct RenderOptions {
    pub artboard_id: Option<String>,
    pub scale: f32,
    pub max_pixels: u64,
}
impl Default for RenderOptions {
    fn default() -> Self {
        Self {
            artboard_id: None,
            scale: 1.0,
            max_pixels: 16_777_216,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(default)]
pub struct Viewport {
    pub width: u32,
    pub height: u32,
    pub zoom: f64,
    pub pan_x: f64,
    pub pan_y: f64,
    pub max_pixels: u64,
}
impl Default for Viewport {
    fn default() -> Self {
        Self {
            width: 1280,
            height: 720,
            zoom: 1.0,
            pan_x: 0.0,
            pan_y: 0.0,
            max_pixels: 16_777_216,
        }
    }
}

#[derive(Debug, Clone)]
pub struct RenderedArtboard {
    pub width: u32,
    pub height: u32,
    /// Straight (unpremultiplied) RGBA8, suitable for ImageData and PNG.
    pub rgba: Vec<u8>,
    pub warnings: Vec<String>,
}
impl RenderedArtboard {
    pub fn encode_png(&self) -> RenderResult<Vec<u8>> {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, self.width, self.height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder
                .write_header()
                .map_err(|e| RenderError::Raster(e.to_string()))?;
            writer
                .write_image_data(&self.rgba)
                .map_err(|e| RenderError::Raster(e.to_string()))?;
        }
        Ok(bytes)
    }
}

pub(crate) fn checked_size(width: f64, height: f64, max_pixels: u64) -> RenderResult<(u32, u32)> {
    if !width.is_finite()
        || !height.is_finite()
        || width <= 0.0
        || height <= 0.0
        || width > 8192.0
        || height > 8192.0
    {
        return Err(RenderError::InvalidScene(
            "Output dimensions must be finite, positive and at most 8192 px".into(),
        ));
    }
    let (w, h) = (width.ceil() as u32, height.ceil() as u32);
    if u64::from(w) * u64::from(h) > max_pixels.min(67_108_864) {
        return Err(RenderError::InvalidScene("Pixel budget exceeded".into()));
    }
    Ok((w, h))
}
