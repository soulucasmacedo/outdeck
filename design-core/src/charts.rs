use crate::*;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChartType {
    Bar,
    Line,
    Pie,
}
#[derive(Deserialize)]
struct Series {
    name: String,
    values: Vec<f64>,
}
#[derive(Deserialize)]
struct ChartData {
    categories: Vec<String>,
    series: Vec<Series>,
}
fn hash(s: &str) -> u64 {
    s.bytes().fold(14695981039346656037, |h, b| {
        (h ^ b as u64).wrapping_mul(1099511628211)
    })
}
fn solid(c: Color) -> Paint {
    Paint::Solid { color: c }
}
fn metadata(value: Value) -> Metadata {
    serde_json::from_value(value).unwrap()
}
fn base(
    id: String,
    board: &str,
    parent: Option<&str>,
    frame: Frame,
    style: NodeStyle,
    payload: NodeKind,
    z: i32,
) -> Node {
    Node {
        id,
        name: String::new(),
        artboard_id: board.into(),
        parent_id: parent.map(str::to_string),
        frame,
        rotation: 0.,
        z_index: z,
        visible: true,
        locked: false,
        user_edited: false,
        style,
        metadata: Metadata::new(),
        payload,
    }
}
fn label(
    id: String,
    board: &str,
    parent: &str,
    frame: Frame,
    text: String,
    font: &str,
    size: f64,
    ink: Color,
) -> Node {
    base(
        id,
        board,
        Some(parent),
        frame,
        NodeStyle::default(),
        NodeKind::Text {
            text: TextData {
                runs: vec![TextRun {
                    text,
                    font_id: font.into(),
                    font_size: size,
                    fill: Some(solid(ink)),
                    letter_spacing: 0.,
                }],
                align: TextAlign::Left,
                vertical_align: VerticalAlign::Top,
                line_height: 1.2,
                wrap: true,
                overflow: TextOverflow::Clip,
            },
        },
        20,
    )
}
fn stroke(ink: Color, width: f64) -> NodeStyle {
    NodeStyle {
        stroke: Some(Stroke {
            paint: solid(ink),
            width,
            align: StrokeAlign::Center,
            dash: vec![],
            cap: LineCap::Round,
            join: LineJoin::Round,
        }),
        ..Default::default()
    }
}
/// Composes an editable, dataset-linked chart into ordinary vector/text/group nodes.
/// Returns a proposal only; apply_operations owns validation, locks, versioning and persistence.
pub fn compose_chart(
    d: &DesignDocument,
    artboard_id: &str,
    frame: Frame,
    dataset: Dataset,
    chart_type: ChartType,
    title: &str,
    font_id: Option<&str>,
    group_id: Option<&str>,
) -> Result<Vec<Operation>, DesignError> {
    validate_document(d)?;
    let board = d
        .artboards
        .iter()
        .find(|b| b.id == artboard_id)
        .ok_or_else(|| err("NOT_FOUND", "artboard missing"))?;
    ensure(
        [frame.x, frame.y, frame.w, frame.h]
            .iter()
            .all(|v| v.is_finite())
            && frame.w >= 120.
            && frame.h >= 100.,
        "chart needs a frame of at least 120×100 logical px",
    )?;
    let data: ChartData = serde_json::from_value(dataset.data.clone()).map_err(|_| {
        err(
            "INVALID_CHART",
            "dataset.data needs categories and series [{name,values}]",
        )
    })?;
    ensure(
        !data.categories.is_empty()
            && data.categories.len() <= 64
            && !data.series.is_empty()
            && data.series.len() <= 16,
        "chart needs 1..64 categories and 1..16 series",
    )?;
    for s in &data.series {
        ensure(
            s.values.len() == data.categories.len()
                && s.values.iter().all(|v| v.is_finite() && v.abs() <= 1e15),
            "each category needs one finite value per series",
        )?;
    }
    if matches!(chart_type, ChartType::Pie) {
        ensure(
            data.series.len() == 1
                && data.series[0].values.iter().all(|v| *v >= 0.)
                && data.series[0].values.iter().sum::<f64>() > 0.,
            "pie needs one nonnegative series with positive total",
        )?;
    }
    if dataset.provenance.kind == ProvenanceKind::Synthetic {
        ensure(
            dataset
                .provenance
                .label
                .as_ref()
                .is_some_and(|v| !v.trim().is_empty()),
            "synthetic chart requires a visible provenance label",
        )?;
    }
    let font = font_id
        .or_else(|| d.fonts.keys().next().map(String::as_str))
        .ok_or_else(|| err("MISSING_FONT", "chart labels require a registered font"))?;
    ensure(d.fonts.contains_key(font), "unknown chart font")?;
    let group = group_id.map(str::to_string).unwrap_or_else(|| {
        format!(
            "chart-{:x}",
            hash(&format!(
                "{}:{artboard_id}:{frame:?}:{chart_type:?}",
                dataset.id
            ))
        )
    });
    if let Some(old) = d.nodes.get(&group) {
        ensure(
            old.metadata.get("semantic_role").and_then(Value::as_str) == Some("chart"),
            "group_id belongs to content other than a chart",
        )?;
    }
    let dark = board.background.as_ref().is_some_and(
        |p| matches!(p,Paint::Solid{color}if color[0]*0.2126+color[1]*0.7152+color[2]*0.0722<0.45),
    );
    let ink = if dark {
        [0.94, 0.96, 0.91, 1.]
    } else {
        [0.14, 0.19, 0.13, 1.]
    };
    let palette: [[f32; 4]; 8] = [
        [0.26, 0.40, 0.24, 1.],
        [0.53, 0.64, 0.35, 1.],
        [0.76, 0.48, 0.29, 1.],
        [0.27, 0.48, 0.58, 1.],
        [0.62, 0.37, 0.53, 1.],
        [0.74, 0.65, 0.30, 1.],
        [0.42, 0.43, 0.63, 1.],
        [0.42, 0.66, 0.59, 1.],
    ];
    let w = frame.w;
    let h = frame.h;
    let font_size = (h / 24.).clamp(9., 15.);
    let title_h = if title.is_empty() {
        8.
    } else {
        font_size * 2.2
    };
    let provenance_h = if dataset.provenance.kind == ProvenanceKind::Synthetic {
        font_size * 2.4
    } else {
        6.
    };
    let bottom = font_size * 2.8 + provenance_h;
    let plot = Frame {
        x: font_size * 3.5,
        y: title_h,
        w: (w - font_size * 4.2).max(30.),
        h: (h - title_h - bottom).max(20.),
    };
    let mut operations = vec![];
    if d.nodes.contains_key(&group) {
        operations.push(Operation::NodeRemove {
            id: group.clone(),
            cascade: true,
        });
    }
    operations.push(Operation::DatasetPut {
        dataset: dataset.clone(),
    });
    let z_index = if let Some(existing) = d.nodes.get(&group) {
        existing.z_index
    } else {
        d.nodes
            .values()
            .filter(|n| n.artboard_id == artboard_id && n.parent_id.is_none())
            .map(|n| n.z_index)
            .max()
            .unwrap_or(-1)
            .checked_add(1)
            .ok_or_else(|| err("LAYER_LIMIT", "reorder layers before adding a chart"))?
    };
    let mut node = base(
        group.clone(),
        artboard_id,
        None,
        frame.clone(),
        NodeStyle::default(),
        NodeKind::Group {
            clip_content: false,
            mask: None,
        },
        z_index,
    );
    node.name = title.into();
    node.metadata = metadata(
        json!({"semantic_role":"chart","dataset_id":dataset.id,"chart_type":chart_type,"chart_spec":{"title":title,"font_id":font}}),
    );
    operations.push(Operation::NodeAdd { node });
    let mut panel = match &board.background {
        Some(Paint::Solid { color }) => *color,
        _ => [0.98, 0.98, 0.96, 1.],
    };
    panel[3] = 1.;
    operations.push(Operation::NodeAdd {
        node: base(
            format!("{group}:background"),
            artboard_id,
            Some(&group),
            Frame { x: 0., y: 0., w, h },
            NodeStyle {
                fills: vec![solid(panel)],
                ..Default::default()
            },
            NodeKind::Rect,
            -2,
        ),
    });
    if !title.is_empty() {
        operations.push(Operation::NodeAdd {
            node: label(
                format!("{group}:title"),
                artboard_id,
                &group,
                Frame {
                    x: 0.,
                    y: 0.,
                    w,
                    h: title_h,
                },
                title.into(),
                font,
                font_size * 1.3,
                ink,
            ),
        });
    }
    let mut children = vec![];
    if matches!(chart_type, ChartType::Pie) {
        let radius = (plot.h.min(plot.w * 0.6) / 2.).max(10.);
        let cx = plot.x + radius;
        let cy = plot.y + radius;
        let total = data.series[0].values.iter().sum::<f64>();
        let mut angle = -std::f64::consts::FRAC_PI_2;
        for (i, value) in data.series[0].values.iter().enumerate() {
            let sweep = *value / total * std::f64::consts::TAU;
            let mut commands = vec![
                PathCommand::Move {
                    x: radius,
                    y: radius,
                },
                PathCommand::Line {
                    x: radius + radius * angle.cos(),
                    y: radius + radius * angle.sin(),
                },
            ];
            let segments = (sweep / std::f64::consts::FRAC_PI_2).ceil().max(1.) as usize;
            let da = sweep / segments as f64;
            for _ in 0..segments {
                let end = angle + da;
                let k = (da / 4.).tan() * 4. / 3.;
                commands.push(PathCommand::Cubic {
                    x1: radius + radius * (angle.cos() - k * angle.sin()),
                    y1: radius + radius * (angle.sin() + k * angle.cos()),
                    x2: radius + radius * (end.cos() + k * end.sin()),
                    y2: radius + radius * (end.sin() - k * end.cos()),
                    x: radius + radius * end.cos(),
                    y: radius + radius * end.sin(),
                });
                angle = end;
            }
            commands.push(PathCommand::Close);
            let mut n = base(
                format!("{group}:slice-{i}"),
                artboard_id,
                Some(&group),
                Frame {
                    x: cx - radius,
                    y: cy - radius,
                    w: radius * 2.,
                    h: radius * 2.,
                },
                NodeStyle {
                    fills: vec![solid(palette[i % 8])],
                    ..Default::default()
                },
                NodeKind::Path {
                    path: PathData {
                        commands,
                        fill_rule: FillRule::Nonzero,
                    },
                },
                1,
            );
            n.metadata = metadata(
                json!({"semantic_role":"chart_mark","dataset_id":dataset.id,"category_index":i,"series_index":0}),
            );
            children.push(n);
            children.push(label(
                format!("{group}:legend-{i}"),
                artboard_id,
                &group,
                Frame {
                    x: plot.x + radius * 2. + font_size,
                    y: plot.y + i as f64 * font_size * 1.8,
                    w: (w - plot.x - radius * 2. - font_size).max(20.),
                    h: font_size * 1.8,
                },
                format!("{}: {}", data.categories[i], value),
                font,
                font_size,
                ink,
            ));
        }
    } else {
        let lo = data
            .series
            .iter()
            .flat_map(|s| &s.values)
            .copied()
            .fold(0., f64::min);
        let hi = data
            .series
            .iter()
            .flat_map(|s| &s.values)
            .copied()
            .fold(0., f64::max);
        let span = (hi - lo).max(1.);
        let y = |value: f64| plot.y + (hi - value) / span * plot.h;
        let zero = y(0.);
        let step = plot.w / data.categories.len() as f64;
        children.push(base(
            format!("{group}:axis"),
            artboard_id,
            Some(&group),
            Frame { x: 0., y: 0., w, h },
            stroke(ink, 0.7),
            NodeKind::Path {
                path: PathData {
                    commands: vec![
                        PathCommand::Move { x: plot.x, y: zero },
                        PathCommand::Line {
                            x: plot.x + plot.w,
                            y: zero,
                        },
                    ],
                    fill_rule: FillRule::Nonzero,
                },
            },
            0,
        ));
        for (i, category) in data.categories.iter().enumerate() {
            children.push(label(
                format!("{group}:category-{i}"),
                artboard_id,
                &group,
                Frame {
                    x: plot.x + i as f64 * step,
                    y: plot.y + plot.h + font_size * 0.4,
                    w: step,
                    h: font_size * 2.,
                },
                category.clone(),
                font,
                font_size,
                ink,
            ));
        }
        for (si, series) in data.series.iter().enumerate() {
            let mut commands = vec![];
            for (i, value) in series.values.iter().enumerate() {
                let x = plot.x + step * (i as f64 + 0.5);
                let py = y(*value);
                if matches!(chart_type, ChartType::Bar) {
                    let bw = step * 0.75 / data.series.len() as f64;
                    let mut n = base(
                        format!("{group}:bar-{si}-{i}"),
                        artboard_id,
                        Some(&group),
                        Frame {
                            x: plot.x + step * i as f64 + step * 0.125 + si as f64 * bw,
                            y: py.min(zero),
                            w: bw * 0.9,
                            h: (py - zero).abs().max(0.01),
                        },
                        NodeStyle {
                            fills: vec![solid(palette[si % 8])],
                            ..Default::default()
                        },
                        NodeKind::Rect,
                        1,
                    );
                    n.metadata = metadata(
                        json!({"semantic_role":"chart_mark","dataset_id":dataset.id,"category_index":i,"series_index":si}),
                    );
                    children.push(n);
                } else {
                    commands.push(if i == 0 {
                        PathCommand::Move { x, y: py }
                    } else {
                        PathCommand::Line { x, y: py }
                    });
                }
            }
            if !commands.is_empty() {
                let mut n = base(
                    format!("{group}:line-{si}"),
                    artboard_id,
                    Some(&group),
                    Frame { x: 0., y: 0., w, h },
                    stroke(palette[si % 8], 2.),
                    NodeKind::Path {
                        path: PathData {
                            commands,
                            fill_rule: FillRule::Nonzero,
                        },
                    },
                    1,
                );
                n.metadata = metadata(
                    json!({"semantic_role":"chart_mark","dataset_id":dataset.id,"series_index":si}),
                );
                children.push(n);
            }
            if data.series.len() > 1 {
                children.push(label(
                    format!("{group}:series-{si}"),
                    artboard_id,
                    &group,
                    Frame {
                        x: plot.x + si as f64 * plot.w / data.series.len() as f64,
                        y: (title_h - font_size * 0.1).max(0.),
                        w: plot.w / data.series.len() as f64,
                        h: font_size * 1.6,
                    },
                    series.name.clone(),
                    font,
                    font_size * 0.8,
                    ink,
                ));
            }
        }
    }
    if dataset.provenance.kind == ProvenanceKind::Synthetic {
        let mut n = label(
            format!("{group}:provenance"),
            artboard_id,
            &group,
            Frame {
                x: 0.,
                y: h - provenance_h,
                w,
                h: provenance_h,
            },
            format!(
                "Dados fictícios — {}",
                dataset.provenance.label.as_deref().unwrap()
            ),
            font,
            font_size,
            ink,
        );
        n.metadata = metadata(json!({"semantic_role":"data_provenance","dataset_id":dataset.id}));
        children.push(n);
    }
    operations.extend(children.into_iter().map(|node| Operation::NodeAdd { node }));
    Ok(operations)
}
