use crate::{AssetStore, RenderError, RenderResult, ResolvedScene};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::Value;

// Use the same embedded name for text selection and standalone @font-face.
// Catalog labels may differ (for example, DM Sans is internally DM Sans 9pt).
fn embedded_font_family(font: &Value, bytes: &[u8]) -> RenderResult<String> {
    let face = ttf_parser::Face::parse(bytes, 0)
        .map_err(|e| RenderError::Raster(format!("Invalid font: {e:?}")))?;
    Ok([
        ttf_parser::name_id::TYPOGRAPHIC_FAMILY,
        ttf_parser::name_id::FAMILY,
    ]
    .into_iter()
    .find_map(|id| {
        face.names().into_iter().find_map(|name| {
            if name.name_id == id {
                name.to_string()
            } else {
                None
            }
        })
    })
    .unwrap_or_else(|| string(font, "family", "Manrope").to_owned()))
}
fn css_font_family(family: &str) -> String {
    family
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == ' ' || c == '-' || c == '_' {
                c.to_string()
            } else {
                format!("\\{:x} ", c as u32)
            }
        })
        .collect()
}

pub(crate) fn num(v: &Value, key: &str, default: f64) -> f64 {
    v.get(key).and_then(Value::as_f64).unwrap_or(default)
}
pub(crate) fn string<'a>(v: &'a Value, key: &str, default: &'a str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or(default)
}
pub(crate) fn array(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
pub(crate) fn xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
pub(crate) fn scene_value(scene: &ResolvedScene) -> RenderResult<Value> {
    serde_json::to_value(scene).map_err(|e| RenderError::InvalidScene(e.to_string()))
}
pub(crate) fn color(v: &Value) -> (String, f64) {
    let a = array(v);
    let n = |i: usize, d: f64| {
        a.get(i)
            .and_then(Value::as_f64)
            .unwrap_or(d)
            .clamp(0.0, 1.0)
    };
    (
        format!(
            "rgb({},{},{})",
            (n(0, 0.0) * 255.0).round(),
            (n(1, 0.0) * 255.0).round(),
            (n(2, 0.0) * 255.0).round()
        ),
        n(3, 1.0),
    )
}
pub(crate) fn node_geometry(node: &Value) -> RenderResult<String> {
    let f = &node["frame"];
    let (w, h) = (num(f, "w", 0.0), num(f, "h", 0.0));
    match string(node, "kind", "") {
        "rect" | "group" | "image" | "text" => {
            let r = &node["style"]["corner_radii"];
            let mut v = [
                num(r, "tl", 0.0),
                num(r, "tr", 0.0),
                num(r, "br", 0.0),
                num(r, "bl", 0.0),
            ];
            let factor = [
                1.0,
                w / (v[0] + v[1]).max(1e-12),
                w / (v[3] + v[2]).max(1e-12),
                h / (v[0] + v[3]).max(1e-12),
                h / (v[1] + v[2]).max(1e-12),
            ]
            .into_iter()
            .fold(1.0, f64::min);
            for x in &mut v {
                *x = (*x * factor).max(0.0);
            }
            let [a, b, c, d] = v;
            Ok(format!(
                "M {a} 0 H {} A {b} {b} 0 0 1 {w} {b} V {} A {c} {c} 0 0 1 {} {h} H {d} A {d} {d} 0 0 1 0 {} V {a} A {a} {a} 0 0 1 {a} 0 Z",
                w - b,
                h - c,
                w - c,
                h - d
            ))
        }
        "ellipse" => Ok(format!(
            "M {} 0 A {} {} 0 1 1 {} {} A {} {} 0 1 1 {} 0 Z",
            w / 2.0,
            w / 2.0,
            h / 2.0,
            w / 2.0,
            h,
            w / 2.0,
            h / 2.0,
            w / 2.0
        )),
        "path" => {
            let mut d = String::new();
            for c in array(&node["path"]["commands"]) {
                let x = num(c, "x", 0.0);
                let y = num(c, "y", 0.0);
                match string(c, "op", "") {
                    "move" => d += &format!("M {x} {y} "),
                    "line" => d += &format!("L {x} {y} "),
                    "cubic" => {
                        d += &format!(
                            "C {} {} {} {} {x} {y} ",
                            num(c, "x1", 0.0),
                            num(c, "y1", 0.0),
                            num(c, "x2", 0.0),
                            num(c, "y2", 0.0)
                        )
                    }
                    "quadratic" => {
                        d += &format!("Q {} {} {x} {y} ", num(c, "x1", 0.0), num(c, "y1", 0.0))
                    }
                    "close" => d += "Z ",
                    other => return Err(RenderError::Unsupported(format!("Path command {other}"))),
                }
            }
            Ok(d)
        }
        other => Err(RenderError::Unsupported(format!("Node kind {other}"))),
    }
}

pub(crate) struct SvgContext<'a> {
    pub scene: &'a Value,
    pub assets: &'a AssetStore,
    pub defs: String,
    serial: u64,
}
impl<'a> SvgContext<'a> {
    pub fn new(scene: &'a Value, assets: &'a AssetStore) -> Self {
        Self {
            scene,
            assets,
            defs: String::new(),
            serial: 0,
        }
    }
    fn id(&mut self, prefix: &str) -> String {
        self.serial += 1;
        format!("od-{prefix}-{}", self.serial)
    }
    pub fn paint(&mut self, p: &Value) -> RenderResult<(String, f64)> {
        if string(p, "type", "solid") == "solid" {
            return Ok(color(&p["color"]));
        }
        if string(p, "type", "") != "linear_gradient" {
            return Err(RenderError::Unsupported("Paint type".into()));
        }
        let id = self.id("gradient");
        let from = array(&p["from"]);
        let to = array(&p["to"]);
        let n = |a: &[Value], i: usize| a.get(i).and_then(Value::as_f64).unwrap_or(0.0);
        self.defs += &format!(
            "<linearGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\">",
            n(from, 0),
            n(from, 1),
            n(to, 0),
            n(to, 1)
        );
        for s in array(&p["stops"]) {
            let (c, a) = color(&s["color"]);
            self.defs += &format!(
                "<stop offset=\"{}\" stop-color=\"{c}\" stop-opacity=\"{a}\"/>",
                num(s, "offset", 0.0)
            );
        }
        self.defs += "</linearGradient>";
        Ok((format!("url(#{id})"), 1.0))
    }
    fn font(&self, id: &str) -> RenderResult<(&Value, &[u8])> {
        let font = self.scene["fonts"]
            .get(id)
            .ok_or_else(|| RenderError::MissingFont(id.into()))?;
        let asset_id = string(font, "asset_id", "");
        let uri = self.scene["assets"]
            .get(asset_id)
            .map(|a| string(a, "uri", ""))
            .unwrap_or("");
        let bytes = self
            .assets
            .bytes
            .get(asset_id)
            .or_else(|| self.assets.bytes.get(uri))
            .map(Vec::as_slice)
            .ok_or_else(|| RenderError::MissingFont(asset_id.into()))?;
        Ok((font, bytes))
    }
    fn measure(&self, text: &str, run: &Value) -> RenderResult<f64> {
        let (_, bytes) = self.font(string(run, "font_id", "font:manrope"))?;
        let face = ttf_parser::Face::parse(bytes, 0)
            .map_err(|e| RenderError::Raster(format!("Invalid font: {e:?}")))?;
        let mut width = 0.0;
        for ch in text.chars() {
            width += face
                .glyph_index(ch)
                .and_then(|g| face.glyph_hor_advance(g))
                .unwrap_or(face.units_per_em() / 2) as f64;
        }
        Ok(
            width / face.units_per_em() as f64 * num(run, "font_size", 16.0)
                + num(run, "letter_spacing", 0.0) * text.chars().count().saturating_sub(1) as f64,
        )
    }
    fn text(&mut self, node: &Value) -> RenderResult<String> {
        let text = &node["text"];
        let w = num(&node["frame"], "w", 0.0);
        let h = num(&node["frame"], "h", 0.0);
        let runs = array(&text["runs"]);
        let max_font = runs
            .iter()
            .map(|r| num(r, "font_size", 16.0))
            .fold(1.0, f64::max);
        let line_h = max_font * num(text, "line_height", 1.2);
        // Display faces and accented capitals can rise above the historical
        // 0.82em baseline. Keep every real glyph inside the top of the text box,
        // using one consistent baseline for the whole paragraph.
        let mut ascent = max_font * 0.82;
        for run in runs {
            let (_, bytes) = self.font(string(run, "font_id", "font:manrope"))?;
            let face = ttf_parser::Face::parse(bytes, 0)
                .map_err(|e| RenderError::Raster(format!("Invalid font: {e:?}")))?;
            for ch in string(run, "text", "").chars() {
                if let Some(bounds) = face
                    .glyph_index(ch)
                    .and_then(|g| face.glyph_bounding_box(g))
                {
                    ascent = ascent.max(
                        bounds.y_max as f64 / face.units_per_em() as f64
                            * num(run, "font_size", 16.0),
                    );
                }
            }
        }
        let wrap = text.get("wrap").and_then(Value::as_bool).unwrap_or(true);
        let mut lines: Vec<Vec<(String, &Value, f64, usize)>> = vec![vec![]];
        let mut line_width = 0.0;
        for (run_index, run) in runs.iter().enumerate() {
            let content = string(run, "text", "");
            let mut token = String::new();
            for ch in content.chars().chain(std::iter::once('\0')) {
                if ch == '\n' || ch == '\0' || ch.is_whitespace() {
                    if !token.is_empty() {
                        let width = self.measure(&token, run)?;
                        if wrap && line_width > 0.0 && line_width + width > w {
                            lines.push(vec![]);
                            line_width = 0.0;
                        }
                        lines
                            .last_mut()
                            .unwrap()
                            .push((std::mem::take(&mut token), run, width, run_index));
                        line_width += width;
                    }
                    if ch == '\n' {
                        lines.push(vec![]);
                        line_width = 0.0;
                    } else if ch != '\0' {
                        let s = ch.to_string();
                        let width = self.measure(&s, run)?;
                        lines.last_mut().unwrap().push((s, run, width, run_index));
                        line_width += width;
                    }
                } else {
                    token.push(ch);
                }
            }
        }
        let height = lines.len() as f64 * line_h;
        let offset = match string(text, "vertical_align", "top") {
            "middle" => (h - height) / 2.0,
            "bottom" => h - height,
            _ => 0.0,
        };
        let mut result = String::new();
        for (index, line) in lines.iter().enumerate() {
            let width: f64 = line.iter().map(|p| p.2).sum();
            let mut x = match string(text, "align", "left") {
                "center" => (w - width) / 2.0,
                "right" => w - width,
                _ => 0.0,
            };
            let y = offset + ascent + index as f64 * line_h;
            for (content, run, advance, run_index) in line {
                let (font, bytes) = self.font(string(run, "font_id", "font:manrope"))?;
                // Static Google instances may keep a different internal family name.
                // Match fontdb using the actual bytes, preserving the catalog's display name.
                // CSS font-family values containing numeric tokens ("DM Sans 9pt")
                // must be quoted, including inside an SVG presentation attribute.
                let family = xml(&format!(
                    "'{}'",
                    css_font_family(&embedded_font_family(font, bytes)?)
                ));
                let weight = num(font, "weight", 400.0);
                let style = xml(string(font, "style", "normal"));
                let fallback = serde_json::json!({"type":"solid","color":[0,0,0,1]});
                let p = run
                    .get("fill")
                    .filter(|v| !v.is_null())
                    .or_else(|| array(&node["style"]["fills"]).first())
                    .unwrap_or(&fallback);
                let (fill, alpha) = self.paint(p)?;
                let span = &node["metadata"]["outdeck.textSpans"]["runs"][*run_index];
                let mut decorations = Vec::new();
                if node["metadata"]["outdeck.textSpans"]["version"] == 1 {
                    if span["underline"] == true { decorations.push("underline"); }
                    if span["strikethrough"] == true { decorations.push("line-through"); }
                }
                let decoration = if decorations.is_empty() { String::new() } else { format!(" text-decoration=\"{}\"", decorations.join(" ")) };
                result += &format!(
                    "<text x=\"{x}\" y=\"{y}\" font-family=\"{family}\" font-size=\"{}\" font-weight=\"{weight}\" font-style=\"{style}\" letter-spacing=\"{}\" fill=\"{fill}\" fill-opacity=\"{alpha}\"{decoration} xml:space=\"preserve\">{}</text>",
                    num(run, "font_size", 16.0),
                    num(run, "letter_spacing", 0.0),
                    xml(content)
                );
                x += advance;
            }
        }
        Ok(result)
    }
    pub fn effects(
        &mut self,
        effects: &Value,
        reject_blend_if: bool,
    ) -> RenderResult<Option<String>> {
        let mut body = String::new();
        let mut previous = "SourceGraphic".to_owned();
        let mut index = 0;
        for effect in array(effects) {
            index += 1;
            let output = format!("effect{index}");
            match string(effect, "type", "") {
                "blend_if" => {
                    if reject_blend_if {
                        return Err(RenderError::Unsupported(
                            "blend_if requires raster composition; use render_scene_cpu".into(),
                        ));
                    }
                }
                "blur" => {
                    body += &format!(
                        "<feGaussianBlur in=\"{previous}\" stdDeviation=\"{}\" result=\"{output}\"/>",
                        num(effect, "radius", 0.0)
                    );
                    previous = output;
                }
                "shadow" => {
                    let (c, a) = color(&effect["color"]);
                    body += &format!(
                        "<feGaussianBlur in=\"{previous}\" stdDeviation=\"{}\" result=\"sblur{index}\"/><feOffset in=\"sblur{index}\" dx=\"{}\" dy=\"{}\" result=\"soffset{index}\"/><feFlood flood-color=\"{c}\" flood-opacity=\"{a}\" result=\"scolor{index}\"/><feComposite in=\"scolor{index}\" in2=\"soffset{index}\" operator=\"in\" result=\"shadow{index}\"/><feMerge result=\"{output}\"><feMergeNode in=\"shadow{index}\"/><feMergeNode in=\"{previous}\"/></feMerge>",
                        num(effect, "blur", 0.0),
                        num(effect, "offset_x", 0.0),
                        num(effect, "offset_y", 0.0)
                    );
                    previous = output;
                }
                other => return Err(RenderError::Unsupported(format!("Effect {other}"))),
            }
        }
        if body.is_empty() {
            return Ok(None);
        }
        let id = self.id("effects");
        self.defs += &format!(
            "<filter id=\"{id}\" x=\"-100%\" y=\"-100%\" width=\"300%\" height=\"300%\" color-interpolation-filters=\"sRGB\">{body}</filter>"
        );
        Ok(Some(id))
    }
    pub fn node(&mut self, resolved: &Value, style: bool, children: bool) -> RenderResult<String> {
        let node = &resolved["node"];
        if node.get("visible").and_then(Value::as_bool) == Some(false) {
            return Ok(String::new());
        }
        let kind = string(node, "kind", "");
        if kind == "legacy" {
            return Err(RenderError::Unsupported(format!(
                "Legacy node {}",
                string(node, "id", "")
            )));
        }
        let matrix = array(&resolved["transform"]);
        if matrix.len() != 6 {
            return Err(RenderError::InvalidScene(
                "Resolved transform requires six numbers".into(),
            ));
        }
        let transform = matrix
            .iter()
            .map(|n| n.as_f64().unwrap_or(0.0).to_string())
            .collect::<Vec<_>>()
            .join(" ");
        let geometry = node_geometry(node)?;
        let mut local = String::new();
        if kind == "text" {
            local += &self.text(node)?;
        } else if kind == "image" {
            let image = &node["image"];
            let asset_id = string(image, "asset_id", "");
            let bytes = self
                .assets
                .bytes
                .get(asset_id)
                .ok_or_else(|| RenderError::MissingAsset(asset_id.into()))?;
            let asset = &self.scene["assets"][asset_id];
            let mime = string(asset, "media_type", "image/png");
            if !["image/png", "image/jpeg", "image/webp", "image/svg+xml"].contains(&mime) {
                return Err(RenderError::Unsupported(format!("Image media type {mime}")));
            }
            let uri = format!("data:{mime};base64,{}", STANDARD.encode(bytes));
            let w = num(&node["frame"], "w", 0.0);
            let h = num(&node["frame"], "h", 0.0);
            let clip = self.id("imageclip");
            self.defs += &format!("<clipPath id=\"{clip}\"><path d=\"{geometry}\"/></clipPath>");
            let fit = match string(image, "fit", "cover") {
                "cover" => "xMidYMid slice",
                "contain" => "xMidYMid meet",
                "stretch" => "none",
                other => return Err(RenderError::Unsupported(format!("Image fit {other}"))),
            };
            let gray = if string(image, "treatment", "original") == "grayscale" {
                let id = self.id("gray");
                self.defs += &format!(
                    "<filter id=\"{id}\" color-interpolation-filters=\"sRGB\"><feColorMatrix type=\"saturate\" values=\"0\"/></filter>"
                );
                format!(" filter=\"url(#{id})\"")
            } else {
                String::new()
            };
            if let Some(crop) = image.get("crop").filter(|v| !v.is_null()) {
                // Crops are normalized source-image fractions, independent of node geometry.
                // Imported images need no redundant intrinsic-size metadata to remain editable.
                let dimensions = imagesize::blob_size(bytes)
                    .ok()
                    .map(|s| (s.width as f64, s.height as f64))
                    .or_else(|| {
                        if mime != "image/svg+xml" {
                            return None;
                        }
                        let mut options = crate::usvg::Options::default();
                        options.fontdb = self.assets.font_database();
                        options.image_href_resolver.resolve_string = Box::new(|_, _| None);
                        crate::usvg::Tree::from_data(bytes, &options)
                            .ok()
                            .map(|tree| (tree.size().width() as f64, tree.size().height() as f64))
                    });
                let (iw, ih) =
                    dimensions.unwrap_or((num(asset, "width", 0.0), num(asset, "height", 0.0)));
                if iw <= 0.0 || ih <= 0.0 {
                    return Err(RenderError::InvalidScene(
                        "Could not decode the cropped image's intrinsic dimensions".into(),
                    ));
                }
                local += &format!(
                    "<g clip-path=\"url(#{clip})\"{gray}><svg width=\"{w}\" height=\"{h}\" viewBox=\"{} {} {} {}\" preserveAspectRatio=\"{fit}\"><image width=\"{iw}\" height=\"{ih}\" href=\"{uri}\"/></svg></g>",
                    num(crop, "x", 0.0) * iw,
                    num(crop, "y", 0.0) * ih,
                    num(crop, "w", 1.0) * iw,
                    num(crop, "h", 1.0) * ih
                );
            } else {
                local += &format!(
                    "<image width=\"{w}\" height=\"{h}\" href=\"{uri}\" preserveAspectRatio=\"{fit}\" clip-path=\"url(#{clip})\"{gray}/>"
                );
            }
        } else {
            for p in array(&node["style"]["fills"]) {
                let (fill, a) = self.paint(p)?;
                local += &format!(
                    "<path d=\"{geometry}\" fill=\"{fill}\" fill-opacity=\"{a}\" fill-rule=\"{}\"/>",
                    xml(string(&node["path"], "fill_rule", "nonzero"))
                );
            }
        }
        if let Some(stroke) = node["style"].get("stroke").filter(|v| !v.is_null()) {
            let (paint, a) = self.paint(&stroke["paint"])?;
            let align = string(stroke, "align", "center");
            let width = num(stroke, "width", 1.0) * if align == "center" { 1.0 } else { 2.0 };
            let mut restriction = String::new();
            if align == "inside" {
                let id = self.id("strokeclip");
                self.defs += &format!("<clipPath id=\"{id}\"><path d=\"{geometry}\"/></clipPath>");
                restriction = format!(" clip-path=\"url(#{id})\"");
            }
            if align == "outside" {
                let id = self.id("strokemask");
                let w = num(&node["frame"], "w", 1.0);
                let h = num(&node["frame"], "h", 1.0);
                self.defs += &format!(
                    "<mask id=\"{id}\" maskUnits=\"userSpaceOnUse\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\"><rect x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" fill=\"white\"/><path d=\"{geometry}\" fill=\"black\"/></mask>",
                    -width,
                    -width,
                    w + 2.0 * width,
                    h + 2.0 * width,
                    -width,
                    -width,
                    w + 2.0 * width,
                    h + 2.0 * width
                );
                restriction = format!(" mask=\"url(#{id})\"");
            }
            let dash = array(&stroke["dash"])
                .iter()
                .filter_map(Value::as_f64)
                .map(|n| n.to_string())
                .collect::<Vec<_>>()
                .join(" ");
            local += &format!(
                "<path d=\"{geometry}\" fill=\"none\" stroke=\"{paint}\" stroke-opacity=\"{a}\" stroke-width=\"{width}\" stroke-dasharray=\"{dash}\" stroke-linecap=\"{}\" stroke-linejoin=\"{}\"{restriction}/>",
                xml(string(stroke, "cap", "butt")),
                xml(string(stroke, "join", "miter"))
            );
        }
        if kind == "text" && string(&node["text"], "overflow", "visible") == "clip" {
            let id = self.id("textclip");
            self.defs += &format!("<clipPath id=\"{id}\"><path d=\"{geometry}\"/></clipPath>");
            local = format!("<g clip-path=\"url(#{id})\">{local}</g>");
        }
        let mut content = format!("<g transform=\"matrix({transform})\">{local}</g>");
        if children {
            let mask_id = string(&node["mask"], "node_id", "");
            for child in array(&resolved["children"]) {
                if !mask_id.is_empty() && string(&child["node"], "id", "") == mask_id {
                    continue;
                }
                content += &self.node(child, true, true)?;
            }
            if kind == "group" && !mask_id.is_empty() {
                if node["mask"]["invert"].as_bool().unwrap_or(false) {
                    return Err(RenderError::Unsupported(
                        "inverted masks require the canonical compositor".into(),
                    ));
                }
                let source = array(&resolved["children"])
                    .iter()
                    .find(|child| string(&child["node"], "id", "") == mask_id)
                    .ok_or_else(|| RenderError::InvalidScene("Missing direct mask child".into()))?;
                let mask = self.node(source, true, true)?;
                let id = self.id("layermask");
                let mode = xml(string(&node["mask"], "mode", "alpha"));
                self.defs += &format!(
                    "<mask id=\"{id}\" mask-type=\"{mode}\" style=\"mask-type:{mode}\">{mask}</mask>"
                );
                content = format!("<g mask=\"url(#{id})\">{content}</g>");
            }
        }
        if kind == "group"
            && node
                .get("clip_content")
                .and_then(Value::as_bool)
                .unwrap_or(false)
        {
            let id = self.id("groupclip");
            self.defs += &format!(
                "<clipPath id=\"{id}\"><path d=\"{geometry}\" transform=\"matrix({transform})\"/></clipPath>"
            );
            content = format!("<g clip-path=\"url(#{id})\">{content}</g>");
        }
        if style {
            let opacity = num(&node["style"], "opacity", 1.0);
            let blend = xml(string(&node["style"], "blend_mode", "normal"));
            let filter = self
                .effects(&node["style"]["effects"], true)?
                .map(|id| format!(" filter=\"url(#{id})\""))
                .unwrap_or_default();
            content = format!(
                "<g opacity=\"{opacity}\" style=\"isolation:isolate;mix-blend-mode:{blend}\"{filter}>{content}</g>"
            );
        }
        Ok(content)
    }
    pub fn finish(self, width: f64, height: f64, body: String) -> String {
        format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"{width}\" height=\"{height}\" viewBox=\"0 0 {width} {height}\"><defs>{}</defs>{body}</svg>",
            self.defs
        )
    }
}

