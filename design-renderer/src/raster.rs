use crate::svg::{SvgContext, array, node_geometry, num, scene_value, string};
use crate::{
    AssetStore, RenderError, RenderOptions, RenderResult, RenderedArtboard, ResolvedScene,
    Viewport, checked_size,
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

#[derive(Clone)]
pub struct Layer {
    pub rgba: Vec<u8>,
    pub opacity: f32,
    pub blend: u32,
    pub conditions: Vec<Condition>,
}
#[derive(Clone, Copy)]
pub struct Condition {
    pub channel: u32,
    pub source: [f32; 4],
    pub backdrop: [f32; 4],
}
pub struct LayerPlan {
    pub width: u32,
    pub height: u32,
    pub boards: Vec<Vec<Layer>>,
}

pub fn render_scene_cpu(
    scene: &ResolvedScene,
    options: &RenderOptions,
    assets: &AssetStore,
) -> RenderResult<RenderedArtboard> {
    let board = scene
        .artboards
        .iter()
        .find(|b| options.artboard_id.as_ref().is_none_or(|id| &b.id == id))
        .ok_or_else(|| RenderError::InvalidScene("Artboard not found".into()))?;
    if !options.scale.is_finite() || options.scale <= 0.0 {
        return Err(RenderError::InvalidScene("Invalid scale".into()));
    }
    let (w, h) = checked_size(
        board.width * options.scale as f64,
        board.height * options.scale as f64,
        options.max_pixels,
    )?;
    let mut selected = scene.clone();
    selected.artboards.retain(|b| b.id == board.id);
    selected.artboards[0].frame.x = 0.;
    selected.artboards[0].frame.y = 0.;
    render_viewport_cpu_inner(
        &selected,
        &Viewport {
            width: w,
            height: h,
            zoom: options.scale as f64,
            max_pixels: options.max_pixels,
            ..Default::default()
        },
        assets,
        false,
    )
}
pub fn render_viewport_cpu(
    scene: &ResolvedScene,
    viewport: &Viewport,
    assets: &AssetStore,
) -> RenderResult<RenderedArtboard> {
    render_viewport_cpu_inner(scene, viewport, assets, true)
}
fn render_viewport_cpu_inner(
    scene: &ResolvedScene,
    viewport: &Viewport,
    assets: &AssetStore,
    overview: bool,
) -> RenderResult<RenderedArtboard> {
    let plan = prepare_layers_inner(scene, viewport, assets, overview)?;
    let mut rgba = vec![0; plan.width as usize * plan.height as usize * 4];
    for board in &plan.boards {
        let mut isolated = vec![0; rgba.len()];
        for layer in board {
            composite(&mut isolated, layer);
        }
        composite(
            &mut rgba,
            &Layer {
                rgba: isolated,
                opacity: 1.,
                blend: 0,
                conditions: vec![],
            },
        );
    }
    Ok(RenderedArtboard {
        width: plan.width,
        height: plan.height,
        rgba,
        warnings: vec![],
    })
}
#[cfg(feature = "gpu")]
pub fn prepare_layers(
    scene: &ResolvedScene,
    viewport: &Viewport,
    assets: &AssetStore,
) -> RenderResult<LayerPlan> {
    prepare_layers_inner(scene, viewport, assets, true)
}
fn prepare_layers_inner(
    scene: &ResolvedScene,
    viewport: &Viewport,
    assets: &AssetStore,
    allow_overview: bool,
) -> RenderResult<LayerPlan> {
    checked_size(
        viewport.width as f64,
        viewport.height as f64,
        viewport.max_pixels,
    )?;
    if !viewport.zoom.is_finite()
        || viewport.zoom <= 0.
        || !viewport.pan_x.is_finite()
        || !viewport.pan_y.is_finite()
    {
        return Err(RenderError::InvalidScene("Invalid camera".into()));
    }
    let value = scene_value(scene)?;
    let mut boards = vec![];
    let (w, h) = (viewport.width, viewport.height);
    // A bounded layer budget avoids allocating arbitrary document-size surfaces in the browser.
    let visible: Vec<_> = scene
        .artboards
        .iter()
        .filter(|b| {
            !b.clip_content || {
                let left = (b.frame.x - viewport.pan_x) * viewport.zoom;
                let top = (b.frame.y - viewport.pan_y) * viewport.zoom;
                left < w as f64
                    && top < h as f64
                    && left + b.width * viewport.zoom > 0.
                    && top + b.height * viewport.zoom > 0.
            }
        })
        .collect();
    fn node_count(nodes: &[design_core::ResolvedNode]) -> usize {
        nodes.iter().map(|n| 1 + node_count(&n.children)).sum()
    }
    let count: usize = visible.iter().map(|b| node_count(&b.nodes) + 1).sum();
    let overview = allow_overview && count as u64 * w as u64 * h as u64 > 33_554_432;
    let combine_overview = overview
        && visible.iter().all(|b| {
            b.clip_content
                && b.width * viewport.zoom <= 8192.
                && b.height * viewport.zoom <= 8192.
                && b.width * b.height * viewport.zoom * viewport.zoom <= 16_777_216.
        });
    let mut overview_pixels = combine_overview.then(|| vec![0; w as usize * h as usize * 4]);
    let mut allocated_pixels = if combine_overview {
        w as u64 * h as u64
    } else {
        0
    };
    if !overview && count as u64 * w as u64 * h as u64 > 268_435_456 {
        return Err(RenderError::InvalidScene(
            "Visible layer budget exceeded; zoom into fewer artboards".into(),
        ));
    }
    for board in array(&value["artboards"]) {
        if !visible.iter().any(|b| b.id == string(board, "id", "")) {
            continue;
        }
        let ox = num(&board["frame"], "x", 0.);
        let oy = num(&board["frame"], "y", 0.);
        let bw = num(board, "width", 0.) * viewport.zoom;
        let bh = num(board, "height", 0.) * viewport.zoom;
        // The interactive viewport can rasterize an ordinary stack in one pass.
        // Masks, effects and non-normal blends retain the canonical compositor;
        // exports also continue to use that compositor for pixel compatibility.
        if allow_overview && array(&board["nodes"]).iter().all(simple_viewport_node) {
            let camera = format!(
                "matrix({} 0 0 {} {} {})",
                viewport.zoom,
                viewport.zoom,
                (ox - viewport.pan_x) * viewport.zoom,
                (oy - viewport.pan_y) * viewport.zoom
            );
            let mut ctx = SvgContext::new(&value, assets);
            let mut body = String::new();
            if !board["background"].is_null() {
                let (paint, opacity) = ctx.paint(&board["background"])?;
                body += &format!(
                    "<rect width=\"{}\" height=\"{}\" fill=\"{paint}\" fill-opacity=\"{opacity}\"/>",
                    num(board, "width", 0.),
                    num(board, "height", 0.)
                );
            }
            for node in array(&board["nodes"]) {
                body += &ctx.node(node, true, true)?;
            }
            let mut rgba = raster_svg(
                &ctx.finish(
                    w as f64,
                    h as f64,
                    format!("<g transform=\"{camera}\">{body}</g>"),
                ),
                w,
                h,
                assets,
            )?;
            if board
                .get("clip_content")
                .and_then(Value::as_bool)
                .unwrap_or(true)
            {
                let mask = format!(
                    "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\"><g transform=\"{camera}\"><rect width=\"{}\" height=\"{}\" fill=\"white\"/></g></svg>",
                    num(board, "width", 0.),
                    num(board, "height", 0.)
                );
                clip(&mut rgba, &raster_svg(&mask, w, h, assets)?);
            }
            let layer = Layer {
                rgba,
                opacity: 1.,
                blend: 0,
                conditions: vec![],
            };
            if let Some(pixels) = &mut overview_pixels {
                composite(pixels, &layer);
            } else {
                allocated_pixels += w as u64 * h as u64;
                if allocated_pixels > 268_435_456 {
                    return Err(RenderError::InvalidScene(
                        "Overview exceeds memory budget; zoom into fewer artboards".into(),
                    ));
                }
                boards.push(vec![layer]);
            }
            continue;
        }
        if overview
            && board["clip_content"] == true
            && bw <= 8192.
            && bh <= 8192.
            && bw * bh <= 16_777_216.
        {
            let rendered = render_scene_cpu(
                scene,
                &RenderOptions {
                    artboard_id: Some(string(board, "id", "").into()),
                    scale: viewport.zoom as f32,
                    max_pixels: 16_777_216,
                },
                assets,
            )?;
            let mut rgba = vec![0; w as usize * h as usize * 4];
            let left = ((ox - viewport.pan_x) * viewport.zoom).round() as i64;
            let top = ((oy - viewport.pan_y) * viewport.zoom).round() as i64;
            for y in 0..rendered.height as i64 {
                let dy = top + y;
                if dy < 0 || dy >= h as i64 {
                    continue;
                }
                let sx = (-left).max(0);
                let ex = (w as i64 - left).min(rendered.width as i64);
                if ex <= sx {
                    continue;
                }
                let dst = (dy * w as i64 + left + sx) as usize * 4;
                let src = (y * rendered.width as i64 + sx) as usize * 4;
                let len = (ex - sx) as usize * 4;
                rgba[dst..dst + len].copy_from_slice(&rendered.rgba[src..src + len]);
            }
            let layer = Layer {
                rgba,
                opacity: 1.,
                blend: 0,
                conditions: vec![],
            };
            if let Some(pixels) = &mut overview_pixels {
                composite(pixels, &layer);
            } else {
                allocated_pixels += w as u64 * h as u64;
                if allocated_pixels > 268_435_456 {
                    return Err(RenderError::InvalidScene(
                        "Overview exceeds memory budget; zoom into fewer artboards".into(),
                    ));
                }
                boards.push(vec![layer]);
            }
            continue;
        }
        let resolved = visible
            .iter()
            .find(|b| b.id == string(board, "id", ""))
            .unwrap();
        allocated_pixels += (node_count(&resolved.nodes) + 1) as u64 * w as u64 * h as u64;
        if allocated_pixels > 268_435_456 {
            return Err(RenderError::InvalidScene(
                "Overview exceeds memory budget; zoom into fewer artboards".into(),
            ));
        }
        let camera = format!(
            "matrix({} 0 0 {} {} {})",
            viewport.zoom,
            viewport.zoom,
            (ox - viewport.pan_x) * viewport.zoom,
            (oy - viewport.pan_y) * viewport.zoom
        );
        let mut board_rgba = vec![0; w as usize * h as usize * 4];
        let mut layers = vec![];
        if !board["background"].is_null() {
            let mut ctx = SvgContext::new(&value, assets);
            let (p, a) = ctx.paint(&board["background"])?;
            let body = format!(
                "<g transform=\"{camera}\"><rect width=\"{}\" height=\"{}\" fill=\"{p}\" fill-opacity=\"{a}\"/></g>",
                num(board, "width", 0.),
                num(board, "height", 0.)
            );
            board_rgba = raster_svg(&ctx.finish(w as f64, h as f64, body), w, h, assets)?;
        }
        layers.push(Layer {
            rgba: board_rgba,
            opacity: 1.,
            blend: 0,
            conditions: vec![],
        });
        for node in array(&board["nodes"]) {
            if let Some(layer) = render_node(node, &value, assets, &camera, w, h)? {
                layers.push(layer);
            }
        }
        if board
            .get("clip_content")
            .and_then(Value::as_bool)
            .unwrap_or(true)
        {
            let mask = format!(
                "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\"><g transform=\"{camera}\"><rect width=\"{}\" height=\"{}\" fill=\"white\"/></g></svg>",
                num(board, "width", 0.),
                num(board, "height", 0.)
            );
            let mask = raster_svg(&mask, w, h, assets)?;
            for layer in &mut layers {
                clip(&mut layer.rgba, &mask);
            }
        }
        boards.push(layers);
    }
    if let Some(rgba) = overview_pixels {
        boards.push(vec![Layer {
            rgba,
            opacity: 1.,
            blend: 0,
            conditions: vec![],
        }]);
    }
    Ok(LayerPlan {
        width: w,
        height: h,
        boards,
    })
}

fn simple_viewport_node(resolved: &Value) -> bool {
    let node = &resolved["node"];
    if node.get("visible").and_then(Value::as_bool) == Some(false) {
        return true;
    }
    string(&node["style"], "blend_mode", "normal") == "normal"
        && array(&node["style"]["effects"]).is_empty()
        && node["mask"].is_null()
        && node.get("clip_content").and_then(Value::as_bool) != Some(true)
        && array(&resolved["children"])
            .iter()
            .all(simple_viewport_node)
}

#[cfg(test)]
mod viewport_tests {
    use super::*;

    #[test]
    fn simple_viewport_matches_the_canonical_compositor() {
        let mut document = serde_json::to_value(
            design_core::create_document("test".into(), "Viewport".into()).unwrap(),
        )
        .unwrap();
        document["artboards"] = json!([{"id":"a","name":"Page","frame":{"x":0,"y":0,"w":96,"h":80},"background":{"type":"solid","color":[1,1,1,1]}}]);
        document["nodes"] = json!({
            "a":{"id":"a","artboard_id":"a","kind":"rect","frame":{"x":8,"y":9,"w":55,"h":45},"style":{"fills":[{"type":"solid","color":[0.8,0.1,0.2,0.65]}],"corner_radii":{"tl":7,"tr":7,"bl":7,"br":7}}},
            "b":{"id":"b","artboard_id":"a","kind":"ellipse","frame":{"x":28,"y":17,"w":50,"h":45},"rotation":12,"style":{"opacity":0.8,"fills":[{"type":"solid","color":[0.1,0.2,0.9,0.7]}]}},
            "t":{"id":"t","artboard_id":"a","kind":"text","frame":{"x":6,"y":50,"w":80,"h":28},"text":{"runs":[{"text":"Olá!","font_id":"font:manrope","font_size":18}]}}
        });
        let document = serde_json::from_value(document).unwrap();
        let scene = design_core::resolve_document(&document).unwrap();
        let viewport = Viewport {
            width: 96,
            height: 80,
            ..Default::default()
        };
        let assets = AssetStore::default();
        let fast = render_viewport_cpu_inner(&scene, &viewport, &assets, true).unwrap();
        let canonical = render_viewport_cpu_inner(&scene, &viewport, &assets, false).unwrap();
        let mut worst = 0u8;
        let mut total = 0u64;
        for (a, b) in fast.rgba.iter().zip(&canonical.rgba) {
            let delta = a.abs_diff(*b);
            worst = worst.max(delta);
            total += delta as u64;
        }
        assert!(worst <= 4, "maximum channel difference: {worst}");
        assert!(
            total < fast.rgba.len() as u64,
            "average difference is too large: {total}"
        );
    }

    #[test]
    fn complex_features_keep_the_canonical_path() {
        for style in [
            json!({"blend_mode":"multiply"}),
            json!({"effects":[{"type":"blur","radius":3}]}),
            json!({}),
        ] {
            let mut node = json!({"node":{"kind":"group","style":style},"children":[]});
            if node["node"]["style"].as_object().unwrap().is_empty() {
                node["node"]["mask"] = json!({"node_id":"x"});
            }
            assert!(!simple_viewport_node(&node));
        }
    }
}
pub(crate) fn render_node(
    resolved: &Value,
    scene: &Value,
    assets: &AssetStore,
    camera: &str,
    w: u32,
    h: u32,
) -> RenderResult<Option<Layer>> {
    let node = &resolved["node"];
    if node.get("visible").and_then(Value::as_bool) == Some(false) {
        return Ok(None);
    }
    let group = string(node, "kind", "") == "group";
    let mut own = resolved.clone();
    own["node"]["style"]["opacity"] = json!(1.);
    own["node"]["style"]["blend_mode"] = json!("normal");
    own["node"]["style"]["effects"] = json!([]);
    let mut ctx = SvgContext::new(scene, assets);
    let body = ctx.node(&own, false, false)?;
    let svg = ctx.finish(
        w as f64,
        h as f64,
        format!("<g transform=\"{camera}\">{body}</g>"),
    );
    let mut rgba = raster_svg(&svg, w, h, assets)?;
    let mask_id = string(&node["mask"], "node_id", "");
    for child in array(&resolved["children"]) {
        if !mask_id.is_empty() && string(&child["node"], "id", "") == mask_id {
            continue;
        }
        if let Some(layer) = render_node(child, scene, assets, camera, w, h)? {
            composite(&mut rgba, &layer);
        }
    }
    if group && !mask_id.is_empty() {
        let source = array(&resolved["children"])
            .iter()
            .find(|child| string(&child["node"], "id", "") == mask_id)
            .ok_or_else(|| RenderError::InvalidScene("Missing direct mask child".into()))?;
        let mut matte = vec![0; rgba.len()];
        if let Some(layer) = render_node(source, scene, assets, camera, w, h)? {
            composite(&mut matte, &layer);
        }
        let luminance = string(&node["mask"], "mode", "alpha") == "luminance";
        let invert = node["mask"]["invert"].as_bool().unwrap_or(false);
        for (p, m) in rgba.chunks_exact_mut(4).zip(matte.chunks_exact(4)) {
            let mut amount = m[3] as f32 / 255.;
            if luminance {
                amount *=
                    (m[0] as f32 * 0.2126 + m[1] as f32 * 0.7152 + m[2] as f32 * 0.0722) / 255.;
            }
            if invert {
                amount = 1. - amount;
            }
            p[3] = (p[3] as f32 * amount).round() as u8;
        }
    }
    if group
        && node
            .get("clip_content")
            .and_then(Value::as_bool)
            .unwrap_or(false)
    {
        let geometry = node_geometry(node)?;
        let transform = array(&resolved["transform"])
            .iter()
            .map(|x| x.to_string())
            .collect::<Vec<_>>()
            .join(" ");
        let mask = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\"><g transform=\"{camera}\"><path d=\"{geometry}\" transform=\"matrix({transform})\" fill=\"white\"/></g></svg>"
        );
        clip(&mut rgba, &raster_svg(&mask, w, h, assets)?);
    }
    let effects: Vec<Value> = array(&node["style"]["effects"])
        .iter()
        .filter(|e| string(e, "type", "") != "blend_if")
        .cloned()
        .collect();
    if !effects.is_empty() {
        let mut scaled = effects;
        let scale = camera
            .strip_prefix("matrix(")
            .and_then(|s| s.split_whitespace().next())
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(1.);
        for e in &mut scaled {
            for key in ["radius", "blur", "offset_x", "offset_y"] {
                if let Some(v) = e.get(key).and_then(Value::as_f64) {
                    e[key] = json!(v * scale);
                }
            }
        }
        let png = RenderedArtboard {
            width: w,
            height: h,
            rgba,
            warnings: vec![],
        }
        .encode_png()?;
        let mut ctx = SvgContext::new(scene, assets);
        let filter = ctx.effects(&json!(scaled), false)?.unwrap();
        let body = format!(
            "<image width=\"{w}\" height=\"{h}\" href=\"data:image/png;base64,{}\" filter=\"url(#{filter})\"/>",
            STANDARD.encode(png)
        );
        rgba = raster_svg(&ctx.finish(w as f64, h as f64, body), w, h, assets)?;
    }
    let conditions = array(&node["style"]["effects"])
        .iter()
        .filter(|e| string(e, "type", "") == "blend_if")
        .map(|e| {
            let thresholds = |key: &str| {
                let a = array(&e[key]);
                std::array::from_fn(|i| {
                    a.get(i)
                        .and_then(Value::as_f64)
                        .unwrap_or(if i < 2 { 0. } else { 1. }) as f32
                })
            };
            Condition {
                channel: match string(e, "channel", "luminance") {
                    "r" => 1,
                    "g" => 2,
                    "b" => 3,
                    _ => 0,
                },
                source: thresholds("source"),
                backdrop: thresholds("backdrop"),
            }
        })
        .collect();
    Ok(Some(Layer {
        rgba,
        opacity: num(&node["style"], "opacity", 1.) as f32,
        blend: blend_index(string(&node["style"], "blend_mode", "normal")),
        conditions,
    }))
}
pub(crate) fn raster_svg(svg: &str, w: u32, h: u32, assets: &AssetStore) -> RenderResult<Vec<u8>> {
    let mut options = crate::usvg::Options::default();
    options.fontdb = assets.font_database();
    options.image_href_resolver.resolve_string = Box::new(|_, _| None);
    let tree = crate::usvg::Tree::from_str(svg, &options)
        .map_err(|e| RenderError::Raster(e.to_string()))?;
    let mut pixmap = resvg::tiny_skia::Pixmap::new(w, h)
        .ok_or_else(|| RenderError::Raster("Allocation failed".into()))?;
    resvg::render(
        &tree,
        resvg::tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    let mut rgba = pixmap.take();
    for p in rgba.chunks_exact_mut(4) {
        if p[3] > 0 {
            let a = p[3] as f32 / 255.;
            for c in &mut p[..3] {
                *c = (*c as f32 / a).round().min(255.) as u8;
            }
        }
    }
    Ok(rgba)
}
fn clip(rgba: &mut [u8], mask: &[u8]) {
    for (p, m) in rgba.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
        p[3] = (p[3] as u16 * m[3] as u16 / 255) as u8;
    }
}
pub fn blend_index(s: &str) -> u32 {
    match s {
        "multiply" => 1,
        "screen" => 2,
        "overlay" => 3,
        "darken" => 4,
        "lighten" => 5,
        "difference" => 6,
        "exclusion" => 7,
        _ => 0,
    }
}
fn threshold(v: f32, t: [f32; 4]) -> f32 {
    let up = if t[0] == t[1] {
        if v >= t[0] { 1. } else { 0. }
    } else {
        ((v - t[0]) / (t[1] - t[0])).clamp(0., 1.)
    };
    let down = if t[2] == t[3] {
        if v <= t[3] { 1. } else { 0. }
    } else {
        ((t[3] - v) / (t[3] - t[2])).clamp(0., 1.)
    };
    up.min(down)
}
fn channel(c: [f32; 3], ch: u32) -> f32 {
    match ch {
        1 => c[0],
        2 => c[1],
        3 => c[2],
        _ => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722,
    }
}
pub fn composite(backdrop: &mut [u8], layer: &Layer) {
    for (b, s) in backdrop.chunks_exact_mut(4).zip(layer.rgba.chunks_exact(4)) {
        let cb = [b[0] as f32 / 255., b[1] as f32 / 255., b[2] as f32 / 255.];
        let cs = [s[0] as f32 / 255., s[1] as f32 / 255., s[2] as f32 / 255.];
        let ab = b[3] as f32 / 255.;
        let mut a = s[3] as f32 / 255. * layer.opacity;
        for c in &layer.conditions {
            a *= threshold(channel(cs, c.channel), c.source)
                * threshold(channel(cb, c.channel), c.backdrop);
        }
        let alpha = a + ab * (1. - a);
        if alpha <= 0. {
            b.fill(0);
            continue;
        }
        for i in 0..3 {
            let blend = match layer.blend {
                1 => cb[i] * cs[i],
                2 => cb[i] + cs[i] - cb[i] * cs[i],
                3 => {
                    if cb[i] <= 0.5 {
                        2. * cb[i] * cs[i]
                    } else {
                        1. - 2. * (1. - cb[i]) * (1. - cs[i])
                    }
                }
                4 => cb[i].min(cs[i]),
                5 => cb[i].max(cs[i]),
                6 => (cb[i] - cs[i]).abs(),
                7 => cb[i] + cs[i] - 2. * cb[i] * cs[i],
                _ => cs[i],
            };
            b[i] = (((1. - a) * ab * cb[i] + (1. - ab) * a * cs[i] + a * ab * blend) / alpha * 255.)
                .round()
                .clamp(0., 255.) as u8;
        }
        b[3] = (alpha * 255.).round().clamp(0., 255.) as u8;
    }
}
