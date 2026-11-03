mod charts;
mod model;
mod operations;
pub use charts::*;
pub use model::*;
pub use operations::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct DesignError {
    pub code: String,
    pub message: String,
}
impl std::fmt::Display for DesignError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for DesignError {}
pub(crate) fn err(code: &str, message: impl Into<String>) -> DesignError {
    DesignError {
        code: code.into(),
        message: message.into(),
    }
}
pub(crate) fn ensure(ok: bool, message: impl Into<String>) -> Result<(), DesignError> {
    if ok {
        Ok(())
    } else {
        Err(err("INVALID_DOCUMENT", message))
    }
}
fn finite(v: f64) -> bool {
    v.is_finite() && v.abs() <= 1e9
}
fn id(v: &str) -> bool {
    !v.is_empty() && v.len() <= 160 && !v.chars().any(|c| c.is_control() || c.is_whitespace())
}
fn frame(f: &Frame) -> bool {
    [f.x, f.y, f.w, f.h].into_iter().all(finite) && f.w > 0. && f.h > 0. && f.w <= 1e7 && f.h <= 1e7
}
fn color(c: &Color) -> bool {
    c.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v))
}
pub(crate) fn validate_paint(p: &Paint) -> bool {
    match p {
        Paint::Solid { color: c } => color(c),
        Paint::LinearGradient { from, to, stops } => {
            from.iter().chain(to).all(|v| finite(*v))
                && from != to
                && stops.len() >= 2
                && stops.len() <= 64
                && stops.iter().all(|s| {
                    s.offset.is_finite() && (0.0..=1.0).contains(&s.offset) && color(&s.color)
                })
                && stops.windows(2).all(|s| s[0].offset <= s[1].offset)
        }
    }
}
fn style(s: &NodeStyle) -> bool {
    if !s.opacity.is_finite()
        || !(0.0..=1.0).contains(&s.opacity)
        || s.fills.len() > 32
        || !s.fills.iter().all(validate_paint)
        || s.effects.len() > 32
    {
        return false;
    }
    if ![
        s.corner_radii.tl,
        s.corner_radii.tr,
        s.corner_radii.br,
        s.corner_radii.bl,
    ]
    .iter()
    .all(|v| finite(*v) && *v >= 0.)
    {
        return false;
    }
    if let Some(t) = &s.stroke {
        if !validate_paint(&t.paint)
            || !finite(t.width)
            || t.width < 0.
            || t.dash.len() > 64
            || !t.dash.iter().all(|d| d.is_finite() && *d > 0.)
        {
            return false;
        }
    }
    s.effects.iter().all(|e| match e {
        Effect::Blur { radius } => finite(*radius) && *radius >= 0. && *radius <= 10000.,
        Effect::Shadow {
            color: c,
            blur,
            offset_x,
            offset_y,
        } => {
            color(c)
                && finite(*blur)
                && *blur >= 0.
                && *blur <= 10000.
                && finite(*offset_x)
                && finite(*offset_y)
        }
        Effect::BlendIf {
            source, backdrop, ..
        } => [source, backdrop].iter().all(|a| {
            a.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v))
                && a.windows(2).all(|w| w[0] <= w[1])
        }),
    })
}
pub fn validate_document(d: &DesignDocument) -> Result<(), DesignError> {
    ensure(d.schema == DESIGN_SCHEMA, "schema must be outdeck.design/1")?;
    ensure(id(&d.id), "invalid document id")?;
    ensure(
        d.artboards.len() <= 4096 && d.nodes.len() <= 100000,
        "document exceeds resource limits",
    )?;
    let mut boards = BTreeSet::new();
    for b in &d.artboards {
        ensure(
            id(&b.id) && boards.insert(b.id.clone()),
            "duplicate/invalid artboard id",
        )?;
        ensure(frame(&b.frame), format!("invalid artboard frame: {}", b.id))?;
        ensure(
            b.background.as_ref().is_none_or(validate_paint),
            "invalid artboard background",
        )?;
    }
    for (k, a) in &d.assets {
        ensure(
            k == &a.id && id(k) && !a.uri.trim().is_empty() && !a.media_type.trim().is_empty(),
            "invalid asset",
        )?;
        ensure(
            a.width.is_none_or(|v| finite(v) && v > 0.)
                && a.height.is_none_or(|v| finite(v) && v > 0.),
            "invalid intrinsic asset size",
        )?;
    }
    for (k, f) in &d.fonts {
        ensure(
            k == &f.id && id(k) && !f.family.trim().is_empty() && (1..=1000).contains(&f.weight),
            "invalid font",
        )?;
        ensure(
            d.assets
                .get(&f.asset_id)
                .is_some_and(|a| a.kind == AssetKind::Font),
            format!("missing font asset: {}", f.asset_id),
        )?;
    }
    for (k, data) in &d.datasets {
        ensure(k == &data.id && id(k), "invalid dataset id")?;
        if data.provenance.kind == ProvenanceKind::Synthetic {
            ensure(
                data.provenance
                    .label
                    .as_ref()
                    .is_some_and(|v| !v.trim().is_empty()),
                "synthetic data requires an explicit label",
            )?;
        }
    }
    for (k, n) in &d.nodes {
        ensure(
            k == &n.id && id(k) && boards.contains(&n.artboard_id),
            format!("invalid node identity/artboard: {k}"),
        )?;
        ensure(
            frame(&n.frame) && finite(n.rotation) && style(&n.style),
            format!("invalid node geometry/style: {k}"),
        )?;
        if let Some(parent) = &n.parent_id {
            let p = d
                .nodes
                .get(parent)
                .ok_or_else(|| err("INVALID_PARENT", format!("missing parent {parent}")))?;
            ensure(
                parent != k
                    && p.artboard_id == n.artboard_id
                    && matches!(p.payload, NodeKind::Group { .. }),
                format!("invalid parent for {k}"),
            )?;
        }
        let mut current = n.parent_id.as_deref();
        let mut seen = BTreeSet::new();
        seen.insert(k.as_str());
        while let Some(parent) = current {
            ensure(
                seen.insert(parent) && seen.len() <= 256,
                "parent cycle or depth above 256",
            )?;
            current = d.nodes.get(parent).and_then(|p| p.parent_id.as_deref());
        }
        match &n.payload {
            NodeKind::Group {
                mask: Some(mask), ..
            } => {
                let child = d
                    .nodes
                    .get(&mask.node_id)
                    .ok_or_else(|| err("INVALID_MASK", format!("missing mask {}", mask.node_id)))?;
                ensure(
                    child.parent_id.as_deref() == Some(n.id.as_str())
                        && child.artboard_id == n.artboard_id,
                    "a group mask must reference one of its direct children",
                )?;
            }
            NodeKind::Text { text } => {
                ensure(
                    !text.runs.is_empty()
                        && text.runs.len() <= 10000
                        && finite(text.line_height)
                        && text.line_height > 0.,
                    "invalid text layout",
                )?;
                for r in &text.runs {
                    ensure(
                        d.fonts.contains_key(&r.font_id)
                            && finite(r.font_size)
                            && r.font_size > 0.
                            && r.font_size <= 100000.
                            && finite(r.letter_spacing)
                            && r.fill.as_ref().is_none_or(validate_paint),
                        "invalid text run or missing font",
                    )?;
                }
                ensure(
                    text.runs.iter().map(|r| r.text.len()).sum::<usize>() <= 1000000,
                    "text exceeds limit",
                )?;
            }
            NodeKind::Image { image } => {
                ensure(
                    d.assets
                        .get(&image.asset_id)
                        .is_some_and(|a| a.kind == AssetKind::Image),
                    "missing image asset",
                )?;
                ensure(image.crop.as_ref().is_none_or(frame), "invalid image crop")?;
            }
            NodeKind::Path { path } => {
                ensure(
                    !path.commands.is_empty()
                        && path.commands.len() <= 1000000
                        && matches!(path.commands.first(), Some(PathCommand::Move { .. })),
                    "path must start with move",
                )?;
                for c in &path.commands {
                    let vals = match c {
                        PathCommand::Move { x, y } | PathCommand::Line { x, y } => vec![*x, *y],
                        PathCommand::Cubic {
                            x1,
                            y1,
                            x2,
                            y2,
                            x,
                            y,
                        } => vec![*x1, *y1, *x2, *y2, *x, *y],
                        PathCommand::Quadratic { x1, y1, x, y } => vec![*x1, *y1, *x, *y],
                        PathCommand::Close => vec![],
                    };
                    ensure(vals.into_iter().all(finite), "invalid path coordinate")?;
                }
            }
            NodeKind::Legacy { legacy } => ensure(
                !legacy.source_type.is_empty() && !legacy.warning.is_empty(),
                "legacy content must retain type and warning",
            )?,
            _ => {}
        }
    }
    Ok(())
}
pub fn create_document(id: String, title: String) -> Result<DesignDocument, DesignError> {
    let mut d = DesignDocument {
        schema: DESIGN_SCHEMA.into(),
        id,
        title,
        version: 0,
        artboards: vec![],
        nodes: BTreeMap::new(),
        assets: BTreeMap::new(),
        fonts: BTreeMap::new(),
        datasets: BTreeMap::new(),
        metadata: Metadata::new(),
    };
    d.assets.insert(
        "asset:manrope".into(),
        Asset {
            id: "asset:manrope".into(),
            kind: AssetKind::Font,
            uri: "catalog/Manrope-Regular.ttf".into(),
            media_type: "font/ttf".into(),
            width: None,
            height: None,
            metadata: Metadata::new(),
        },
    );
    d.fonts.insert(
        "font:manrope".into(),
        Font {
            id: "font:manrope".into(),
            family: "Manrope".into(),
            asset_id: "asset:manrope".into(),
            weight: 400,
            style: FontStyle::Normal,
            metadata: Metadata::new(),
        },
    );
    validate_document(&d)?;
    Ok(d)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Capability {
    pub id: String,
    pub category: String,
    pub description: String,
}
pub fn capabilities() -> Vec<Capability> {
    let mut out = vec![];
    for (kind, category, description) in [
        ("node.rect", "node", "Rectangles with absolute corner radii"),
        ("node.ellipse", "node", "Ellipses"),
        ("node.path", "node", "Editable vector paths"),
        ("node.text", "node", "Font-linked text runs"),
        ("node.image", "node", "Asset-linked raster images"),
        ("node.group", "node", "Nested groups and clipping"),
        (
            "mask.alpha",
            "compositing",
            "Editable alpha masks from child text, paths or images",
        ),
        (
            "mask.luminance",
            "compositing",
            "Editable luminance masks with optional inversion",
        ),
        (
            "node.legacy",
            "node",
            "Lossless legacy storage; requires an explicit legacy renderer",
        ),
        ("paint.solid", "paint", "RGBA solid paint"),
        ("paint.linear_gradient", "paint", "Linear gradient paint"),
        ("effect.blur", "effect", "Image/group blur"),
        ("effect.shadow", "effect", "Drop shadow"),
        (
            "effect.blend_if",
            "effect",
            "Source/backdrop conditional blending",
        ),
    ] {
        out.push(Capability {
            id: kind.into(),
            category: category.into(),
            description: description.into(),
        });
    }
    for mode in [
        "normal",
        "multiply",
        "screen",
        "overlay",
        "darken",
        "lighten",
        "difference",
        "exclusion",
    ] {
        out.push(Capability {
            id: format!("blend.{mode}"),
            category: "compositing".into(),
            description: format!("{mode} compositing"),
        });
    }
    out
}
pub fn required_capabilities(d: &DesignDocument) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    let mut add_paint = |p: &Paint| {
        out.insert(
            match p {
                Paint::Solid { .. } => "paint.solid",
                Paint::LinearGradient { .. } => "paint.linear_gradient",
            }
            .into(),
        );
    };
    for b in &d.artboards {
        if let Some(p) = &b.background {
            add_paint(p);
        }
    }
    for n in d.nodes.values() {
        for p in &n.style.fills {
            add_paint(p);
        }
        if let Some(s) = &n.style.stroke {
            add_paint(&s.paint);
        }
        if let NodeKind::Text { text } = &n.payload {
            for r in &text.runs {
                if let Some(p) = &r.fill {
                    add_paint(p);
                }
            }
        }
    }
    for n in d.nodes.values() {
        if let NodeKind::Group {
            mask: Some(mask), ..
        } = &n.payload
        {
            out.insert(
                match mask.mode {
                    MaskMode::Alpha => "mask.alpha",
                    MaskMode::Luminance => "mask.luminance",
                }
                .into(),
            );
        }
        out.insert(format!(
            "node.{}",
            match n.payload {
                NodeKind::Rect => "rect",
                NodeKind::Ellipse => "ellipse",
                NodeKind::Path { .. } => "path",
                NodeKind::Text { .. } => "text",
                NodeKind::Image { .. } => "image",
                NodeKind::Group { .. } => "group",
                NodeKind::Legacy { .. } => "legacy",
            }
        ));
        out.insert(format!(
            "blend.{}",
            serde_json::to_value(n.style.blend_mode)
                .unwrap()
                .as_str()
                .unwrap()
        ));
        for e in &n.style.effects {
            out.insert(
                match e {
                    Effect::Blur { .. } => "effect.blur",
                    Effect::Shadow { .. } => "effect.shadow",
                    Effect::BlendIf { .. } => "effect.blend_if",
                }
                .into(),
            );
        }
    }
    out
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ResolvedNode {
    pub node: Node,
    pub transform: Affine,
    pub children: Vec<ResolvedNode>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ResolvedArtboard {
    pub id: String,
    pub name: String,
    pub frame: Frame,
    pub width: f64,
    pub height: f64,
    pub background: Option<Paint>,
    pub clip_content: bool,
    pub nodes: Vec<ResolvedNode>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ResolvedScene {
    pub schema: String,
    pub document_id: String,
    pub version: u64,
    pub artboards: Vec<ResolvedArtboard>,
    pub assets: BTreeMap<String, Asset>,
    pub fonts: BTreeMap<String, Font>,
    pub datasets: BTreeMap<String, Dataset>,
}
pub fn multiply(a: Affine, b: Affine) -> Affine {
    [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    ]
}
pub fn resolve_document(d: &DesignDocument) -> Result<ResolvedScene, DesignError> {
    validate_document(d)?;
    let mut hierarchy: BTreeMap<(&str, Option<&str>), Vec<&Node>> = BTreeMap::new();
    for node in d.nodes.values() {
        hierarchy
            .entry((&node.artboard_id, node.parent_id.as_deref()))
            .or_default()
            .push(node);
    }
    for siblings in hierarchy.values_mut() {
        siblings.sort_by(|a, b| (a.z_index, &a.id).cmp(&(b.z_index, &b.id)));
    }
    fn children(
        hierarchy: &BTreeMap<(&str, Option<&str>), Vec<&Node>>,
        board: &str,
        parent: Option<&str>,
        m: Affine,
    ) -> Vec<ResolvedNode> {
        hierarchy
            .get(&(board, parent))
            .into_iter()
            .flatten()
            .map(|&n| {
                let t = n.rotation.to_radians();
                let (c, s) = (t.cos(), t.sin());
                let (cx, cy) = (n.frame.w / 2., n.frame.h / 2.);
                let local = [
                    c,
                    s,
                    -s,
                    c,
                    n.frame.x + cx - c * cx + s * cy,
                    n.frame.y + cy - s * cx - c * cy,
                ];
                let transform = multiply(m, local);
                ResolvedNode {
                    node: n.clone(),
                    transform,
                    children: children(hierarchy, board, Some(&n.id), transform),
                }
            })
            .collect()
    }
    Ok(ResolvedScene {
        schema: "outdeck.scene/1".into(),
        document_id: d.id.clone(),
        version: d.version,
        artboards: d
            .artboards
            .iter()
            .map(|b| ResolvedArtboard {
                id: b.id.clone(),
                name: b.name.clone(),
                frame: b.frame.clone(),
                width: b.frame.w,
                height: b.frame.h,
                background: b.background.clone(),
                clip_content: b.clip_content,
                nodes: children(&hierarchy, &b.id, None, [1., 0., 0., 1., 0., 0.]),
            })
            .collect(),
        assets: d.assets.clone(),
        fonts: d.fonts.clone(),
        datasets: d.datasets.clone(),
    })
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum CoreRequest {
    Create {
        id: String,
        #[serde(default)]
        title: String,
    },
    Validate {
        document: DesignDocument,
    },
    Resolve {
        document: DesignDocument,
    },
    Capabilities,
    Apply {
        document: DesignDocument,
        base_version: u64,
        transaction_id: String,
        #[serde(default)]
        actor: Actor,
        operations: Vec<Operation>,
        #[serde(default)]
        allowed_capabilities: Option<Vec<String>>,
        #[serde(default)]
        editable_node_ids: Vec<String>,
    },
    Chart {
        document: DesignDocument,
        artboard_id: String,
        frame: Frame,
        dataset: Dataset,
        chart_type: ChartType,
        #[serde(default)]
        title: String,
        #[serde(default)]
        font_id: Option<String>,
        #[serde(default)]
        group_id: Option<String>,
    },
}
pub fn dispatch(request: CoreRequest) -> Result<Value, DesignError> {
    match request {
        CoreRequest::Create { id, title } => {
            Ok(json!({"ok":true,"document":create_document(id,title)?}))
        }
        CoreRequest::Validate { document } => {
            validate_document(&document)?;
            Ok(json!({"ok":true,"document":document}))
        }
        CoreRequest::Resolve { document } => {
            Ok(json!({"ok":true,"scene":resolve_document(&document)?}))
        }
        CoreRequest::Capabilities => Ok(json!({"ok":true,"capabilities":capabilities()})),
        CoreRequest::Apply {
            document,
            base_version,
            transaction_id,
            actor,
            operations,
            allowed_capabilities,
            editable_node_ids,
        } => {
            let (document, receipt) = apply_operations(
                &document,
                base_version,
                transaction_id,
                actor,
                &operations,
                allowed_capabilities.as_deref(),
                &editable_node_ids,
            )?;
            Ok(json!({"ok":true,"document":document,"receipt":receipt}))
        }
        CoreRequest::Chart {
            document,
            artboard_id,
            frame,
            dataset,
            chart_type,
            title,
            font_id,
            group_id,
        } => Ok(
            json!({"ok":true,"operations":compose_chart(&document,&artboard_id,frame,dataset,chart_type,&title,font_id.as_deref(),group_id.as_deref())?}),
        ),
    }
}
pub fn dispatch_json(input: &str) -> String {
    let result = serde_json::from_str::<CoreRequest>(input)
        .map_err(|e| {
            err(
                if e.to_string().contains("unknown field") {
                    "UNKNOWN_FIELD"
                } else {
                    "INVALID_JSON"
                },
                e.to_string(),
            )
        })
        .and_then(dispatch);
    match result {
        Ok(v) => v.to_string(),
        Err(e) => json!({"ok":false,"error":e}).to_string(),
    }
}

/// Small allocation ABI: input memory is caller-owned; response memory is freed with design_free.
#[unsafe(no_mangle)]
pub extern "C" fn design_alloc(len: usize) -> *mut u8 {
    if len > 32 * 1024 * 1024 {
        return std::ptr::null_mut();
    }
    let b = vec![0u8; len].into_boxed_slice();
    Box::into_raw(b) as *mut u8
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn design_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        unsafe {
            drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
        }
    }
}
#[cfg(target_arch = "wasm32")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn design_dispatch(ptr: *const u8, len: usize) -> u64 {
    if ptr.is_null() || len > 32 * 1024 * 1024 {
        return 0;
    }
    let input = unsafe { std::slice::from_raw_parts(ptr, len) };
    let output = match std::str::from_utf8(input) {
        Ok(s) => dispatch_json(s),
        Err(_) => {
            json!({"ok":false,"error":{"code":"INVALID_UTF8","message":"input must be UTF-8"}})
                .to_string()
        }
    };
    let bytes = output.into_bytes().into_boxed_slice();
    let len = bytes.len();
    let p = Box::into_raw(bytes) as *mut u8;
    (len as u64) << 32 | (p as u64 & 0xffff_ffff)
}
