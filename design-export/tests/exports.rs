use base64::{Engine as _, engine::general_purpose::STANDARD};
use design_core::{DesignDocument, create_document};
use outdeck_design_export::{ExportRequest, Format, export};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
};

fn fixture() -> DesignDocument {
    let mut d = create_document("doc:test".into(), "Export fidelity".into()).unwrap();
    d.version = 7;
    d.artboards.push(serde_json::from_value(json!({"id":"board:1","name":"Presentation","frame":{"x":300,"y":100,"w":640,"h":360},"background":{"type":"solid","color":[1,1,1,1]}})).unwrap());
    for node in [
        json!({"id":"node:rect","artboard_id":"board:1","name":"Editable green card","kind":"rect","frame":{"x":20,"y":20,"w":160,"h":110},"z_index":0,"style":{"fills":[{"type":"solid","color":[0.2,0.6,0.4,1]}],"corner_radii":{"tl":14,"tr":14,"br":14,"bl":14}}}),
        json!({"id":"node:ellipse","artboard_id":"board:1","name":"Editable circle","kind":"ellipse","frame":{"x":400,"y":50,"w":60,"h":60},"z_index":1,"style":{"fills":[{"type":"solid","color":[0.9,0.4,0.2,1]}]}}),
        json!({"id":"node:text","artboard_id":"board:1","name":"Editable title","kind":"text","frame":{"x":20,"y":180,"w":590,"h":100},"z_index":10,"text":{"runs":[{"text":"OutDeck — cena livre","font_id":"font:manrope","font_size":30,"fill":{"type":"solid","color":[0.1,0.1,0.1,1]}}],"wrap":false,"line_height":1.2}}),
    ] {
        let node: design_core::Node = serde_json::from_value(node).unwrap();
        d.nodes.insert(node.id.clone(), node);
    }
    d
}
fn request(format: Format) -> ExportRequest {
    ExportRequest {
        document: fixture(),
        format,
        artboard_ids: vec!["board:1".into()],
        scale: 1.0,
        background: None,
        quality: 90,
        assets: BTreeMap::new(),
        width: None,
        height: None,
        slide_size: None,
    }
}
fn add_node(d: &mut DesignDocument, node: Value) {
    let n: design_core::Node = serde_json::from_value(node).unwrap();
    d.nodes.insert(n.id.clone(), n);
}
fn zip_xml(bytes: &[u8], name: &str) -> String {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
    let mut s = String::new();
    zip.by_name(name).unwrap().read_to_string(&mut s).unwrap();
    s
}

#[test]
fn rich_text_underline_and_strike_are_editable_in_pptx() {
    let mut r=request(Format::Pptx);
    r.document.nodes.get_mut("node:text").unwrap().metadata.insert("outdeck.textSpans".into(),json!({"version":1,"runs":[{"underline":true,"strikethrough":true}]}));
    let artifact=export(&r).unwrap();
    let xml=zip_xml(&artifact.data,"ppt/slides/slide1.xml");
    assert!(xml.contains("u=\"sng\""));assert!(xml.contains("strike=\"sngStrike\""));
}

