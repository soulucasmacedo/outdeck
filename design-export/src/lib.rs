//! Scene-first exports. PPTX is an output adapter, never a raster/PDF intermediate.
mod pptx;

use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_core::{DesignDocument, Paint, ResolvedScene, resolve_document};
use design_renderer::{AssetStore, RenderOptions, render_scene_cpu, scene_artboard_svg};
use image::{DynamicImage, ImageFormat};
use pdf_writer::{Content, Finish, Name, Pdf, Rect, Ref, TextStr};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    io::Cursor,
};

pub type Result<T> = std::result::Result<T, ExportError>;

#[derive(Debug, thiserror::Error)]
#[error("{code}: {message}")]
pub struct ExportError {
    pub code: &'static str,
    pub message: String,
}
pub(crate) fn error(code: &'static str, message: impl Into<String>) -> ExportError {
    ExportError {
        code,
        message: message.into(),
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    #[serde(alias = "jpg")]
    Jpeg,
    Webp,
    Svg,
    Pdf,
    Pptx,
    Outdeck,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExportRequest {
    pub document: DesignDocument,
    pub format: Format,
    #[serde(default)]
    pub artboard_ids: Vec<String>,
    #[serde(default = "one")]
    pub scale: f32,
    /// Override artboard background with #RRGGBB, #RRGGBBAA, or transparent.
    pub background: Option<String>,
    #[serde(default = "quality")]
    pub quality: u8,
    /// Resource IDs to base64 bytes. All resources are supplied; exports never fetch URLs/files.
    #[serde(default)]
    pub assets: BTreeMap<String, String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub slide_size: Option<SlideSize>,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SlideSize {
    pub width: f64,
    pub height: f64,
}
fn one() -> f32 {
    1.0
}
fn quality() -> u8 {
    90
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FidelityWarning {
    pub code: String,
    pub artboard_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct ExportReceipt {
    pub content_type: &'static str,
    pub extension: &'static str,
    pub bytes: usize,
    pub sha256: String,
    pub source_document_id: String,
    pub source_version: u64,
    pub artboard_ids: Vec<String>,
    /// raster, vector, hybrid, editable, or native_document.
    pub fidelity: &'static str,
    pub warnings: Vec<FidelityWarning>,
}
pub struct ExportedFile {
    pub data: Vec<u8>,
    pub receipt: ExportReceipt,
}

/// Execute an export after validating and resolving the same canonical document as the editor.
pub fn export(request: &ExportRequest) -> Result<ExportedFile> {
    if !request.scale.is_finite() || !(0.1..=8.0).contains(&request.scale) {
        return Err(error(
            "INVALID_SCALE",
            "scale must be finite and between 0.1 and 8",
        ));
    }
    if request.quality == 0 || request.quality > 100 {
        return Err(error("INVALID_QUALITY", "quality must be 1..100"));
    }
    if request.width.is_some() != request.height.is_some() {
        return Err(error(
            "INVALID_DIMENSIONS",
            "width and height must be supplied together",
        ));
    }
    let mut scene = resolve_document(&request.document)
        .map_err(|e| error("INVALID_DOCUMENT", e.to_string()))?;
    if request.format != Format::Outdeck {
        select_artboards(&mut scene, &request.artboard_ids)?;
    }
    if request.slide_size.is_some() && request.format != Format::Pptx {
        return Err(error("INVALID_OPTIONS", "slide_size only applies to PPTX"));
    }
    if let Some(background) = &request.background {
        let paint = parse_background(background)?;
        for artboard in &mut scene.artboards {
            artboard.background = paint.clone();
        }
    }
    let mut resources = BTreeMap::new();
    let mut decoded_bytes = 0usize;
    for (id, data) in &request.assets {
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| error("INVALID_ASSET", format!("asset {id} is not valid base64")))?;
        decoded_bytes += bytes.len();
        if decoded_bytes > 128 * 1024 * 1024 {
            return Err(error("ASSET_LIMIT", "decoded resources exceed 128 MiB"));
        }
        resources.insert(id.clone(), bytes);
    }
    let store = make_asset_store(&resources);
    let mut warnings = Vec::new();
    let (data, mime, extension, fidelity) = match request.format {
        Format::Outdeck => {
            if !request.artboard_ids.is_empty()
                || request.background.is_some()
                || request.width.is_some()
            {
                return Err(error(
                    "NATIVE_DOCUMENT_OPTIONS",
                    ".outdeck preserves the entire document; selection/background/dimensions are not applicable",
                ));
            }
            (
                serde_json::to_vec_pretty(&request.document)
                    .map_err(|e| error("SERIALIZATION", e.to_string()))?,
                "application/vnd.outdeck+json",
                "outdeck",
                "native_document",
            )
        }
        Format::Pptx => {
            if request.width.is_some() {
                return Err(error(
                    "PPTX_DIMENSIONS",
                    "PPTX uses original artboard dimensions; width/height only apply to raster and SVG exports",
                ));
            }
            let (data, w, hybrid) = pptx::export(
                &scene,
                &store,
                &resources,
                request.scale,
                request.slide_size.as_ref(),
            )?;
            warnings.extend(w);
            (
                data,
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                "pptx",
                if hybrid { "hybrid" } else { "editable" },
            )
        }
        Format::Pdf => {
            if request.width.is_some() {
                return Err(error(
                    "PDF_DIMENSIONS",
                    "PDF pages retain artboard physical dimensions at 96 px/in",
                ));
            }
            let data = pdf(&scene, &store, &resources, request.scale, &mut warnings)?;
            let fidelity = if warnings
                .iter()
                .any(|w| w.code == "PDF_FILTER_RASTERIZED" || w.code == "PDF_ARTBOARD_RASTERIZED")
            {
                "hybrid"
            } else {
                "vector"
            };
            (data, "application/pdf", "pdf", fidelity)
        }
        format => {
            if scene.artboards.len() != 1 {
                return Err(error(
                    "SELECT_ONE_ARTBOARD",
                    "PNG/JPEG/WebP/SVG require exactly one selected artboard",
                ));
            }
            let artboard = &scene.artboards[0];
            let (width, height) = dimensions(
                artboard.width,
                artboard.height,
                request.scale,
                request.width,
                request.height,
            )?;
            if format == Format::Svg {
                let svg = portable_svg(
                    &scene,
                    &artboard.id,
                    &store,
                    request.scale,
                    "SVG",
                    &mut warnings,
                )?;
                // Outlining text makes SVG portable without relying on machine fonts or CSS font loading.
                let outlined =
                    svg_tree(&svg, &store)?.to_string(&resvg::usvg::WriteOptions::default());
                if svg.contains("<text") {
                    warnings.push(FidelityWarning {code:"SVG_TEXT_OUTLINED".into(),artboard_id:artboard.id.clone(),node_id:None,message:"Text was converted to vector outlines using the explicit font catalog for portable SVG rendering.".into()});
                }
                let svg = resize_svg(&outlined, artboard.width, artboard.height, width, height);
                let fidelity = if warnings.iter().any(|w| w.code == "SVG_ARTBOARD_RASTERIZED") {
                    "hybrid"
                } else {
                    "vector"
                };
                (svg.into_bytes(), "image/svg+xml", "svg", fidelity)
            } else {
                let rgba =
                    scene_raster(&scene, &artboard.id, width, height, request.scale, &store)?;
                let mut bytes = Cursor::new(Vec::new());
                match format {
                    Format::Png => DynamicImage::ImageRgba8(rgba)
                        .write_to(&mut bytes, ImageFormat::Png)
                        .map_err(|e| error("ENCODING", e.to_string()))?,
                    Format::Webp => {
                        warnings.push(FidelityWarning {
                            code: "WEBP_LOSSLESS".into(),
                            artboard_id: artboard.id.clone(),
                            node_id: None,
                            message: "WebP uses lossless encoding; quality only applies to JPEG."
                                .into(),
                        });
                        DynamicImage::ImageRgba8(rgba)
                            .write_to(&mut bytes, ImageFormat::WebP)
                            .map_err(|e| error("ENCODING", e.to_string()))?;
                    }
                    Format::Jpeg => {
                        let mut rgb = image::RgbImage::new(width, height);
                        for (x, y, pixel) in rgba.enumerate_pixels() {
                            let a = pixel[3] as f32 / 255.0;
                            rgb.put_pixel(
                                x,
                                y,
                                image::Rgb([0, 1, 2].map(|i| {
                                    (pixel[i] as f32 * a + 255.0 * (1.0 - a)).round() as u8
                                })),
                            );
                        }
                        image::codecs::jpeg::JpegEncoder::new_with_quality(
                            &mut bytes,
                            request.quality,
                        )
                        .encode_image(&rgb)
                        .map_err(|e| error("ENCODING", e.to_string()))?;
                        warnings.push(FidelityWarning {
                            code: "JPEG_OPAQUE".into(),
                            artboard_id: artboard.id.clone(),
                            node_id: None,
                            message:
                                "JPEG is opaque; transparent pixels were composited over white."
                                    .into(),
                        });
                    }
                    _ => unreachable!(),
                }
                let (mime, ext) = match format {
                    Format::Png => ("image/png", "png"),
                    Format::Jpeg => ("image/jpeg", "jpeg"),
                    _ => ("image/webp", "webp"),
                };
                (bytes.into_inner(), mime, ext, "raster")
            }
        }
    };
    let receipt = ExportReceipt {
        content_type: mime,
        extension,
        bytes: data.len(),
        sha256: format!("{:x}", Sha256::digest(&data)),
        source_document_id: scene.document_id.clone(),
        source_version: scene.version,
        artboard_ids: scene.artboards.iter().map(|b| b.id.clone()).collect(),
        fidelity,
        warnings,
    };
    Ok(ExportedFile { data, receipt })
}

fn select_artboards(scene: &mut ResolvedScene, ids: &[String]) -> Result<()> {
    if ids.is_empty() {
        if scene.artboards.is_empty() {
            return Err(error("EMPTY_DOCUMENT", "document has no artboards"));
        }
        return Ok(());
    }
    let mut seen = HashSet::new();
    let mut selected = Vec::new();
    for id in ids {
        if !seen.insert(id) {
            return Err(error(
                "DUPLICATE_ARTBOARD",
                format!("artboard {id} selected twice"),
            ));
        }
        selected.push(
            scene
                .artboards
                .iter()
                .find(|b| &b.id == id)
                .cloned()
                .ok_or_else(|| {
                    error(
                        "ARTBOARD_NOT_FOUND",
                        format!("artboard {id} does not exist"),
                    )
                })?,
        );
    }
    scene.artboards = selected;
    Ok(())
}

pub(crate) fn dimensions(
    w: f64,
    h: f64,
    scale: f32,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<(u32, u32)> {
    let width = width.unwrap_or_else(|| (w * scale as f64).round() as u32);
    let height = height.unwrap_or_else(|| (h * scale as f64).round() as u32);
    if width == 0
        || height == 0
        || width > 8192
        || height > 8192
        || width as u64 * height as u64 > 64_000_000
    {
        return Err(error(
            "PIXEL_LIMIT",
            "export must be nonempty, <=8192 per side and <=64 million pixels",
        ));
    }
    Ok((width, height))
}

pub(crate) fn parse_background(s: &str) -> Result<Option<Paint>> {
    if s == "transparent" {
        return Ok(None);
    }
    let s = s.strip_prefix('#').ok_or_else(|| {
        error(
            "INVALID_BACKGROUND",
            "use #RRGGBB, #RRGGBBAA, or transparent",
        )
    })?;
    if (s.len() != 6 && s.len() != 8) || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(error(
            "INVALID_BACKGROUND",
            "use #RRGGBB, #RRGGBBAA, or transparent",
        ));
    }
    let mut c = [0.0, 0.0, 0.0, 1.0];
    for (i, channel) in c.iter_mut().enumerate().take(s.len() / 2) {
        *channel = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16)
            .map_err(|_| error("INVALID_BACKGROUND", "invalid hexadecimal color"))?
            as f32
            / 255.0;
    }
    Ok(Some(Paint::Solid { color: c }))
}

fn resize_svg(svg: &str, w: f64, h: f64, width: u32, height: u32) -> String {
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{width}\" height=\"{height}\" viewBox=\"0 0 {w} {h}\"><g>{svg}</g></svg>"
    )
}

fn make_asset_store(resources: &BTreeMap<String, Vec<u8>>) -> AssetStore {
    let mut store = AssetStore::default();
    for (id, bytes) in resources {
        store.insert(id.clone(), bytes.clone());
    }
    store
}

pub(crate) fn svg_tree(svg: &str, store: &AssetStore) -> Result<resvg::usvg::Tree> {
    let mut options = resvg::usvg::Options::default();
    // Deliberately no system font/network/file lookup. Renderer owns the explicit font catalog.
    options.fontdb = store.font_database();
    resvg::usvg::Tree::from_str(svg, &options).map_err(|e| error("INVALID_SVG", e.to_string()))
}

pub(crate) fn scene_raster(
    scene: &ResolvedScene,
    artboard_id: &str,
    width: u32,
    height: u32,
    _scale: f32,
    store: &AssetStore,
) -> Result<image::RgbaImage> {
    let board = scene
        .artboards
        .iter()
        .find(|b| b.id == artboard_id)
        .ok_or_else(|| error("ARTBOARD_NOT_FOUND", artboard_id))?;
    let scale = (width as f64 / board.width).min(height as f64 / board.height) as f32;
    let image = render_scene_cpu(
        scene,
        &RenderOptions {
            artboard_id: Some(artboard_id.into()),
            scale,
            max_pixels: 64_000_000,
        },
        store,
    )
    .map_err(|e| error("UNSUPPORTED_SCENE", e.to_string()))?;
    let rgba = image::RgbaImage::from_raw(image.width, image.height, image.rgba)
        .ok_or_else(|| error("ENCODING", "renderer returned invalid RGBA length"))?;
    if rgba.dimensions() == (width, height) {
        return Ok(rgba);
    }
    let fit = (width as f64 / image.width as f64).min(height as f64 / image.height as f64);
    let w = (image.width as f64 * fit).round().max(1.0) as u32;
    let h = (image.height as f64 * fit).round().max(1.0) as u32;
    let resized = image::imageops::resize(&rgba, w, h, image::imageops::FilterType::Lanczos3);
    let mut output = image::RgbaImage::new(width, height);
    image::imageops::overlay(
        &mut output,
        &resized,
        ((width - w) / 2) as i64,
        ((height - h) / 2) as i64,
    );
    Ok(output)
}

pub(crate) fn portable_svg(
    scene: &ResolvedScene,
    artboard_id: &str,
    store: &AssetStore,
    scale: f32,
    format: &str,
    warnings: &mut Vec<FidelityWarning>,
) -> Result<String> {
    match scene_artboard_svg(scene, artboard_id, store) {
        Ok(svg) => Ok(svg),
        Err(svg_error) => {
            // Conditional backdrop effects have no faithful SVG equivalent. Bake the complete
            // artboard through the shared CPU compositor, including every dependent backdrop.
            let board = scene
                .artboards
                .iter()
                .find(|b| b.id == artboard_id)
                .ok_or_else(|| error("ARTBOARD_NOT_FOUND", artboard_id))?;
            let (width, height) = dimensions(board.width, board.height, scale, None, None)?;
            let image = scene_raster(scene, artboard_id, width, height, scale, store)?;
            let mut png = Cursor::new(Vec::new());
            DynamicImage::ImageRgba8(image)
                .write_to(&mut png, ImageFormat::Png)
                .map_err(|e| error("ENCODING", e.to_string()))?;
            warnings.push(FidelityWarning{code:format!("{format}_ARTBOARD_RASTERIZED"),artboard_id:artboard_id.into(),node_id:None,message:format!("Artboard was rasterized at {scale}× with its complete backdrop because this vector target cannot represent: {svg_error}")});
            Ok(format!(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\"><image width=\"{}\" height=\"{}\" xlink:href=\"data:image/png;base64,{}\"/></svg>",
                board.width,
                board.height,
                board.width,
                board.height,
                board.width,
                board.height,
                STANDARD.encode(png.into_inner())
            ))
        }
    }
}

fn pdf(
    scene: &ResolvedScene,
    store: &AssetStore,
    _resources: &BTreeMap<String, Vec<u8>>,
    scale: f32,
    warnings: &mut Vec<FidelityWarning>,
) -> Result<Vec<u8>> {
    let mut alloc = Ref::new(1);
    let catalog = alloc.bump();
    let pages = alloc.bump();
    let info = alloc.bump();
    let mut pdf = Pdf::new();
    pdf.catalog(catalog).pages(pages);
    pdf.document_info(info)
        .producer(TextStr("OutDeck scene-first exporter"));
    let mut page_ids = Vec::new();
    for board in &scene.artboards {
        let svg = portable_svg(scene, &board.id, store, scale, "PDF", warnings)?;
        if svg.contains("<filter") {
            warnings.push(FidelityWarning { code:"PDF_FILTER_RASTERIZED".into(), artboard_id:board.id.clone(), node_id:None, message:"SVG filter regions are rasterized by the PDF adapter; other paths and text remain vector.".into() });
        }
        let tree = svg_tree(&svg, store)?;
        let options = svg2pdf::ConversionOptions {
            raster_scale: scale,
            ..Default::default()
        };
        let (chunk, id) = svg2pdf::to_chunk(&tree, options)
            .map_err(|e| error("PDF_CONVERSION", e.to_string()))?;
        let mut mapping = HashMap::new();
        let chunk = chunk.renumber(|old| *mapping.entry(old).or_insert_with(|| alloc.bump()));
        let root = *mapping
            .get(&id)
            .ok_or_else(|| error("PDF_CONVERSION", "missing root XObject"))?;
        let page_id = alloc.bump();
        let content_id = alloc.bump();
        page_ids.push(page_id);
        let width = board.width as f32 * 0.75;
        let height = board.height as f32 * 0.75;
        let mut page = pdf.page(page_id);
        page.parent(pages)
            .media_box(Rect::new(0.0, 0.0, width, height))
            .contents(content_id);
        page.resources().x_objects().pair(Name(b"Scene"), root);
        page.finish();
        let mut content = Content::new();
        content
            .transform([width, 0.0, 0.0, height, 0.0, 0.0])
            .x_object(Name(b"Scene"));
        pdf.stream(content_id, &content.finish());
        pdf.extend(&chunk);
    }
    pdf.pages(pages)
        .kids(page_ids.iter().copied())
        .count(page_ids.len() as i32);
    Ok(pdf.finish())
}
