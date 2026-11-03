use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub const DESIGN_SCHEMA: &str = "outdeck.design/1";
pub type Color = [f32; 4];
pub type Affine = [f64; 6];
pub type Metadata = BTreeMap<String, Value>;
pub fn yes() -> bool {
    true
}
pub fn one() -> f64 {
    1.0
}
pub fn weight() -> u16 {
    400
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GradientStop {
    pub offset: f64,
    pub color: Color,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Paint {
    Solid {
        color: Color,
    },
    LinearGradient {
        from: [f64; 2],
        to: [f64; 2],
        stops: Vec<GradientStop>,
    },
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlendMode {
    #[default]
    Normal,
    Multiply,
    Screen,
    Overlay,
    Darken,
    Lighten,
    Difference,
    Exclusion,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CornerRadii {
    pub tl: f64,
    pub tr: f64,
    pub br: f64,
    pub bl: f64,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StrokeAlign {
    Inside,
    #[default]
    Center,
    Outside,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LineCap {
    #[default]
    Butt,
    Round,
    Square,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LineJoin {
    #[default]
    Miter,
    Round,
    Bevel,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Stroke {
    pub paint: Paint,
    pub width: f64,
    #[serde(default)]
    pub align: StrokeAlign,
    #[serde(default)]
    pub dash: Vec<f64>,
    #[serde(default)]
    pub cap: LineCap,
    #[serde(default)]
    pub join: LineJoin,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BlendChannel {
    Luminance,
    R,
    G,
    B,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum Effect {
    Blur {
        radius: f64,
    },
    Shadow {
        color: Color,
        blur: f64,
        offset_x: f64,
        offset_y: f64,
    },
    BlendIf {
        channel: BlendChannel,
        source: [f64; 4],
        backdrop: [f64; 4],
    },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NodeStyle {
    #[serde(default = "one")]
    pub opacity: f64,
    #[serde(default)]
    pub blend_mode: BlendMode,
    #[serde(default)]
    pub fills: Vec<Paint>,
    #[serde(default)]
    pub stroke: Option<Stroke>,
    #[serde(default)]
    pub corner_radii: CornerRadii,
    #[serde(default)]
    pub effects: Vec<Effect>,
}
impl Default for NodeStyle {
    fn default() -> Self {
        Self {
            opacity: 1.0,
            blend_mode: BlendMode::Normal,
            fills: vec![],
            stroke: None,
            corner_radii: CornerRadii::default(),
            effects: vec![],
        }
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum PathCommand {
    Move {
        x: f64,
        y: f64,
    },
    Line {
        x: f64,
        y: f64,
    },
    Cubic {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        x: f64,
        y: f64,
    },
    Quadratic {
        x1: f64,
        y1: f64,
        x: f64,
        y: f64,
    },
    Close,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FillRule {
    #[default]
    Nonzero,
    Evenodd,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PathData {
    pub commands: Vec<PathCommand>,
    #[serde(default)]
    pub fill_rule: FillRule,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TextRun {
    pub text: String,
    pub font_id: String,
    pub font_size: f64,
    #[serde(default)]
    pub fill: Option<Paint>,
    #[serde(default)]
    pub letter_spacing: f64,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextAlign {
    #[default]
    Left,
    Center,
    Right,
    Justify,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerticalAlign {
    #[default]
    Top,
    Middle,
    Bottom,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TextData {
    pub runs: Vec<TextRun>,
    #[serde(default)]
    pub align: TextAlign,
    #[serde(default)]
    pub vertical_align: VerticalAlign,
    #[serde(default = "one")]
    pub line_height: f64,
    #[serde(default = "yes")]
    pub wrap: bool,
    #[serde(default)]
    pub overflow: TextOverflow,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TextOverflow {
    #[default]
    Visible,
    Clip,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImageFit {
    #[default]
    Cover,
    Contain,
    Stretch,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImageTreatment {
    #[default]
    Original,
    Grayscale,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImageData {
    pub asset_id: String,
    #[serde(default)]
    pub fit: ImageFit,
    #[serde(default)]
    pub crop: Option<Frame>,
    #[serde(default)]
    pub treatment: ImageTreatment,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LegacyData {
    pub source_type: String,
    pub payload: Value,
    pub warning: String,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaskMode {
    Alpha,
    Luminance,
}
impl Default for MaskMode {
    fn default() -> Self {
        Self::Alpha
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GroupMask {
    pub node_id: String,
    #[serde(default)]
    pub mode: MaskMode,
    #[serde(default)]
    pub invert: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum NodeKind {
    Rect,
    Ellipse,
    Path {
        path: PathData,
    },
    Text {
        text: TextData,
    },
    Image {
        image: ImageData,
    },
    Group {
        #[serde(default)]
        clip_content: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mask: Option<GroupMask>,
    },
    Legacy {
        legacy: LegacyData,
    },
}
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Node {
    pub id: String,
    pub artboard_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub frame: Frame,
    pub rotation: f64,
    pub z_index: i32,
    pub visible: bool,
    pub locked: bool,
    pub user_edited: bool,
    pub style: NodeStyle,
    pub metadata: Metadata,
    #[serde(flatten)]
    pub payload: NodeKind,
}
#[derive(Deserialize)]
struct NodeWire {
    id: String,
    artboard_id: String,
    #[serde(default)]
    parent_id: Option<String>,
    #[serde(default)]
    name: String,
    frame: Frame,
    #[serde(default)]
    rotation: f64,
    #[serde(default)]
    z_index: i32,
    #[serde(default = "yes")]
    visible: bool,
    #[serde(default)]
    locked: bool,
    #[serde(default)]
    user_edited: bool,
    #[serde(default)]
    style: NodeStyle,
    #[serde(default)]
    metadata: Metadata,
    #[serde(flatten)]
    payload: NodeKind,
}
impl<'de> Deserialize<'de> for Node {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        let map = value
            .as_object()
            .ok_or_else(|| serde::de::Error::custom("node must be an object"))?;
        let specific = match map.get("kind").and_then(Value::as_str) {
            Some("path") => Some("path"),
            Some("text") => Some("text"),
            Some("image") => Some("image"),
            Some("group") => Some("clip_content"),
            Some("legacy") => Some("legacy"),
            Some("rect" | "ellipse") => None,
            _ => return Err(serde::de::Error::custom("unknown node kind")),
        };
        for key in map.keys() {
            if ![
                "id",
                "artboard_id",
                "parent_id",
                "name",
                "frame",
                "rotation",
                "z_index",
                "visible",
                "locked",
                "user_edited",
                "style",
                "metadata",
                "kind",
            ]
            .contains(&key.as_str())
                && specific != Some(key.as_str())
                && !(map.get("kind").and_then(Value::as_str) == Some("group") && key == "mask")
            {
                return Err(serde::de::Error::custom(format!(
                    "unknown node field: {key}"
                )));
            }
        }
        let n: NodeWire = serde_json::from_value(value).map_err(serde::de::Error::custom)?;
        Ok(Self {
            id: n.id,
            artboard_id: n.artboard_id,
            parent_id: n.parent_id,
            name: n.name,
            frame: n.frame,
            rotation: n.rotation,
            z_index: n.z_index,
            visible: n.visible,
            locked: n.locked,
            user_edited: n.user_edited,
            style: n.style,
            metadata: n.metadata,
            payload: n.payload,
        })
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Artboard {
    pub id: String,
    pub name: String,
    pub frame: Frame,
    #[serde(default)]
    pub background: Option<Paint>,
    #[serde(default = "yes")]
    pub clip_content: bool,
    #[serde(default)]
    pub locked: bool,
    #[serde(default)]
    pub metadata: Metadata,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AssetKind {
    Image,
    Font,
    Binary,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Asset {
    pub id: String,
    pub kind: AssetKind,
    pub uri: String,
    pub media_type: String,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub metadata: Metadata,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FontStyle {
    #[default]
    Normal,
    Italic,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Font {
    pub id: String,
    pub family: String,
    pub asset_id: String,
    #[serde(default = "weight")]
    pub weight: u16,
    #[serde(default)]
    pub style: FontStyle,
    #[serde(default)]
    pub metadata: Metadata,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProvenanceKind {
    Provided,
    Synthetic,
    Derived,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Provenance {
    pub kind: ProvenanceKind,
    #[serde(default)]
    pub source_message_id: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Dataset {
    pub id: String,
    pub data: Value,
    pub provenance: Provenance,
    #[serde(default)]
    pub metadata: Metadata,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DesignDocument {
    pub schema: String,
    pub id: String,
    pub title: String,
    pub version: u64,
    pub artboards: Vec<Artboard>,
    pub nodes: BTreeMap<String, Node>,
    pub assets: BTreeMap<String, Asset>,
    pub fonts: BTreeMap<String, Font>,
    pub datasets: BTreeMap<String, Dataset>,
    #[serde(default)]
    pub metadata: Metadata,
}
