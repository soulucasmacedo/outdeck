//! OOXML adapter. Complex/backdrop-dependent effects flatten the smallest safe
//! root prefix, retaining editable text/shapes above that prefix.
use crate::{FidelityWarning, Result, SlideSize, dimensions, error, scene_raster};
use design_core::{
    BlendMode, FontStyle, ImageFit, ImageTreatment, LineJoin, Node, NodeKind, Paint,
    ResolvedArtboard, ResolvedScene, StrokeAlign, TextAlign, TextOverflow, VerticalAlign,
};
use design_renderer::{AssetStore, scene_artboard_svg};
use std::{
    collections::BTreeMap,
    io::{Cursor, Write},
};
use zip::{ZipWriter, write::SimpleFileOptions};

const A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P: &str = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
const EMU: f64 = 9525.0;
fn xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
fn emu(v: f64) -> i64 {
    (v * EMU).round() as i64
}
fn root_tree() -> &'static str {
    "<p:nvGrpSpPr><p:cNvPr id=\"1\" name=\"\"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"0\" cy=\"0\"/><a:chOff x=\"0\" y=\"0\"/><a:chExt cx=\"0\" cy=\"0\"/></a:xfrm></p:grpSpPr>"
}

struct Package {
    zip: ZipWriter<Cursor<Vec<u8>>>,
}
impl Package {
    fn new() -> Self {
        Self {
            zip: ZipWriter::new(Cursor::new(Vec::new())),
        }
    }
    fn add(&mut self, name: &str, bytes: impl AsRef<[u8]>) -> Result<()> {
        self.zip
            .start_file(
                name,
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated),
            )
            .map_err(|e| error("PPTX_ZIP", e.to_string()))?;
        self.zip
            .write_all(bytes.as_ref())
            .map_err(|e| error("PPTX_ZIP", e.to_string()))
    }
    fn finish(self) -> Result<Vec<u8>> {
        Ok(self
            .zip
            .finish()
            .map_err(|e| error("PPTX_ZIP", e.to_string()))?
            .into_inner())
    }
}

