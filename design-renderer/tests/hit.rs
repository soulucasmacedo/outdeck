use design_core::{create_document, resolve_document};
use design_renderer::{AssetStore, hit_test};
use serde_json::{Value, json};

fn scene(nodes: Value) -> design_core::ResolvedScene {
    let mut document =
        serde_json::to_value(create_document("doc".into(), "Test".into()).unwrap()).unwrap();
    document["artboards"] = json!([{ "id":"board", "name":"Board", "frame":{"x":100,"y":50,"w":100,"h":100}, "clip_content":true }]);
    document["nodes"] = nodes;
    resolve_document(&serde_json::from_value(document).unwrap()).unwrap()
}
fn rect(id: &str, z: i32) -> Value {
    json!({"id":id,"artboard_id":"board","kind":"rect","z_index":z,"frame":{"x":10,"y":10,"w":50,"h":50},"style":{"fills":[{"type":"solid","color":[1,0,0,1]}]}})
}
#[test]
fn locked_and_hidden_layers_do_not_block_the_layer_beneath() {
    let mut top = rect("top", 1);
    top["locked"] = json!(true);
    let assets = AssetStore::default();
    let result = hit_test(
        &scene(json!({"base":rect("base",0),"top":top})),
        &assets,
        125.,
        75.,
    )
    .unwrap()
    .unwrap();
    assert_eq!(result.node_id, "base");
    let mut top = rect("top", 1);
    top["visible"] = json!(false);
    let result = hit_test(
        &scene(json!({"base":rect("base",0),"top":top})),
        &assets,
        125.,
        75.,
    )
    .unwrap()
    .unwrap();
    assert_eq!(result.node_id, "base");
    let result = hit_test(
        &scene(json!({"base":rect("base",0),"top":rect("top",1)})),
        &assets,
        125.,
        75.,
    )
    .unwrap()
    .unwrap();
    assert_eq!(result.node_id, "top");
    assert_eq!(result.artboard_id, "board");
}
#[test]
fn locked_group_skips_all_descendants() {
    let group = json!({"id":"group","artboard_id":"board","kind":"group","locked":true,"z_index":2,"frame":{"x":0,"y":0,"w":80,"h":80}});
    let mut child = rect("child", 1);
    child["parent_id"] = json!("group");
    let result = hit_test(
        &scene(json!({"base":rect("base",0),"group":group,"child":child})),
        &AssetStore::default(),
        125.,
        75.,
    )
    .unwrap()
    .unwrap();
    assert_eq!(result.node_id, "base");
}

#[test]
fn empty_parts_of_a_text_box_are_selectable() {
    let text = json!({"id":"text","artboard_id":"board","kind":"text","z_index":2,"frame":{"x":10,"y":10,"w":50,"h":50},"text":{"runs":[{"text":"","font_id":"font:manrope","font_size":12}]}});
    let result = hit_test(&scene(json!({"base":rect("base",0),"text":text})), &AssetStore::default(), 125., 75.).unwrap().unwrap();
    assert_eq!(result.node_id, "text");
}
