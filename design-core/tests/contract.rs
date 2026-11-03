use design_core::*;
use serde_json::{Value, json};

fn call(request: Value) -> Value {
    serde_json::from_str(&dispatch_json(&request.to_string())).unwrap()
}
fn document() -> Value {
    call(json!({"action":"create","id":"test-doc","title":"Teste gráfico"}))["document"].clone()
}
fn board() -> Value {
    json!({"op":"artboard.add","artboard":{"id":"board","name":"Post","frame":{"x":-50,"y":20,"w":1080,"h":1080}}})
}
fn node(id: &str) -> Value {
    json!({"op":"node.add","node":{"id":id,"artboard_id":"board","kind":"rect","frame":{"x":10,"y":20,"w":200,"h":100},"style":{"fills":[{"type":"solid","color":[1,0,0,1]}]}}})
}
fn apply(doc: &Value, operations: Value, actor: &str) -> Value {
    call(
        json!({"action":"apply","document":doc,"base_version":doc["version"],"transaction_id":"test-turn","actor":actor,"operations":operations}),
    )
}

#[test]
fn masks_require_a_direct_child_and_cannot_leave_dangling_references() {
    let initial = document();
    let group = json!({"op":"node.add","node":{"id":"g","artboard_id":"board","kind":"group","frame":{"x":0,"y":0,"w":100,"h":100},"mask":{"node_id":"m","mode":"alpha"}}});
    let mut mask = node("m");
    mask["node"]["parent_id"] = json!("g");
    let valid = apply(&initial, json!([board(), group, mask]), "user");
    assert_eq!(valid["ok"], true, "{valid}");
    assert!(
        valid["receipt"]["required_capabilities"]
            .as_array()
            .unwrap()
            .contains(&json!("mask.alpha"))
    );
    let invalid = apply(
        &valid["document"],
        json!([{"op":"node.remove","id":"m"}]),
        "user",
    );
    assert_eq!(invalid["ok"], false);
    let self_mask = apply(
        &valid["document"],
        json!([{"op":"node.update","id":"g","patch":{"mask":{"node_id":"g"}}}]),
        "user",
    );
    assert_eq!(self_mask["ok"], false);
    let detached = apply(
        &valid["document"],
        json!([{"op":"node.update","id":"m","patch":{"parent_id":null}}]),
        "user",
    );
    assert_eq!(detached["ok"], false);
}