pub(crate) fn export(
    scene: &ResolvedScene,
    store: &AssetStore,
    resources: &BTreeMap<String, Vec<u8>>,
    scale: f32,
    slide_size: Option<&SlideSize>,
) -> Result<(Vec<u8>, Vec<FidelityWarning>, bool)> {
    let first = scene
        .artboards
        .first()
        .ok_or_else(|| error("EMPTY_DOCUMENT", "no artboards"))?;
    let (width, height) = slide_size
        .map(|s| (s.width, s.height))
        .unwrap_or((first.width, first.height));
    if !width.is_finite()
        || !height.is_finite()
        || !(96.0..=5376.0).contains(&width)
        || !(96.0..=5376.0).contains(&height)
    {
        return Err(error(
            "PPTX_SLIDE_SIZE",
            "PPTX target dimensions must be between 96 and 5376 px (1–56 in)",
        ));
    }
    let mut package = Package::new();
    let mut warnings = Vec::new();
    let mut hybrid = false;
    let mut overrides = String::new();
    let mut slides = String::new();
    let mut presentation_rels = String::new();
    let mut media_index = 0usize;
    for (index, board) in scene.artboards.iter().enumerate() {
        let slide = index + 1;
        // Validate/renderability before creating native OOXML; unsupported scene features fail.
        if scene_artboard_svg(scene, &board.id, store).is_err() {
            let (rw, rh) = dimensions(board.width, board.height, scale, None, None)?;
            let _ = scene_raster(scene, &board.id, rw, rh, scale, store)?;
        }
        let fit = (width / board.width).min(height / board.height);
        let ox = (width - board.width * fit) / 2.0;
        let oy = (height - board.height * fit) / 2.0;
        if (width - board.width).abs() > 0.001 || (height - board.height).abs() > 0.001 {
            warnings.push(FidelityWarning {code:"PPTX_UNIFORM_SLIDE_SIZE".into(),artboard_id:board.id.clone(),node_id:None,message:format!("Artboard {}×{} px was fitted inside the presentation's {}×{} px slide, preserving aspect ratio.",board.width,board.height,width,height)});
        }
        let mut shapes = String::from(root_tree());
        let mut rels = format!(
            "<Relationship Id=\"rIdLayout\" Type=\"{R}/slideLayout\" Target=\"../slideLayouts/slideLayout1.xml\"/>"
        );
        let mut shape_id = 2usize;
        // Gradients require a safe prefix even when the board has no child nodes.
        let background_complex = board
            .background
            .as_ref()
            .is_some_and(|p| !matches!(p, Paint::Solid { .. }));
        let last_complex = board.nodes.iter().rposition(|n| {
            !native(&n.node, resources, store) || requires_artboard_clip(&n.node, board)
        });
        let prefix = last_complex.map(|i| i + 1).unwrap_or(0);
        if background_complex || prefix > 0 {
            hybrid = true;
            let mut partial = scene.clone();
            let target = partial
                .artboards
                .iter_mut()
                .find(|b| b.id == board.id)
                .unwrap();
            target.nodes.truncate(prefix);
            let (rw, rh) = dimensions(board.width, board.height, scale, None, None)?;
            let pixels = scene_raster(&partial, &board.id, rw, rh, scale, store)?;
            let mut png = Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(pixels)
                .write_to(&mut png, image::ImageFormat::Png)
                .map_err(|e| error("PPTX_RASTER", e.to_string()))?;
            media_index += 1;
            let filename = format!("image{media_index}.png");
            let rid = format!("rIdImage{media_index}");
            package.add(&format!("ppt/media/{filename}"), png.into_inner())?;
            rels.push_str(&format!(
                "<Relationship Id=\"{rid}\" Type=\"{R}/image\" Target=\"../media/{filename}\"/>"
            ));
            shapes.push_str(&picture(
                shape_id,
                "Rendered effect region",
                &rid,
                ox,
                oy,
                board.width * fit,
                board.height * fit,
                0.0,
                None,
            ));
            shape_id += 1;
            warnings.push(FidelityWarning{code:"PPTX_SAFE_PREFIX_RASTERIZED".into(),artboard_id:board.id.clone(),node_id:prefix.checked_sub(1).map(|i|board.nodes[i].node.id.clone()),message:format!("Rasterized background and {prefix} root layer(s) through the last complex layer at {scale}×, including their real backdrop. Later supported layers remain editable.")});
        } else if let Some(paint) = &board.background {
            shapes.push_str(&background_shape(
                shape_id,
                paint,
                ox,
                oy,
                board.width * fit,
                board.height * fit,
            ));
            shape_id += 1;
        }
        for resolved in board.nodes.iter().skip(prefix) {
            let node = &resolved.node;
            if !node.visible {
                continue;
            }
            match &node.payload {
                NodeKind::Text { text } => {
                    shapes.push_str(&text_shape(shape_id, node, text, scene, fit, ox, oy)?)
                }
                NodeKind::Rect | NodeKind::Ellipse => {
                    shapes.push_str(&shape(shape_id, node, fit, ox, oy))
                }
                NodeKind::Image { image } => {
                    let data = resources
                        .get(&image.asset_id)
                        .or_else(|| store.bytes.get(&image.asset_id))
                        .ok_or_else(|| {
                            error(
                                "MISSING_ASSET",
                                format!("image {} requires supplied bytes", image.asset_id),
                            )
                        })?;
                    let pixels = image::load_from_memory(data)
                        .map_err(|e| error("INVALID_IMAGE", e.to_string()))?;
                    let iw = pixels.width() as f64;
                    let ih = pixels.height() as f64;
                    let mut buffer = Cursor::new(Vec::new());
                    pixels
                        .write_to(&mut buffer, image::ImageFormat::Png)
                        .map_err(|e| error("PPTX_IMAGE", e.to_string()))?;
                    media_index += 1;
                    let filename = format!("image{media_index}.png");
                    let rid = format!("rIdImage{media_index}");
                    package.add(&format!("ppt/media/{filename}"), buffer.into_inner())?;
                    rels.push_str(&format!("<Relationship Id=\"{rid}\" Type=\"{R}/image\" Target=\"../media/{filename}\"/>"));
                    let f = &node.frame;
                    let (mut x, mut y, mut w, mut h) =
                        (ox + f.x * fit, oy + f.y * fit, f.w * fit, f.h * fit);
                    let mut crop = None;
                    match image.fit {
                        ImageFit::Contain => {
                            let s = (w / iw).min(h / ih);
                            x += (w - iw * s) / 2.0;
                            y += (h - ih * s) / 2.0;
                            w = iw * s;
                            h = ih * s;
                        }
                        ImageFit::Cover => {
                            let s = (w / iw).max(h / ih);
                            let cx = (1.0 - w / (iw * s)) / 2.0;
                            let cy = (1.0 - h / (ih * s)) / 2.0;
                            crop = Some((cx, cy, cx, cy));
                        }
                        ImageFit::Stretch => {}
                    }
                    shapes.push_str(&picture(
                        shape_id,
                        &node.name,
                        &rid,
                        x,
                        y,
                        w,
                        h,
                        node.rotation,
                        crop,
                    ));
                }
                _ => {
                    return Err(error(
                        "PPTX_INTERNAL",
                        "unsupported layer was not assigned to raster prefix",
                    ));
                }
            }
            shape_id += 1;
        }
        if board
            .nodes
            .iter()
            .skip(prefix)
            .any(|n| matches!(n.node.payload, NodeKind::Text { .. }) && n.node.visible)
        {
            warnings.push(FidelityWarning{code:"PPTX_FONTS_REFERENCED".into(),artboard_id:board.id.clone(),node_id:None,message:"Editable text references its font family. Install the same fonts in the PowerPoint viewer; font embedding is not yet supported.".into()});
        }
        let content = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><p:sld xmlns:a=\"{A}\" xmlns:r=\"{R}\" xmlns:p=\"{P}\"><p:cSld name=\"{}\"><p:spTree>{shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>",
            xml(&board.name)
        );
        package.add(&format!("ppt/slides/slide{slide}.xml"), content)?;
        package.add(
            &format!("ppt/slides/_rels/slide{slide}.xml.rels"),
            format!("<Relationships xmlns=\"{REL}\">{rels}</Relationships>"),
        )?;
        overrides.push_str(&format!("<Override PartName=\"/ppt/slides/slide{slide}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slide+xml\"/>"));
        slides.push_str(&format!(
            "<p:sldId id=\"{}\" r:id=\"rIdSlide{slide}\"/>",
            255 + slide
        ));
        presentation_rels.push_str(&format!("<Relationship Id=\"rIdSlide{slide}\" Type=\"{R}/slide\" Target=\"slides/slide{slide}.xml\"/>"));
    }
    package.add("[Content_Types].xml",format!("<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Override PartName=\"/ppt/presentation.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml\"/><Override PartName=\"/ppt/slideMasters/slideMaster1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml\"/><Override PartName=\"/ppt/slideLayouts/slideLayout1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml\"/><Override PartName=\"/ppt/theme/theme1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.theme+xml\"/><Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/><Override PartName=\"/docProps/app.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.extended-properties+xml\"/>{overrides}</Types>"))?;
    package.add("_rels/.rels",format!("<Relationships xmlns=\"{REL}\"><Relationship Id=\"rId1\" Type=\"{R}/officeDocument\" Target=\"ppt/presentation.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/><Relationship Id=\"rId3\" Type=\"{R}/extended-properties\" Target=\"docProps/app.xml\"/></Relationships>"))?;
    package.add("ppt/presentation.xml",format!("<p:presentation xmlns:a=\"{A}\" xmlns:r=\"{R}\" xmlns:p=\"{P}\"><p:sldMasterIdLst><p:sldMasterId id=\"2147483648\" r:id=\"rIdMaster\"/></p:sldMasterIdLst><p:sldIdLst>{slides}</p:sldIdLst><p:sldSz cx=\"{}\" cy=\"{}\" type=\"custom\"/><p:notesSz cx=\"6858000\" cy=\"9144000\"/><p:defaultTextStyle/></p:presentation>",emu(width),emu(height)))?;
    package.add("ppt/_rels/presentation.xml.rels",format!("<Relationships xmlns=\"{REL}\"><Relationship Id=\"rIdMaster\" Type=\"{R}/slideMaster\" Target=\"slideMasters/slideMaster1.xml\"/>{presentation_rels}</Relationships>"))?;
    package.add("ppt/slideMasters/slideMaster1.xml",format!("<p:sldMaster xmlns:a=\"{A}\" xmlns:r=\"{R}\" xmlns:p=\"{P}\"><p:cSld name=\"OutDeck\"><p:spTree>{}</p:spTree></p:cSld><p:clrMap accent1=\"accent1\" accent2=\"accent2\" accent3=\"accent3\" accent4=\"accent4\" accent5=\"accent5\" accent6=\"accent6\" bg1=\"lt1\" bg2=\"lt2\" folHlink=\"folHlink\" hlink=\"hlink\" tx1=\"dk1\" tx2=\"dk2\"/><p:sldLayoutIdLst><p:sldLayoutId id=\"2147483649\" r:id=\"rIdLayout\"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>",root_tree()))?;
    package.add("ppt/slideMasters/_rels/slideMaster1.xml.rels",format!("<Relationships xmlns=\"{REL}\"><Relationship Id=\"rIdLayout\" Type=\"{R}/slideLayout\" Target=\"../slideLayouts/slideLayout1.xml\"/><Relationship Id=\"rIdTheme\" Type=\"{R}/theme\" Target=\"../theme/theme1.xml\"/></Relationships>"))?;
    package.add("ppt/slideLayouts/slideLayout1.xml",format!("<p:sldLayout xmlns:a=\"{A}\" xmlns:r=\"{R}\" xmlns:p=\"{P}\" type=\"blank\" preserve=\"1\"><p:cSld name=\"Blank\"><p:spTree>{}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>",root_tree()))?;
    package.add("ppt/slideLayouts/_rels/slideLayout1.xml.rels",format!("<Relationships xmlns=\"{REL}\"><Relationship Id=\"rIdMaster\" Type=\"{R}/slideMaster\" Target=\"../slideMasters/slideMaster1.xml\"/></Relationships>"))?;
    package.add("ppt/theme/theme1.xml", theme())?;
    package.add("docProps/core.xml",format!("<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\"><dc:title>{}</dc:title><dc:creator>OutDeck</dc:creator><dc:description>Source document {} version {}; scene-first hybrid export.</dc:description></cp:coreProperties>",xml(&scene.document_id),xml(&scene.document_id),scene.version))?;
    package.add("docProps/app.xml",format!("<Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\"><Application>OutDeck</Application><Slides>{}</Slides><PresentationFormat>Custom</PresentationFormat></Properties>",scene.artboards.len()))?;
    Ok((package.finish()?, warnings, hybrid))
}

