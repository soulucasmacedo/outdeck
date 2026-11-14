use crate::{AssetStore, RenderError, RenderResult, ResolvedScene};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub node_id: String,
    pub artboard_id: String,
}

/// Hit-test in world coordinates using the same geometry as rendering.
/// Locked groups are skipped together with their descendants.
pub fn hit_test(
    scene: &ResolvedScene,
    assets: &AssetStore,
    x: f64,
    y: f64,
) -> RenderResult<Option<Hit>> {
    let value =
        serde_json::to_value(scene).map_err(|e| RenderError::InvalidScene(e.to_string()))?;
    fn local(n: &Value, x: f64, y: f64) -> Option<(f64, f64)> {
        let t = n["transform"].as_array()?;
        let a: Vec<f64> = t.iter().filter_map(Value::as_f64).collect();
        if a.len() != 6 {
            return None;
        }
        let det = a[0] * a[3] - a[1] * a[2];
        if det.abs() < 1e-9 {
            return None;
        }
        let (dx, dy) = (x - a[4], y - a[5]);
        Some((
            (a[3] * dx - a[2] * dy) / det,
            (-a[1] * dx + a[0] * dy) / det,
        ))
    }
    fn hit(
        nodes: &[Value],
        scene: &Value,
        assets: &AssetStore,
        x: f64,
        y: f64,
        camera: &str,
    ) -> Option<String> {
        for n in nodes.iter().rev() {
            let node = &n["node"];
            if node["visible"] == false || node["locked"] == true {
                continue;
            }
            let Some((lx, ly)) = local(n, x, y) else {
                continue;
            };
            let (Some(w), Some(h)) = (node["frame"]["w"].as_f64(), node["frame"]["h"].as_f64())
            else {
                continue;
            };
            let inside = lx >= 0. && ly >= 0. && lx <= w && ly <= h;
            if node["kind"] == "group" && node["clip_content"] == true && !inside {
                continue;
            }
            if let Some(id) = hit(
                crate::svg::array(&n["children"]),
                scene,
                assets,
                x,
                y,
                camera,
            ) {
                return Some(id);
            }
            if inside {
                // Text is edited as a box: whitespace and empty text must be
                // selectable even when no glyph covers the pointer.
                if node["kind"] == "text" {
                    return node["id"].as_str().map(str::to_owned);
                }
                if let Ok(Some(layer)) = crate::raster::render_node(n, scene, assets, camera, 1, 1)
                {
                    if layer.rgba.get(3).copied().unwrap_or(0) > 8 {
                        return node["id"].as_str().map(str::to_owned);
                    }
                }
            }
        }
        None
    }
    for board in crate::svg::array(&value["artboards"]).iter().rev() {
        let bx = crate::svg::num(&board["frame"], "x", 0.);
        let by = crate::svg::num(&board["frame"], "y", 0.);
        let (lx, ly) = (x - bx, y - by);
        if board["clip_content"] == true
            && (lx < 0.
                || ly < 0.
                || lx > crate::svg::num(board, "width", 0.)
                || ly > crate::svg::num(board, "height", 0.))
        {
            continue;
        }
        if let Some(node_id) = hit(
            crate::svg::array(&board["nodes"]),
            &value,
            assets,
            lx,
            ly,
            &format!("translate({} {})", -lx, -ly),
        ) {
            if let Some(artboard_id) = board["id"].as_str() {
                return Ok(Some(Hit {
                    node_id,
                    artboard_id: artboard_id.into(),
                }));
            }
        }
    }
    Ok(None)
}