// lopdf's page extract_text currently ignores "Do" Form XObjects. Follow those
// resources explicitly so this checks actual embedded text/CMaps, not a visual proxy.
fn pdf_text(
    pdf: &lopdf::Document,
    resources: &lopdf::Dictionary,
    bytes: &[u8],
    depth: usize,
) -> String {
    assert!(depth < 32, "cyclic PDF forms");
    let dictionary = |object| pdf.dereference(object).unwrap().1.as_dict().unwrap();
    let fonts = resources.get(b"Font").ok().map(dictionary);
    let forms = resources.get(b"XObject").ok().map(dictionary);
    let mut current = Vec::new();
    let mut output = String::new();
    fn strings<'a>(value: &'a lopdf::Object, result: &mut Vec<&'a [u8]>) {
        match value {
            lopdf::Object::String(bytes, _) => result.push(bytes),
            lopdf::Object::Array(values) => {
                for value in values {
                    strings(value, result);
                }
            }
            _ => {}
        }
    }
    fn decode_text(pdf: &lopdf::Document, font: &lopdf::Dictionary, bytes: &[u8]) -> String {
        // svg2pdf/pdf-writer emit a valid PostScript Resource-CMap preamble
        // which lopdf 0.38's narrow CMap parser does not accept. Decode the
        // embedded bfchar table here; this independently verifies the CID ->
        // Unicode mapping in the artifact rather than trusting source strings.
        let cmap = pdf
            .dereference(font.get(b"ToUnicode").unwrap())
            .unwrap()
            .1
            .as_stream()
            .unwrap();
        let cmap = cmap
            .decompressed_content()
            .unwrap_or_else(|_| cmap.content.clone());
        let cmap = String::from_utf8(cmap).unwrap();
        let mut inside = false;
        let mut table = std::collections::BTreeMap::new();
        for line in cmap.lines() {
            if line.contains("beginbfchar") {
                inside = true;
                continue;
            }
            if line.contains("endbfchar") {
                inside = false;
                continue;
            }
            if !inside {
                continue;
            }
            let fields: Vec<_> = line.split_whitespace().collect();
            let key = u16::from_str_radix(fields[0].trim_matches(['<', '>']), 16).unwrap();
            let value = fields[1].trim_matches(['<', '>']);
            let value: Vec<_> = value
                .as_bytes()
                .chunks_exact(4)
                .map(|chunk| u16::from_str_radix(std::str::from_utf8(chunk).unwrap(), 16).unwrap())
                .collect();
            table.insert(key, String::from_utf16(&value).unwrap());
        }
        assert!(!table.is_empty(), "font must contain a real Unicode map");
        bytes
            .chunks_exact(2)
            .map(|chunk| {
                table
                    .get(&u16::from_be_bytes([chunk[0], chunk[1]]))
                    .expect("CID must map to Unicode")
                    .as_str()
            })
            .collect()
    }
    for operation in lopdf::content::Content::decode(bytes).unwrap().operations {
        match operation.operator.as_str() {
            "Tf" => current = operation.operands[0].as_name().unwrap().to_vec(),
            "Tj" | "TJ" => {
                let font = dictionary(fonts.unwrap().get(&current).unwrap());
                let mut encoded = Vec::new();
                for operand in &operation.operands {
                    strings(operand, &mut encoded);
                }
                for bytes in encoded {
                    output += &decode_text(pdf, font, bytes);
                }
            }
            "Do" => {
                let name = operation.operands[0].as_name().unwrap();
                let form = pdf
                    .dereference(forms.unwrap().get(name).unwrap())
                    .unwrap()
                    .1
                    .as_stream()
                    .unwrap();
                if form.dict.get(b"Subtype").unwrap().as_name().unwrap() == b"Form" {
                    let nested = form
                        .dict
                        .get(b"Resources")
                        .ok()
                        .map(dictionary)
                        .unwrap_or(resources);
                    let content = form
                        .decompressed_content()
                        .unwrap_or_else(|_| form.content.clone());
                    output += &pdf_text(pdf, nested, &content, depth + 1);
                }
            }
            _ => {}
        }
    }
    output
}

#[test]
fn raster_formats_have_real_pixels_dimensions_and_receipts() {
    for format in [Format::Png, Format::Jpeg, Format::Webp] {
        let mut r = request(format);
        r.scale = 0.5;
        let file = export(&r).unwrap();
        let image = image::load_from_memory(&file.data).unwrap().to_rgba8();
        assert_eq!(image.dimensions(), (320, 180));
        let p = image.get_pixel(40, 30);
        assert!(
            (p[0] as i32 - 51).abs() < 5
                && (p[1] as i32 - 153).abs() < 5
                && (p[2] as i32 - 102).abs() < 5,
            "expected green source-scene pixel, got {p:?}"
        );
        assert_eq!(file.receipt.source_version, 7);
        assert_eq!(file.receipt.bytes, file.data.len());
        assert_eq!(file.receipt.sha256.len(), 64);
        assert_eq!(file.receipt.fidelity, "raster");
    }
    let mut transparent = request(Format::Png);
    transparent.background = Some("transparent".into());
    transparent.width = Some(1280);
    transparent.height = Some(720);
    let image = image::load_from_memory(&export(&transparent).unwrap().data)
        .unwrap()
        .to_rgba8();
    assert_eq!(image.dimensions(), (1280, 720));
    assert_eq!(image.get_pixel(1279, 719)[3], 0);
}