fn native(node: &Node, resources: &BTreeMap<String, Vec<u8>>, store: &AssetStore) -> bool {
    if !node.visible {
        return true;
    }
    let s = &node.style;
    if s.blend_mode != BlendMode::Normal
        || !s.effects.is_empty()
        || s.fills.len() > 1
        || s.fills.iter().any(|p| !matches!(p, Paint::Solid { .. }))
    {
        return false;
    }
    if s.stroke.as_ref().is_some_and(|s| {
        !matches!(s.paint, Paint::Solid { .. })
            || s.align != StrokeAlign::Center
            || !s.dash.is_empty()
            || s.join != LineJoin::Miter
    }) {
        return false;
    }
    let r = s.corner_radii;
    let uniform =
        (r.tl - r.tr).abs() < 0.001 && (r.tl - r.br).abs() < 0.001 && (r.tl - r.bl).abs() < 0.001;
    match &node.payload {
        NodeKind::Rect => uniform,
        NodeKind::Ellipse => true,
        NodeKind::Text { text } => {
            r.tl == 0.0
                && r.tr == 0.0
                && r.br == 0.0
                && r.bl == 0.0
                && text.runs.iter().all(|r| {
                    r.fill
                        .as_ref()
                        .is_none_or(|p| matches!(p, Paint::Solid { .. }))
                })
        }
        NodeKind::Image { image } => {
            // SVG assets are renderable by the canonical scene renderer, but
            // image::load_from_memory only decodes raster formats. Route them
            // through the existing safe-prefix compositor instead of failing
            // after approval or losing crop, layering and real backdrop.
            let raster = resources
                .get(&image.asset_id)
                .or_else(|| store.bytes.get(&image.asset_id))
                .is_some_and(|bytes| image::guess_format(bytes).is_ok());
            raster
                && s.opacity == 1.0
                && s.fills.is_empty()
                && s.stroke.is_none()
                && r.tl == 0.0
                && r.tr == 0.0
                && r.br == 0.0
                && r.bl == 0.0
                && image.crop.is_none()
                && image.treatment == ImageTreatment::Original
        }
        _ => false,
    }
}

