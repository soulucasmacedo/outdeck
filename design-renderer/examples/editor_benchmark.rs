//! A local, offline benchmark for the editor's CPU viewport renderer.
use design_core::{create_document, resolve_document};
use design_renderer::{AssetStore, RenderOptions, Viewport, render_scene_cpu, render_viewport_cpu};
use serde_json::json;
use std::time::Instant;

fn main() {
    for count in [10, 50, 100] {
        let mut doc =
            serde_json::to_value(create_document("bench".into(), "Benchmark".into()).unwrap())
                .unwrap();
        doc["artboards"] = json!([{"id":"a","name":"Page","frame":{"x":0,"y":0,"w":800,"h":600},"background":{"type":"solid","color":[1,1,1,1]}}]);
        let mut nodes = serde_json::Map::new();
        for i in 0..count {
            let id = format!("r{i}");
            nodes.insert(id.clone(), json!({"id":id,"artboard_id":"a","kind":"rect","frame":{"x":(i%10)*75,"y":(i/10)*55,"w":65,"h":45},"style":{"fills":[{"type":"solid","color":[0.3,0.5,0.4,1]}]}}));
        }
        doc["nodes"] = nodes.into();
        let doc = serde_json::from_value(doc).unwrap();
        let scene = resolve_document(&doc).unwrap();
        let viewport = Viewport {
            width: 800,
            height: 600,
            zoom: 1.,
            ..Default::default()
        };
        let assets = AssetStore::default();
        let start = Instant::now();
        let reference = render_scene_cpu(&scene, &RenderOptions::default(), &assets).unwrap();
        let canonical = start.elapsed().as_secs_f64() * 1000.;
        let start = Instant::now();
        let fast = render_viewport_cpu(&scene, &viewport, &assets).unwrap();
        let interactive = start.elapsed().as_secs_f64() * 1000.;
        assert!(reference.rgba.iter().zip(&fast.rgba).all(|(a, b)| a.abs_diff(*b) <= 2));
        println!("{count} objects: canonical {canonical:.1} ms, interactive {interactive:.1} ms ({:.1}x)", canonical / interactive);
    }
}