#[test]
fn svg_is_portable_vector_with_text_outlined_and_images_embedded() {
    let mut r = request(Format::Svg);
    let mut png = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
        2,
        2,
        image::Rgba([255, 0, 0, 255]),
    ))
    .write_to(&mut png, image::ImageFormat::Png)
    .unwrap();
    r.assets
        .insert("asset:photo".into(), STANDARD.encode(png.get_ref()));
    r.document.assets.insert("asset:photo".into(),serde_json::from_value(json!({"id":"asset:photo","kind":"image","uri":"private/photo","media_type":"image/png"})).unwrap());
    add_node(
        &mut r.document,
        json!({"id":"node:photo","artboard_id":"board:1","kind":"image","frame":{"x":500,"y":10,"w":100,"h":100},"z_index":2,"image":{"asset_id":"asset:photo","fit":"cover"}}),
    );
    let file = export(&r).unwrap();
    let text = String::from_utf8(file.data).unwrap();
    let svg = roxmltree::Document::parse(&text).unwrap();
    assert!(svg.descendants().any(|n| n.has_tag_name("path")));
    assert!(!svg.descendants().any(|n| n.has_tag_name("text")));
    assert!(text.contains("data:image/png;base64,"));
    assert!(
        file.receipt
            .warnings
            .iter()
            .any(|w| w.code == "SVG_TEXT_OUTLINED")
    );
}

#[test]
fn pdf_is_multipage_vector_and_text_is_selectable() {
    let mut r = request(Format::Pdf);
    r.document.artboards.push(serde_json::from_value(json!({"id":"board:2","name":"Post","frame":{"x":1200,"y":0,"w":360,"h":640},"background":{"type":"solid","color":[0.9,0.9,1,1]}})).unwrap());
    r.artboard_ids = vec!["board:2".into(), "board:1".into()];
    let file = export(&r).unwrap();
    assert!(file.data.starts_with(b"%PDF-"));
    let pdf = lopdf::Document::load_mem(&file.data).unwrap();
    let pages = pdf.get_pages();
    assert_eq!(pages.len(), 2);
    let first = pdf
        .get_object(*pages.get(&1).unwrap())
        .unwrap()
        .as_dict()
        .unwrap();
    let media = first.get(b"MediaBox").unwrap().as_array().unwrap();
    assert_eq!(media[2].as_float().unwrap(), 270.0);
    assert_eq!(media[3].as_float().unwrap(), 480.0);
    let page_id = *pages.get(&2).unwrap();
    let page = pdf.get_object(page_id).unwrap().as_dict().unwrap();
    let resources = pdf
        .dereference(page.get(b"Resources").unwrap())
        .unwrap()
        .1
        .as_dict()
        .unwrap();
    let text = pdf_text(&pdf, resources, &pdf.get_page_content(page_id).unwrap(), 0);
    assert!(
        text.contains("OutDeck"),
        "PDF text must remain selectable: {text}"
    );
    assert!(!pdf.objects.values().any(|o| {
        o.as_dict()
            .ok()
            .and_then(|d| d.get(b"Subtype").ok())
            .and_then(|o| o.as_name().ok())
            == Some(b"Image".as_slice())
    }));
    assert_eq!(file.receipt.fidelity, "vector");
}

#[test]
fn pptx_has_valid_parts_editable_text_and_shapes() {
    let file = export(&request(Format::Pptx)).unwrap();
    let mut archive = zip::ZipArchive::new(Cursor::new(&file.data)).unwrap();
    for index in 0..archive.len() {
        let mut part = archive.by_index(index).unwrap();
        if part.name().ends_with(".xml") || part.name().ends_with(".rels") {
            let mut s = String::new();
            part.read_to_string(&mut s).unwrap();
            roxmltree::Document::parse(&s).unwrap();
        }
    }
    let slide = zip_xml(&file.data, "ppt/slides/slide1.xml");
    let doc = roxmltree::Document::parse(&slide).unwrap();
    assert!(
        doc.descendants()
            .any(|n| n.has_tag_name("t") && n.text().is_some_and(|t| t.contains("OutDeck")))
    );
    assert!(
        doc.descendants()
            .any(|n| n.has_tag_name("prstGeom") && n.attribute("prst") == Some("roundRect"))
    );
    assert!(!doc.descendants().any(|n| n.has_tag_name("pic")));
    assert_eq!(file.receipt.fidelity, "editable");
    assert!(
        file.receipt
            .warnings
            .iter()
            .any(|w| w.code == "PPTX_FONTS_REFERENCED")
    );
}