fn requires_artboard_clip(node: &Node, board: &ResolvedArtboard) -> bool {
    if !node.visible || !board.clip_content {
        return false;
    }
    let f = &node.frame;
    let half_stroke = node.style.stroke.as_ref().map_or(0.0, |s| s.width / 2.0);
    let angle = node.rotation.to_radians();
    let w = f.w * angle.cos().abs() + f.h * angle.sin().abs() + 2.0 * half_stroke;
    let h = f.w * angle.sin().abs() + f.h * angle.cos().abs() + 2.0 * half_stroke;
    let cx = f.x + f.w / 2.0;
    let cy = f.y + f.h / 2.0;
    cx - w / 2.0 < 0.0
        || cy - h / 2.0 < 0.0
        || cx + w / 2.0 > board.width
        || cy + h / 2.0 > board.height
}

fn color(paint: &Paint, opacity: f64) -> String {
    match paint {
        Paint::Solid { color } => format!(
            "<a:solidFill><a:srgbClr val=\"{:02X}{:02X}{:02X}\"><a:alpha val=\"{}\"/></a:srgbClr></a:solidFill>",
            (color[0] * 255.0).round() as u8,
            (color[1] * 255.0).round() as u8,
            (color[2] * 255.0).round() as u8,
            ((color[3] as f64 * opacity) * 100000.0).round() as i64
        ),
        _ => "<a:noFill/>".into(),
    }
}
fn style(node: &Node) -> String {
    let fill = node
        .style
        .fills
        .first()
        .map(|p| color(p, node.style.opacity))
        .unwrap_or_else(|| "<a:noFill/>".into());
    let stroke = node
        .style
        .stroke
        .as_ref()
        .map(|s| {
            format!(
                "<a:ln w=\"{}\">{}</a:ln>",
                emu(s.width),
                color(&s.paint, node.style.opacity)
            )
        })
        .unwrap_or_else(|| "<a:ln><a:noFill/></a:ln>".into());
    format!("{fill}{stroke}")
}
fn xfrm(node: &Node, fit: f64, ox: f64, oy: f64) -> String {
    format!(
        "<a:xfrm rot=\"{}\"><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm>",
        (node.rotation * 60000.0).round() as i64,
        emu(ox + node.frame.x * fit),
        emu(oy + node.frame.y * fit),
        emu(node.frame.w * fit),
        emu(node.frame.h * fit)
    )
}
fn shape(id: usize, node: &Node, fit: f64, ox: f64, oy: f64) -> String {
    let r = node.style.corner_radii.tl;
    let geom = if matches!(node.payload, NodeKind::Ellipse) {
        "<a:prstGeom prst=\"ellipse\"><a:avLst/></a:prstGeom>".into()
    } else if r > 0.0 {
        format!(
            "<a:prstGeom prst=\"roundRect\"><a:avLst><a:gd name=\"adj\" fmla=\"val {}\"/></a:avLst></a:prstGeom>",
            (r / node.frame.w.min(node.frame.h) * 100000.0)
                .clamp(0.0, 50000.0)
                .round() as i64
        )
    } else {
        "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>".into()
    };
    // Stroke dimensions scale with the fitted artboard.
    let mut styled = node.clone();
    if let Some(stroke) = &mut styled.style.stroke {
        stroke.width *= fit;
    }
    format!(
        "<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{}\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{}{geom}{}</p:spPr></p:sp>",
        xml(&node.name),
        xfrm(node, fit, ox, oy),
        style(&styled)
    )
}
fn background_shape(id: usize, paint: &Paint, x: f64, y: f64, w: f64, h: f64) -> String {
    format!(
        "<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"Artboard background\"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>{}<a:ln><a:noFill/></a:ln></p:spPr></p:sp>",
        emu(x),
        emu(y),
        emu(w),
        emu(h),
        color(paint, 1.0)
    )
}