#[test]
fn native_contract_is_atomic_and_reversible_to_empty() {
    let original = document();
    let next = apply(&original, json!([board(), node("rect")]), "user");
    assert_eq!(next["ok"], true);
    assert_eq!(next["document"]["version"], 1);
    assert_eq!(next["receipt"]["changed"], true);
    let undo = apply(&next["document"], next["receipt"]["undo"].clone(), "system");
    assert_eq!(undo["ok"], true);
    let mut restored = undo["document"].clone();
    restored["version"] = original["version"].clone();
    assert_eq!(restored, original);
    let failure = apply(
        &original,
        json!([board(),node("rect"),{"op":"node.update","id":"rect","patch":{"frame":{"w":-1}}}]),
        "user",
    );
    assert_eq!(failure["ok"], false);
    assert_eq!(original["version"], 0);
}
#[test]
fn no_op_and_cas_are_honest() {
    let original = document();
    let same = apply(
        &original,
        json!([{"op":"document.title","title":"Teste gráfico"}]),
        "user",
    );
    assert_eq!(same["receipt"]["changed"], false);
    assert_eq!(same["document"]["version"], 0);
    assert_eq!(same["receipt"]["undo"], json!([]));
    let conflict = call(
        json!({"action":"apply","document":original,"base_version":9,"transaction_id":"x","operations":[]}),
    );
    assert_eq!(conflict["error"]["code"], "VERSION_CONFLICT");
}
#[test]
fn strict_schema_rejects_unknown_styles_and_capabilities() {
    let mut bad = node("rect");
    bad["node"]["style"]["imaginary_effect"] = json!(true);
    assert_eq!(
        apply(&document(), json!([board(), bad]), "user")["ok"],
        false
    );
    let unsupported = call(
        json!({"action":"apply","document":document(),"base_version":0,"transaction_id":"x","allowed_capabilities":[],"operations":[board(),node("rect")]}),
    );
    assert_eq!(unsupported["error"]["code"], "UNSUPPORTED_CAPABILITY");
}
#[test]
fn agent_respects_manual_content_and_locks() {
    let next = apply(&document(), json!([board(), node("rect")]), "user");
    let update = json!({"op":"node.update","id":"rect","patch":{"frame":{"x":70}}});
    assert_eq!(
        apply(&next["document"], json!([update]), "agent")["error"]["code"],
        "MANUAL_CONTENT"
    );
    let authorized = call(
        json!({"action":"apply","document":next["document"],"base_version":1,"transaction_id":"x","actor":"agent","editable_node_ids":["rect"],"operations":[update]}),
    );
    assert_eq!(authorized["ok"], true);
    let locked = apply(
        &next["document"],
        json!([{"op":"node.update","id":"rect","patch":{"locked":true}}]),
        "user",
    );
    let forbidden = call(
        json!({"action":"apply","document":locked["document"],"base_version":2,"transaction_id":"x","actor":"agent","editable_node_ids":["rect"],"operations":[update]}),
    );
    assert_eq!(forbidden["error"]["code"], "LOCKED");
}
#[test]
fn cycles_and_dangling_resources_are_rejected() {
    let group = |id: &str, parent: &str| json!({"op":"node.add","node":{"id":id,"parent_id":parent,"artboard_id":"board","kind":"group","frame":{"x":0,"y":0,"w":10,"h":10}}});
    assert_eq!(
        apply(
            &document(),
            json!([board(), group("a", "b"), group("b", "a")]),
            "system"
        )["ok"],
        false
    );
    let missing = json!({"op":"node.add","node":{"id":"image","artboard_id":"board","kind":"image","frame":{"x":0,"y":0,"w":20,"h":20},"image":{"asset_id":"missing"}}});
    assert_eq!(
        apply(&document(), json!([board(), missing]), "user")["ok"],
        false
    );
}
#[test]
fn partial_text_edits_preserve_typography_and_remain_reversible() {
    let text = json!({"op":"node.add","node":{"id":"text","artboard_id":"board","kind":"text","frame":{"x":0,"y":0,"w":400,"h":100},"text":{"runs":[{"text":"Before","font_id":"font:manrope","font_size":42,"fill":{"type":"solid","color":[0.2,0.3,0.4,1]},"letter_spacing":2}]}}});
    let initial = apply(&document(), json!([board(), text]), "system")["document"].clone();
    let edited = apply(
        &initial,
        json!([{"op":"node.update","id":"text","patch":{"text":{"runs":[{"text":"After"}]}}}]),
        "agent",
    );
    assert_eq!(edited["ok"], true);
    let run = &edited["document"]["nodes"]["text"]["text"]["runs"][0];
    assert_eq!(run["text"], "After");
    assert_eq!(run["font_id"], "font:manrope");
    assert_eq!(run["font_size"], 42.);
    assert_eq!(run["letter_spacing"], 2.);
    assert_eq!(
        run["fill"],
        initial["nodes"]["text"]["text"]["runs"][0]["fill"]
    );
    let undone = apply(
        &edited["document"],
        edited["receipt"]["undo"].clone(),
        "system",
    );
    assert_eq!(undone["document"]["nodes"], initial["nodes"]);
    let invalid = apply(
        &initial,
        json!([{"op":"node.update","id":"text","patch":{"text":{"runs":[{"text":"X","font_id":"missing"}]}}}]),
        "agent",
    );
    assert_eq!(invalid["ok"], false);
}

#[test]
fn chart_has_real_dataset_binding_and_visible_synthetic_label() {
    let mut cover = node("cover");
    cover["node"]["z_index"] = json!(999);
    let doc = apply(&document(), json!([board(), cover]), "user")["document"].clone();
    let composed = call(
        json!({"action":"chart","document":doc,"artboard_id":"board","frame":{"x":60,"y":60,"w":700,"h":500},"dataset":{"id":"data","data":{"categories":["A","B"],"series":[{"name":"Teste","values":[10,40]}]},"provenance":{"kind":"synthetic","label":"Valores fictícios para exemplo"}},"chart_type":"bar","title":"Exemplo"}),
    );
    assert_eq!(composed["ok"], true);
    let result = apply(&doc, composed["operations"].clone(), "agent");
    assert_eq!(result["ok"], true);
    let scene = call(json!({"action":"resolve","document":result["document"]}));
    let top = scene["scene"]["artboards"][0]["nodes"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    assert_eq!(top["node"]["metadata"]["semantic_role"], "chart");
    assert!(top["node"]["z_index"].as_i64().unwrap() > 999);
    assert!(top["children"].as_array().unwrap().iter().any(|n| {
        n["node"]["id"].as_str().unwrap().ends_with(":background")
            && n["node"]["style"]["fills"][0]["color"][3] == 1.
    }));
    assert_eq!(
        result["document"]["datasets"]["data"]["provenance"]["kind"],
        "synthetic"
    );
    assert!(
        result["document"]["nodes"]
            .to_string()
            .contains("Valores fictícios para exemplo")
    );
}