#[test]
fn pptx_keeps_wrapped_clipped_agent_text_editable() {
    let mut r = request(Format::Pptx);
    let node = r.document.nodes.get_mut("node:text").unwrap();
    let design_core::NodeKind::Text { text } = &mut node.payload else {
        panic!("text fixture")
    };
    text.wrap = true;
    text.overflow = design_core::TextOverflow::Clip;
    let file = export(&r).unwrap();
    let slide = zip_xml(&file.data, "ppt/slides/slide1.xml");
    let doc = roxmltree::Document::parse(&slide).unwrap();
    assert!(
        doc.descendants()
            .any(|n| n.has_tag_name("t") && n.text().is_some_and(|t| t.contains("OutDeck")))
    );
    let body = doc
        .descendants()
        .find(|n| n.has_tag_name("bodyPr"))
        .unwrap();
    assert_eq!(body.attribute("wrap"), Some("square"));
    assert_eq!(body.attribute("vertOverflow"), Some("clip"));
    assert_eq!(body.attribute("horzOverflow"), Some("clip"));
    assert!(!doc.descendants().any(|n| n.has_tag_name("pic")));
    assert_eq!(file.receipt.fidelity, "editable");
}

#[test]
fn pptx_rasterizes_complex_prefix_with_real_backdrop_and_preserves_upper_text() {
    let mut r = request(Format::Pptx);
    add_node(
        &mut r.document,
        json!({"id":"node:blur","artboard_id":"board:1","name":"Blurred overlay","kind":"rect","frame":{"x":80,"y":40,"w":120,"h":80},"z_index":3,"style":{"fills":[{"type":"solid","color":[0.8,0.2,0.1,0.5]}],"effects":[{"type":"blur","radius":3}]}}),
    );
    let file = export(&r).unwrap();
    assert_eq!(file.receipt.fidelity, "hybrid");
    let warning = file
        .receipt
        .warnings
        .iter()
        .find(|w| w.code == "PPTX_SAFE_PREFIX_RASTERIZED")
        .unwrap();
    assert_eq!(warning.node_id.as_deref(), Some("node:blur"));
    let slide = zip_xml(&file.data, "ppt/slides/slide1.xml");
    let doc = roxmltree::Document::parse(&slide).unwrap();
    assert_eq!(
        doc.descendants().filter(|n| n.has_tag_name("pic")).count(),
        1
    );
    assert!(slide.contains("OutDeck"));
    let mut archive = zip::ZipArchive::new(Cursor::new(&file.data)).unwrap();
    let mut png = Vec::new();
    archive
        .by_name("ppt/media/image1.png")
        .unwrap()
        .read_to_end(&mut png)
        .unwrap();
    let pixel = image::load_from_memory(&png).unwrap().to_rgba8();
    assert_eq!(pixel.dimensions(), (640, 360));
    assert_eq!(pixel.get_pixel(30, 30)[3], 255);
    assert_eq!(pixel.get_pixel(30, 30)[1], 153);
}

#[test]
fn mixed_artboard_sizes_fit_pptx_and_native_document_preserves_model() {
    let mut r = request(Format::Pptx);
    r.document.artboards.push(
        serde_json::from_value(
            json!({"id":"board:2","name":"Square","frame":{"x":0,"y":0,"w":1080,"h":1080}}),
        )
        .unwrap(),
    );
    r.artboard_ids.clear();
    let file = export(&r).unwrap();
    assert!(
        file.receipt
            .warnings
            .iter()
            .any(|w| w.code == "PPTX_UNIFORM_SLIDE_SIZE")
    );
    let presentation = zip_xml(&file.data, "ppt/presentation.xml");
    let doc = roxmltree::Document::parse(&presentation).unwrap();
    assert_eq!(
        doc.descendants()
            .filter(|n| n.has_tag_name("sldId"))
            .count(),
        2
    );
    r.format = Format::Outdeck;
    let native = export(&r).unwrap();
    let restored: DesignDocument = serde_json::from_slice(&native.data).unwrap();
    assert_eq!(restored, r.document);
}