fn picture(
    id: usize,
    name: &str,
    rid: &str,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    rotation: f64,
    crop: Option<(f64, f64, f64, f64)>,
) -> String {
    let crop = crop
        .map(|(l, t, r, b)| {
            format!(
                "<a:srcRect l=\"{}\" t=\"{}\" r=\"{}\" b=\"{}\"/>",
                (l * 100000.0).round() as i64,
                (t * 100000.0).round() as i64,
                (r * 100000.0).round() as i64,
                (b * 100000.0).round() as i64
            )
        })
        .unwrap_or_default();
    format!(
        "<p:pic><p:nvPicPr><p:cNvPr id=\"{id}\" name=\"{}\"/><p:cNvPicPr><a:picLocks noChangeAspect=\"1\"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed=\"{rid}\"/>{crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm rot=\"{}\"><a:off x=\"{}\" y=\"{}\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></p:spPr></p:pic>",
        xml(name),
        (rotation * 60000.0).round() as i64,
        emu(x),
        emu(y),
        emu(w),
        emu(h)
    )
}

fn text_shape(
    id: usize,
    node: &Node,
    text: &design_core::TextData,
    scene: &ResolvedScene,
    fit: f64,
    ox: f64,
    oy: f64,
) -> Result<String> {
    let align = match text.align {
        TextAlign::Left => "l",
        TextAlign::Center => "ctr",
        TextAlign::Right => "r",
        TextAlign::Justify => "just",
    };
    let anchor = match text.vertical_align {
        VerticalAlign::Top => "t",
        VerticalAlign::Middle => "ctr",
        VerticalAlign::Bottom => "b",
    };
    // DrawingML body properties represent rectangular text clipping natively.
    let overflow = match text.overflow {
        TextOverflow::Clip => "clip",
        TextOverflow::Visible => "overflow",
    };
    let mut paragraphs = String::new();
    let mut runs = String::new();
    let pstart = format!(
        "<a:p><a:pPr algn=\"{align}\"><a:lnSpc><a:spcPct val=\"{}\"/></a:lnSpc><a:spcBef><a:spcPts val=\"0\"/></a:spcBef><a:spcAft><a:spcPts val=\"0\"/></a:spcAft></a:pPr>",
        (text.line_height * 100000.0).round() as i64
    );
    for (run_index, run) in text.runs.iter().enumerate() {
        let font = scene
            .fonts
            .get(&run.font_id)
            .ok_or_else(|| error("MISSING_FONT", format!("font {} missing", run.font_id)))?;
        let fill = run
            .fill
            .as_ref()
            .or_else(|| node.style.fills.first())
            .map(|p| color(p, node.style.opacity))
            .unwrap_or_else(|| {
                color(
                    &Paint::Solid {
                        color: [0.0, 0.0, 0.0, 1.0],
                    },
                    node.style.opacity,
                )
            });
        let span = node.metadata.get("outdeck.textSpans").filter(|value| value["version"] == 1).and_then(|value| value.get("runs")).and_then(|runs| runs.get(run_index));
        let underline = if span.and_then(|value| value.get("underline")).and_then(|value| value.as_bool()) == Some(true) { " u=\"sng\"" } else { "" };
        let strike = if span.and_then(|value| value.get("strikethrough")).and_then(|value| value.as_bool()) == Some(true) { " strike=\"sngStrike\"" } else { "" };
        let props = format!(
            "<a:rPr lang=\"pt-BR\" sz=\"{}\" spc=\"{}\" b=\"{}\" i=\"{}\"{underline}{strike}>{fill}<a:latin typeface=\"{}\"/><a:ea typeface=\"{}\"/><a:cs typeface=\"{}\"/></a:rPr>",
            (run.font_size * fit * 75.0).round() as i64,
            (run.letter_spacing * fit * 75.0).round() as i64,
            if font.weight >= 600 { 1 } else { 0 },
            if font.style == FontStyle::Italic {
                1
            } else {
                0
            },
            xml(&font.family),
            xml(&font.family),
            xml(&font.family)
        );
        for (i, part) in run.text.split('\n').enumerate() {
            if i > 0 {
                paragraphs.push_str(&format!(
                    "{pstart}{runs}<a:endParaRPr lang=\"pt-BR\"/></a:p>"
                ));
                runs.clear();
            }
            runs.push_str(&format!(
                "<a:r>{props}<a:t xml:space=\"preserve\">{}</a:t></a:r>",
                xml(part)
            ));
        }
    }
    paragraphs.push_str(&format!(
        "{pstart}{runs}<a:endParaRPr lang=\"pt-BR\"/></a:p>"
    ));
    let mut styled = node.clone();
    if let Some(stroke) = &mut styled.style.stroke {
        stroke.width *= fit;
    }
    Ok(format!(
        "<p:sp><p:nvSpPr><p:cNvPr id=\"{id}\" name=\"{}\"/><p:cNvSpPr txBox=\"1\"/><p:nvPr/></p:nvSpPr><p:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom>{}</p:spPr><p:txBody><a:bodyPr wrap=\"{}\" vertOverflow=\"{overflow}\" horzOverflow=\"{overflow}\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" anchor=\"{anchor}\"><a:noAutofit/></a:bodyPr><a:lstStyle/>{paragraphs}</p:txBody></p:sp>",
        xml(&node.name),
        xfrm(node, fit, ox, oy),
        style(&styled),
        if text.wrap { "square" } else { "none" }
    ))
}

