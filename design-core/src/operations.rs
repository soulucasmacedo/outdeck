use crate::*;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Actor {
    #[default]
    User,
    Agent,
    System,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", deny_unknown_fields)]
pub enum Operation {
    #[serde(rename = "document.title")]
    DocumentTitle { title: String },
    #[serde(rename = "artboard.add")]
    ArtboardAdd {
        artboard: Artboard,
        #[serde(default)]
        index: Option<usize>,
    },
    #[serde(rename = "artboard.replace")]
    ArtboardReplace { artboard: Artboard },
    #[serde(rename = "artboard.remove")]
    ArtboardRemove {
        id: String,
        #[serde(default)]
        cascade: bool,
    },
    #[serde(rename = "node.add")]
    NodeAdd { node: Node },
    #[serde(rename = "node.replace")]
    NodeReplace { node: Node },
    #[serde(rename = "node.update")]
    NodeUpdate { id: String, patch: Value },
    #[serde(rename = "node.remove")]
    NodeRemove {
        id: String,
        #[serde(default)]
        cascade: bool,
    },
    #[serde(rename = "asset.put")]
    AssetPut { asset: Asset },
    #[serde(rename = "asset.remove")]
    AssetRemove { id: String },
    #[serde(rename = "font.put")]
    FontPut { font: Font },
    #[serde(rename = "font.remove")]
    FontRemove { id: String },
    #[serde(rename = "dataset.put")]
    DatasetPut { dataset: Dataset },
    #[serde(rename = "dataset.remove")]
    DatasetRemove { id: String },
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ApplyReceipt {
    pub transaction_id: String,
    pub base_version: u64,
    pub version: u64,
    pub changed: bool,
    pub applied_operations: usize,
    pub changed_nodes: Vec<String>,
    pub changed_artboards: Vec<String>,
    pub required_capabilities: Vec<String>,
    pub undo: Vec<Operation>,
}
fn guard(
    d: &DesignDocument,
    n: &Node,
    actor: Actor,
    editable: &[String],
) -> Result<(), DesignError> {
    if actor != Actor::Agent {
        return Ok(());
    }
    if d.artboards
        .iter()
        .find(|b| b.id == n.artboard_id)
        .is_some_and(|b| b.locked)
    {
        return Err(err("LOCKED", "artboard is locked"));
    }
    let mut current = Some(n);
    let mut visited = BTreeSet::new();
    while let Some(v) = current {
        if !visited.insert(&v.id) || visited.len() > 256 {
            return Err(err("INVALID_PARENT", "parent cycle or excessive nesting"));
        }
        if v.locked {
            return Err(err("LOCKED", format!("node/ancestor {} is locked", v.id)));
        }
        current = v.parent_id.as_ref().and_then(|p| d.nodes.get(p));
    }
    if n.user_edited && !editable.contains(&n.id) {
        return Err(err(
            "MANUAL_CONTENT",
            format!("explicit authorization required for {}", n.id),
        ));
    }
    Ok(())
}
fn merge(target: &mut Value, patch: &Value) {
    if let (Value::Object(t), Value::Object(p)) = (&mut *target, patch) {
        for (k, v) in p {
            if v.is_object() && t.get(k).is_some_and(Value::is_object) {
                merge(t.get_mut(k).unwrap(), v);
            } else {
                t.insert(k.clone(), v.clone());
            }
        }
    } else {
        *target = patch.clone();
    }
}
fn descendants(d: &DesignDocument, id: &str) -> BTreeSet<String> {
    let mut ids = BTreeSet::from([id.to_string()]);
    loop {
        let old = ids.len();
        for n in d.nodes.values() {
            if n.parent_id.as_ref().is_some_and(|p| ids.contains(p)) {
                ids.insert(n.id.clone());
            }
        }
        if old == ids.len() {
            return ids;
        }
    }
}
fn decode<T: serde::de::DeserializeOwned>(v: Value) -> Result<T, DesignError> {
    serde_json::from_value(v).map_err(|e| {
        err(
            if e.to_string().contains("unknown") {
                "UNKNOWN_FIELD"
            } else {
                "INVALID_OPERATION"
            },
            e.to_string(),
        )
    })
}
fn apply_one(
    d: &mut DesignDocument,
    op: &Operation,
    actor: Actor,
    editable: &[String],
) -> Result<Vec<Operation>, DesignError> {
    Ok(match op {
        Operation::DocumentTitle { title } => {
            let old = std::mem::replace(&mut d.title, title.clone());
            vec![Operation::DocumentTitle { title: old }]
        }
        Operation::ArtboardAdd { artboard, index } => {
            if d.artboards.iter().any(|b| b.id == artboard.id) {
                return Err(err("DUPLICATE_ID", "artboard already exists"));
            }
            if actor == Actor::Agent && artboard.locked {
                return Err(err("LOCKED", "agent cannot lock artboards"));
            }
            d.artboards.insert(
                index.unwrap_or(d.artboards.len()).min(d.artboards.len()),
                artboard.clone(),
            );
            vec![Operation::ArtboardRemove {
                id: artboard.id.clone(),
                cascade: true,
            }]
        }
        Operation::ArtboardReplace { artboard } => {
            let i = d
                .artboards
                .iter()
                .position(|b| b.id == artboard.id)
                .ok_or_else(|| err("NOT_FOUND", "artboard missing"))?;
            if actor == Actor::Agent
                && (d.artboards[i].locked || d.artboards[i].locked != artboard.locked)
            {
                return Err(err(
                    "LOCKED",
                    "agent cannot change a locked artboard or lock state",
                ));
            }
            let old = std::mem::replace(&mut d.artboards[i], artboard.clone());
            vec![Operation::ArtboardReplace { artboard: old }]
        }
        Operation::ArtboardRemove { id, cascade } => {
            let i = d
                .artboards
                .iter()
                .position(|b| &b.id == id)
                .ok_or_else(|| err("NOT_FOUND", "artboard missing"))?;
            if actor == Actor::Agent && d.artboards[i].locked {
                return Err(err("LOCKED", "artboard locked"));
            }
            let nodes: Vec<_> = d
                .nodes
                .values()
                .filter(|n| &n.artboard_id == id)
                .cloned()
                .collect();
            if !cascade && !nodes.is_empty() {
                return Err(err(
                    "HAS_CHILDREN",
                    "cascade required to remove artboard nodes",
                ));
            }
            for n in &nodes {
                guard(d, n, actor, editable)?;
            }
            let b = d.artboards.remove(i);
            let mut inverse = vec![Operation::ArtboardAdd {
                artboard: b,
                index: Some(i),
            }];
            for n in nodes {
                d.nodes.remove(&n.id);
                inverse.push(Operation::NodeAdd { node: n });
            }
            inverse
        }
        Operation::NodeAdd { node } => {
            if d.nodes.contains_key(&node.id) {
                return Err(err("DUPLICATE_ID", "node already exists"));
            }
            if actor == Actor::Agent && (node.locked || node.user_edited) {
                return Err(err("LOCKED", "agent cannot set protection flags"));
            }
            if let Some(parent) = node.parent_id.as_ref().and_then(|id| d.nodes.get(id)) {
                guard(d, parent, actor, editable)?;
            }
            if actor == Actor::Agent
                && d.artboards
                    .iter()
                    .find(|b| b.id == node.artboard_id)
                    .is_some_and(|b| b.locked)
            {
                return Err(err("LOCKED", "artboard locked"));
            }
            let mut n = node.clone();
            if actor == Actor::User {
                n.user_edited = true;
            }
            d.nodes.insert(n.id.clone(), n);
            vec![Operation::NodeRemove {
                id: node.id.clone(),
                cascade: true,
            }]
        }
        Operation::NodeReplace { node } => {
            let old = d
                .nodes
                .get(&node.id)
                .ok_or_else(|| err("NOT_FOUND", "node missing"))?
                .clone();
            guard(d, &old, actor, editable)?;
            if actor == Actor::Agent
                && (old.locked != node.locked || old.user_edited != node.user_edited)
            {
                return Err(err("LOCKED", "agent cannot change protection flags"));
            }
            let mut n = node.clone();
            guard(d, &n, actor, editable)?;
            if actor == Actor::User && n != old {
                n.user_edited = true;
            }
            d.nodes.insert(n.id.clone(), n);
            vec![Operation::NodeReplace { node: old }]
        }
        Operation::NodeUpdate { id, patch } => {
            let old = d
                .nodes
                .get(id)
                .ok_or_else(|| err("NOT_FOUND", "node missing"))?
                .clone();
            guard(d, &old, actor, editable)?;
            let p = patch
                .as_object()
                .ok_or_else(|| err("INVALID_OPERATION", "patch must be an object"))?;
            if p.contains_key("id") || p.contains_key("kind") {
                return Err(err(
                    "IMMUTABLE_FIELD",
                    "use node.replace to change kind; ids are immutable",
                ));
            }
            if actor == Actor::Agent && (p.contains_key("locked") || p.contains_key("user_edited"))
            {
                return Err(err("LOCKED", "agent cannot change protection flags"));
            }
            let mut value = serde_json::to_value(&old).unwrap();
            merge(&mut value, patch);
            // Partial run edits inherit existing typography; the array still
            // defines the new run count. New runs require their own text.
            if let NodeKind::Text { text } = &old.payload {
                if let Some(runs) = patch
                    .get("text")
                    .and_then(|t| t.get("runs"))
                    .and_then(Value::as_array)
                {
                    let hydrated = runs
                        .iter()
                        .enumerate()
                        .map(|(index, run)| {
                            let template =
                                text.runs.get(index).or_else(|| text.runs.last()).unwrap();
                            let mut inherited = serde_json::to_value(template).unwrap();
                            if index >= text.runs.len() {
                                inherited.as_object_mut().unwrap().remove("text");
                            }
                            merge(&mut inherited, run);
                            inherited
                        })
                        .collect();
                    value["text"]["runs"] = Value::Array(hydrated);
                }
            }
            let mut n: Node = decode(value)?;
            guard(d, &n, actor, editable)?;
            if actor == Actor::User && n != old {
                n.user_edited = true;
            }
            d.nodes.insert(id.clone(), n);
            vec![Operation::NodeReplace { node: old }]
        }
        Operation::NodeRemove { id, cascade } => {
            let old = d
                .nodes
                .get(id)
                .ok_or_else(|| err("NOT_FOUND", "node missing"))?;
            guard(d, old, actor, editable)?;
            let ids = descendants(d, id);
            if ids.len() > 1 && !*cascade {
                return Err(err(
                    "HAS_CHILDREN",
                    "cascade required to remove group children",
                ));
            }
            let mut inverse = vec![];
            for key in &ids {
                guard(d, &d.nodes[key], actor, editable)?;
            }
            for key in ids {
                inverse.push(Operation::NodeAdd {
                    node: d.nodes.remove(&key).unwrap(),
                });
            }
            inverse
        }
        Operation::AssetPut { asset } => {
            if actor == Actor::Agent && d.assets.get(&asset.id).is_some_and(|a| a != asset) {
                for n in d.nodes.values() {
                    let linked = match &n.payload {
                        NodeKind::Image { image } => image.asset_id == asset.id,
                        NodeKind::Text { text } => text.runs.iter().any(|r| {
                            d.fonts
                                .get(&r.font_id)
                                .is_some_and(|f| f.asset_id == asset.id)
                        }),
                        _ => false,
                    };
                    if linked {
                        guard(d, n, actor, editable)?;
                    }
                }
            }
            let old = d.assets.insert(asset.id.clone(), asset.clone());
            vec![match old {
                Some(asset) => Operation::AssetPut { asset },
                None => Operation::AssetRemove {
                    id: asset.id.clone(),
                },
            }]
        }
        Operation::AssetRemove { id } => {
            let asset = d
                .assets
                .remove(id)
                .ok_or_else(|| err("NOT_FOUND", "asset missing"))?;
            vec![Operation::AssetPut { asset }]
        }
        Operation::FontPut { font } => {
            if actor == Actor::Agent && d.fonts.get(&font.id).is_some_and(|f| f != font) {
                for n in d.nodes.values() {
                    if matches!(&n.payload,NodeKind::Text{text}if text.runs.iter().any(|r|r.font_id==font.id))
                    {
                        guard(d, n, actor, editable)?;
                    }
                }
            }
            let old = d.fonts.insert(font.id.clone(), font.clone());
            vec![match old {
                Some(font) => Operation::FontPut { font },
                None => Operation::FontRemove {
                    id: font.id.clone(),
                },
            }]
        }
        Operation::FontRemove { id } => {
            let font = d
                .fonts
                .remove(id)
                .ok_or_else(|| err("NOT_FOUND", "font missing"))?;
            vec![Operation::FontPut { font }]
        }
        Operation::DatasetPut { dataset } => {
            if actor == Actor::Agent && d.datasets.get(&dataset.id).is_some_and(|v| v != dataset) {
                for n in d.nodes.values() {
                    if n.metadata.get("dataset_id").and_then(Value::as_str) == Some(&dataset.id) {
                        guard(d, n, actor, editable)?;
                    }
                }
            }
            let old = d.datasets.insert(dataset.id.clone(), dataset.clone());
            vec![match old {
                Some(dataset) => Operation::DatasetPut { dataset },
                None => Operation::DatasetRemove {
                    id: dataset.id.clone(),
                },
            }]
        }
        Operation::DatasetRemove { id } => {
            let dataset = d
                .datasets
                .remove(id)
                .ok_or_else(|| err("NOT_FOUND", "dataset missing"))?;
            vec![Operation::DatasetPut { dataset }]
        }
    })
}
pub fn apply_operations(
    d: &DesignDocument,
    base_version: u64,
    transaction_id: String,
    actor: Actor,
    operations: &[Operation],
    allowed_capabilities: Option<&[String]>,
    editable_node_ids: &[String],
) -> Result<(DesignDocument, ApplyReceipt), DesignError> {
    validate_document(d)?;
    if base_version != d.version {
        return Err(err(
            "VERSION_CONFLICT",
            "document changed since it was read",
        ));
    }
    if transaction_id.trim().is_empty() || transaction_id.len() > 160 {
        return Err(err("INVALID_OPERATION", "transaction_id is required"));
    }
    if operations.len() > 2000 {
        return Err(err(
            "OPERATION_LIMIT",
            "at most 2000 operations per atomic transaction",
        ));
    }
    let mut next = d.clone();
    let mut undo = vec![];
    for op in operations {
        let mut inverse = apply_one(&mut next, op, actor, editable_node_ids)?;
        inverse.extend(undo);
        undo = inverse;
    }
    validate_document(&next)?;
    let required = required_capabilities(&next);
    if let Some(allowed) = allowed_capabilities {
        if let Some(missing) = required.iter().find(|c| !allowed.contains(c)) {
            return Err(err(
                "UNSUPPORTED_CAPABILITY",
                format!("target does not support {missing}"),
            ));
        }
    }
    let changed = next != *d;
    let changed_nodes = d
        .nodes
        .keys()
        .chain(next.nodes.keys())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .filter(|id| d.nodes.get(*id) != next.nodes.get(*id))
        .cloned()
        .collect();
    let changed_artboards = d
        .artboards
        .iter()
        .map(|b| &b.id)
        .chain(next.artboards.iter().map(|b| &b.id))
        .collect::<BTreeSet<_>>()
        .into_iter()
        .filter(|id| {
            d.artboards.iter().find(|b| &b.id == *id)
                != next.artboards.iter().find(|b| &b.id == *id)
        })
        .cloned()
        .collect();
    if changed {
        next.version = d
            .version
            .checked_add(1)
            .ok_or_else(|| err("VERSION_LIMIT", "version overflow"))?;
    } else {
        undo.clear();
    }
    let receipt = ApplyReceipt {
        transaction_id,
        base_version,
        version: next.version,
        changed,
        applied_operations: if changed { operations.len() } else { 0 },
        changed_nodes,
        changed_artboards,
        required_capabilities: required.into_iter().collect(),
        undo,
    };
    Ok((next, receipt))
}