#[test]
fn invalid_or_unsupported_requests_do_not_report_success() {
    let mut r = request(Format::Png);
    r.background = Some("#你你".into());
    assert_eq!(export(&r).err().unwrap().code, "INVALID_BACKGROUND");
    r = request(Format::Png);
    r.artboard_ids = vec!["missing".into()];
    assert_eq!(export(&r).err().unwrap().code, "ARTBOARD_NOT_FOUND");
    r = request(Format::Png);
    r.width = Some(20000);
    r.height = Some(20000);
    assert_eq!(export(&r).err().unwrap().code, "PIXEL_LIMIT");
    r = request(Format::Pdf);
    add_node(
        &mut r.document,
        json!({"id":"node:legacy","artboard_id":"board:1","kind":"legacy","frame":{"x":0,"y":0,"w":100,"h":100},"legacy":{"source_type":"unsupported_3d","payload":{},"warning":"Legacy preserved"}}),
    );
    assert_eq!(export(&r).err().unwrap().code, "UNSUPPORTED_SCENE");
    r = request(Format::Svg);
    r.document.assets.insert("asset:missing".into(),serde_json::from_value(json!({"id":"asset:missing","kind":"image","uri":"https://example.invalid/photo","media_type":"image/png"})).unwrap());
    add_node(
        &mut r.document,
        json!({"id":"node:missing","artboard_id":"board:1","kind":"image","frame":{"x":0,"y":0,"w":100,"h":100},"image":{"asset_id":"asset:missing"}}),
    );
    assert_eq!(export(&r).err().unwrap().code, "UNSUPPORTED_SCENE");
}

#[test]
fn cli_writes_new_artifact_receipt_and_refuses_overwrite() {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let file = std::env::temp_dir().join(format!("outdeck-export-test-{}.png", std::process::id()));
    let request = serde_json::to_vec(
        &json!({"document":fixture(),"format":"png","artboard_ids":["board:1"]}),
    )
    .unwrap();
    let invoke = || {
        let mut child = Command::new(env!("CARGO_BIN_EXE_outdeck-export"))
            .arg("--output")
            .arg(&file)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&request).unwrap();
        child.wait_with_output().unwrap()
    };
    let output = invoke();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stdout)
    );
    let receipt: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(receipt["ok"], true);
    assert_eq!(receipt["receipt"]["source_version"], 7);
    let data = std::fs::read(&file).unwrap();
    assert!(data.starts_with(b"\x89PNG\r\n\x1a\n"));
    let second = invoke();
    assert!(!second.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&second.stdout).unwrap()["error"]["code"],
        "WRITE_OUTPUT"
    );
    assert_eq!(std::fs::read(&file).unwrap(), data);
    std::fs::remove_file(file).unwrap();
}

#[test]
fn blend_if_exports_use_real_compositor_and_report_vector_fallback() {
    let mut r = request(Format::Png);
    r.document
        .nodes
        .get_mut("node:ellipse")
        .unwrap()
        .style
        .effects
        .push(design_core::Effect::BlendIf {
            channel: design_core::BlendChannel::Luminance,
            source: [0.0, 0.1, 0.9, 1.0],
            backdrop: [0.0, 0.1, 0.9, 1.0],
        });
    let png = export(&r).unwrap();
    image::load_from_memory(&png.data).unwrap();
    r.format = Format::Pdf;
    let pdf = export(&r).unwrap();
    assert_eq!(pdf.receipt.fidelity, "hybrid");
    assert!(
        pdf.receipt
            .warnings
            .iter()
            .any(|w| w.code == "PDF_ARTBOARD_RASTERIZED")
    );
    assert_eq!(
        lopdf::Document::load_mem(&pdf.data)
            .unwrap()
            .get_pages()
            .len(),
        1
    );
    r.format = Format::Pptx;
    let pptx = export(&r).unwrap();
    assert_eq!(pptx.receipt.fidelity, "hybrid");
    assert!(zip_xml(&pptx.data, "ppt/slides/slide1.xml").contains("OutDeck"));
}