pub fn scene_artboard_svg(
    scene: &ResolvedScene,
    artboard_id: &str,
    assets: &AssetStore,
) -> RenderResult<String> {
    let value = scene_value(scene)?;
    let board = array(&value["artboards"])
        .iter()
        .find(|b| string(b, "id", "") == artboard_id)
        .ok_or_else(|| RenderError::InvalidScene("Artboard not found".into()))?;
    let (w, h) = (num(board, "width", 0.0), num(board, "height", 0.0));
    crate::checked_size(w, h, 67_108_864)?;
    let mut ctx = SvgContext::new(&value, assets);
    // A standalone SVG carries its font bytes; it must not depend on host-installed typography.
    for font in value["fonts"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
    {
        let id = string(font, "asset_id", "");
        if let Some(bytes) = assets.bytes.get(id) {
            let family = css_font_family(&embedded_font_family(font, bytes)?);
            ctx.defs += &format!(
                "<style>@font-face{{font-family:'{}';font-style:{};font-weight:{};src:url(data:font/ttf;base64,{})}}</style>",
                xml(&family),
                xml(string(font, "style", "normal")),
                num(font, "weight", 400.),
                STANDARD.encode(bytes)
            );
        }
    }
    let mut body = String::new();
    if !board["background"].is_null() {
        let (p, a) = ctx.paint(&board["background"])?;
        body += &format!("<rect width=\"{w}\" height=\"{h}\" fill=\"{p}\" fill-opacity=\"{a}\"/>");
    }
    for node in array(&board["nodes"]) {
        body += &ctx.node(node, true, true)?;
    }
    Ok(ctx.finish(w, h, body))
}