fn theme() -> String {
    let colors = [
        ("dk1", "262B26"),
        ("lt1", "FFFFFF"),
        ("dk2", "505A44"),
        ("lt2", "F4F0E6"),
        ("accent1", "56663F"),
        ("accent2", "D98A61"),
        ("accent3", "A5B18B"),
        ("accent4", "E6C66A"),
        ("accent5", "6B80A2"),
        ("accent6", "9F7D9D"),
        ("hlink", "0563C1"),
        ("folHlink", "954F72"),
    ]
    .iter()
    .map(|(n, c)| format!("<a:{n}><a:srgbClr val=\"{c}\"/></a:{n}>"))
    .collect::<String>();
    let fill = "<a:solidFill><a:schemeClr val=\"phClr\"/></a:solidFill>";
    format!(
        "<a:theme xmlns:a=\"{A}\" name=\"OutDeck\"><a:themeElements><a:clrScheme name=\"OutDeck\">{colors}</a:clrScheme><a:fontScheme name=\"OutDeck\"><a:majorFont><a:latin typeface=\"Manrope\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:majorFont><a:minorFont><a:latin typeface=\"Manrope\"/><a:ea typeface=\"\"/><a:cs typeface=\"\"/></a:minorFont></a:fontScheme><a:fmtScheme name=\"OutDeck\"><a:fillStyleLst>{fill}{fill}{fill}</a:fillStyleLst><a:lnStyleLst><a:ln w=\"9525\">{fill}</a:ln><a:ln w=\"19050\">{fill}</a:ln><a:ln w=\"28575\">{fill}</a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst>{fill}{fill}{fill}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>"
    )
}