#[test]
fn svg_image_uses_safe_pptx_rendering_and_keeps_later_text_editable() {
    let mut r = request(Format::Pptx);
    r.document.assets.insert(
        "asset:svg".into(),
        serde_json::from_value(json!({
            "id":"asset:svg","kind":"image","uri":"managed.svg","media_type":"image/svg+xml"
        }))
        .unwrap(),
    );
    add_node(
        &mut r.document,
        json!({"id":"node:svg","artboard_id":"board:1","name":"Original illustration","kind":"image","frame":{"x":220,"y":20,"w":100,"h":100},"z_index":2,"image":{"asset_id":"asset:svg","fit":"contain"}}),
    );
    r.assets.insert("asset:svg".into(), STANDARD.encode(br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#e85b16" d="M0 0H100V100H0Z"/></svg>"##));
    let result = export(&r).unwrap();
    assert_eq!(result.receipt.fidelity, "hybrid");
    assert!(result.receipt.warnings.iter().any(
        |w| w.code == "PPTX_SAFE_PREFIX_RASTERIZED" && w.node_id.as_deref() == Some("node:svg")
    ));
    assert!(zip_xml(&result.data, "ppt/slides/slide1.xml").contains("OutDeck"));
    let mut zip = zip::ZipArchive::new(Cursor::new(&result.data)).unwrap();
    let mut bytes = Vec::new();
    zip.by_name("ppt/media/image1.png")
        .unwrap()
        .read_to_end(&mut bytes)
        .unwrap();
    let image = image::load_from_memory(&bytes).unwrap().to_rgba8();
    assert_eq!(image.get_pixel(250, 50).0, [232, 91, 22, 255]);
}

#[test]
fn live_text_mask_exports_real_image_content_and_preserves_native_mask_data() {
    let mut r = request(Format::Png);
    let mut png = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
        40,
        40,
        image::Rgba([232, 91, 22, 255]),
    ))
    .write_to(&mut png, image::ImageFormat::Png)
    .unwrap();
    r.assets.insert(
        "asset:masked-photo".into(),
        STANDARD.encode(png.into_inner()),
    );
    r.document.assets.insert("asset:masked-photo".into(),serde_json::from_value(json!({"id":"asset:masked-photo","kind":"image","uri":"managed.png","media_type":"image/png"})).unwrap());
    for value in [
        json!({"id":"masked","artboard_id":"board:1","kind":"group","frame":{"x":190,"y":20,"w":200,"h":140},"z_index":2,"mask":{"node_id":"letter","mode":"alpha"}}),
        json!({"id":"masked-photo","artboard_id":"board:1","parent_id":"masked","kind":"image","frame":{"x":0,"y":0,"w":200,"h":140},"image":{"asset_id":"asset:masked-photo","fit":"cover"}}),
        json!({"id":"letter","artboard_id":"board:1","parent_id":"masked","kind":"text","frame":{"x":0,"y":0,"w":200,"h":140},"text":{"runs":[{"text":"ARTE","font_id":"font:manrope","font_size":58,"fill":{"type":"solid","color":[0,0,0,1]}}],"wrap":false}}),
    ] {
        add_node(&mut r.document, value);
    }
    let raster = export(&r).unwrap();
    let pixels = image::load_from_memory(&raster.data).unwrap().to_rgba8();
    let gold = pixels
        .enumerate_pixels()
        .filter(|(x, y, p)| {
            *x >= 190 && *x < 390 && *y < 160 && p.0[0] == 232 && p.0[1] == 91 && p.0[2] == 22
        })
        .count();
    assert!(gold > 200 && gold < 200 * 140);
    r.format = Format::Svg;
    let svg = export(&r).unwrap();
    assert!(String::from_utf8(svg.data).unwrap().contains("<mask"));
    r.format = Format::Pdf;
    assert!(export(&r).unwrap().data.starts_with(b"%PDF"));
    r.format = Format::Pptx;
    let pptx = export(&r).unwrap();
    assert_eq!(pptx.receipt.fidelity, "hybrid");
    assert!(zip_xml(&pptx.data, "ppt/slides/slide1.xml").contains("OutDeck"));
    r.format = Format::Outdeck;
    r.artboard_ids.clear();
    let project = export(&r).unwrap();
    let native: Value = serde_json::from_slice(&project.data).unwrap();
    assert_eq!(native["nodes"]["masked"]["mask"]["node_id"], "letter");
    if let design_core::NodeKind::Group {
        mask: Some(mask), ..
    } = &mut r.document.nodes.get_mut("masked").unwrap().payload
    {
        mask.invert = true;
    }
    r.format = Format::Svg;
    r.artboard_ids.push("board:1".into());
    let inverted = export(&r).unwrap();
    assert!(
        inverted
            .receipt
            .warnings
            .iter()
            .any(|w| w.code == "SVG_ARTBOARD_RASTERIZED")
    );
}
