use design_core::resolve_document;
use design_renderer::{AssetStore, RenderOptions, Viewport, render_scene_cpu};
use serde_json::json;
fn document(nodes: serde_json::Value) -> design_core::DesignDocument {
    let mut doc =
        serde_json::to_value(design_core::create_document("test".into(), "Pixels".into()).unwrap())
            .unwrap();
    doc["artboards"] = json!([{"id":"a","name":"Artboard","frame":{"x":0,"y":0,"w":64,"h":64},"background":{"type":"solid","color":[1,1,1,1]}}]);
    doc["nodes"] = nodes;
    serde_json::from_value(doc).unwrap()
}
fn node(id: &str, color: [f32; 4]) -> serde_json::Value {
    json!({"id":id,"artboard_id":"a","kind":"rect","frame":{"x":8,"y":8,"w":48,"h":48},"style":{"fills":[{"type":"solid","color":color}]}})
}
fn pixel(image: &design_renderer::RenderedArtboard, x: usize, y: usize) -> [u8; 4] {
    image.rgba[(y * image.width as usize + x) * 4..][..4]
        .try_into()
        .unwrap()
}

#[test]
fn rich_text_decorations_survive_resolution_and_change_pixels() {
    let mut d = document(json!({"t":{"id":"t","artboard_id":"a","kind":"text","frame":{"x":0,"y":2,"w":64,"h":60},"text":{"runs":[{"text":"Ab","font_id":"font:manrope","font_size":28}]}}}));
    let render = |doc: &design_core::DesignDocument| render_scene_cpu(&resolve_document(doc).unwrap(), &Default::default(), &AssetStore::default()).unwrap();
    let original = render(&d);
    d.nodes.get_mut("t").unwrap().metadata.insert("outdeck.textSpans".into(), json!({"version":1,"runs":[{"underline":true,"strikethrough":true}]}));
    let scene = resolve_document(&d).unwrap();
    let svg = design_renderer::scene_artboard_svg(&scene,"a",&AssetStore::default()).unwrap();
    assert!(svg.contains("text-decoration=\"underline line-through\""));
    assert_ne!(original.rgba, render(&d).rgba);
}

#[test]
fn accented_capitals_keep_the_same_ink_at_the_top_of_an_artboard() {
    let mut d = document(json!({
        "t":{"id":"t","artboard_id":"a","kind":"text","frame":{"x":4,"y":0,"w":180,"h":80},"text":{"runs":[{"text":"ÁÉ","font_id":"font:manrope","font_size":60,"fill":{"type":"solid","color":[0,0,1,1]}}],"wrap":false,"line_height":1}}
    }));
    d.artboards[0].frame.w = 200.;
    d.artboards[0].frame.h = 120.;
    let count = |doc: &design_core::DesignDocument| {
        let scene = resolve_document(doc).unwrap();
        let pixels = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
        pixels
            .rgba
            .chunks_exact(4)
            .filter(|p| p[0] < 200 && p[2] > 240)
            .count()
    };
    let at_top = count(&d);
    d.nodes.get_mut("t").unwrap().frame.y = 20.;
    assert!(at_top > 500);
    assert_eq!(
        at_top,
        count(&d),
        "moving text away from the edge must not reveal clipped accents"
    );
}

#[test]
fn alpha_and_luminance_masks_apply_to_content_without_painting_the_mask() {
    let group = json!({"id":"g","artboard_id":"a","kind":"group","frame":{"x":0,"y":0,"w":64,"h":64},"mask":{"node_id":"m","mode":"alpha"}});
    let content = json!({"id":"c","artboard_id":"a","parent_id":"g","kind":"rect","frame":{"x":0,"y":0,"w":64,"h":64},"style":{"fills":[{"type":"solid","color":[1,0,0,1]}]}});
    let mask = json!({"id":"m","artboard_id":"a","parent_id":"g","kind":"ellipse","frame":{"x":16,"y":16,"w":32,"h":32},"style":{"fills":[{"type":"solid","color":[0,0,0,1]}]}});
    for (mode, invert, inside, outside) in [
        ("alpha", false, [255, 0, 0, 255], [255, 255, 255, 255]),
        (
            "luminance",
            false,
            [255, 255, 255, 255],
            [255, 255, 255, 255],
        ),
        ("alpha", true, [255, 255, 255, 255], [255, 0, 0, 255]),
    ] {
        let mut g = group.clone();
        g["mask"]["mode"] = json!(mode);
        g["mask"]["invert"] = json!(invert);
        let scene = resolve_document(&document(json!({"g":g,"c":content,"m":mask}))).unwrap();
        let rendered =
            render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
        assert_eq!(pixel(&rendered, 32, 32), inside);
        assert_eq!(pixel(&rendered, 8, 8), outside);
        if !invert {
            let svg =
                design_renderer::scene_artboard_svg(&scene, "a", &AssetStore::default()).unwrap();
            let tree = resvg::usvg::Tree::from_str(&svg, &Default::default()).unwrap();
            let mut p = resvg::tiny_skia::Pixmap::new(64, 64).unwrap();
            resvg::render(
                &tree,
                resvg::tiny_skia::Transform::identity(),
                &mut p.as_mut(),
            );
            assert_eq!(p.pixel(32, 32).unwrap().red(), inside[0]);
            assert_eq!(p.pixel(32, 32).unwrap().green(), inside[1]);
        }
    }
}

#[test]
fn text_is_an_editable_alpha_mask_and_group_opacity_follows_masking() {
    let d = document(json!({
        "g":{"id":"g","artboard_id":"a","kind":"group","frame":{"x":0,"y":0,"w":64,"h":64},"style":{"opacity":0.5},"mask":{"node_id":"m"}},
        "c":{"id":"c","artboard_id":"a","parent_id":"g","kind":"rect","frame":{"x":0,"y":0,"w":64,"h":64},"style":{"fills":[{"type":"solid","color":[1,0,0,1]}]}},
        "m":{"id":"m","artboard_id":"a","parent_id":"g","kind":"text","frame":{"x":4,"y":4,"w":56,"h":56},"text":{"runs":[{"text":"O","font_id":"font:manrope","font_size":54,"fill":{"type":"solid","color":[0,0,0,1]}}],"wrap":false}}
    }));
    let scene = resolve_document(&d).unwrap();
    let image = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
    assert!(image.rgba.chunks_exact(4).all(|p| p[0] == 255));
    assert!(
        image
            .rgba
            .chunks_exact(4)
            .filter(|p| p[1] >= 127 && p[1] <= 129)
            .count()
            > 100
    );
    assert!(image.rgba.chunks_exact(4).filter(|p| p[1] == 255).count() > 100);
}
#[test]
fn rounded_geometry_is_visible_in_pixels() {
    let mut n = node("r", [1., 0., 0., 1.]);
    n["style"]["corner_radii"] = json!({"tl":16,"tr":16,"br":16,"bl":16});
    let scene = resolve_document(&document(json!({"r":n}))).unwrap();
    let image =
        render_scene_cpu(&scene, &RenderOptions::default(), &AssetStore::default()).unwrap();
    assert_eq!(pixel(&image, 8, 8), [255, 255, 255, 255]);
    assert_eq!(pixel(&image, 32, 32), [255, 0, 0, 255]);
}
#[test]
fn multiply_and_blend_if_use_backdrop() {
    let mut a = node("a", [0.5, 0.5, 0.5, 1.]);
    a["z_index"] = json!(0);
    let mut b = node("b", [1., 0., 0., 1.]);
    b["z_index"] = json!(1);
    b["style"]["blend_mode"] = json!("multiply");
    let scene = resolve_document(&document(json!({"a":a,"b":b.clone()}))).unwrap();
    let image = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
    assert!((pixel(&image, 32, 32)[0] as i32 - 128).abs() <= 1);
    assert_eq!(pixel(&image, 32, 32)[1], 0);
    b["style"]["effects"] = json!([{"type":"blend_if","channel":"luminance","source":[0,0,1,1],"backdrop":[0.8,0.8,1,1]}]);
    let scene = resolve_document(&document(json!({"a":node("a",[0.5,0.5,0.5,1.]),"b":b}))).unwrap();
    let image = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
    assert_eq!(pixel(&image, 32, 32), [128, 128, 128, 255]);
}
#[test]
fn group_opacity_is_applied_after_children() {
    let mut a = node("a", [1., 0., 0., 1.]);
    a["parent_id"] = json!("g");
    let mut b = node("b", [1., 0., 0., 1.]);
    b["parent_id"] = json!("g");
    let group = json!({"id":"g","artboard_id":"a","kind":"group","frame":{"x":0,"y":0,"w":64,"h":64},"style":{"opacity":0.5}});
    let scene = resolve_document(&document(json!({"a":a,"b":b,"g":group}))).unwrap();
    let image = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
    assert_eq!(pixel(&image, 32, 32), [255, 128, 128, 255]);
}
#[test]
fn svg_contains_embedded_font_linked_text_and_paths() {
    let mut n = node("t", [0., 0., 0., 1.]);
    n["kind"] = json!("text");
    n["text"] = json!({"runs":[{"text":"Olá OutDeck","font_id":"font:manrope","font_size":14}]});
    let scene = resolve_document(&document(json!({"t":n}))).unwrap();
    let svg = design_renderer::scene_artboard_svg(&scene, "a", &AssetStore::default()).unwrap();
    assert!(svg.contains("Manrope"));
    assert!(svg.contains("Olá"));
    let image = render_scene_cpu(&scene, &Default::default(), &AssetStore::default()).unwrap();
    assert!(image.rgba.chunks_exact(4).any(|p| p[0] < 100));
}
#[test]
fn font_resolution_uses_embedded_family_when_catalog_label_differs() {
    let mut n = node("t", [0., 0., 0., 1.]);
    n["kind"] = json!("text");
    n["text"] = json!({"runs":[{"text":"REAL FONT","font_id":"font:manrope","font_size":14}]});
    let mut doc = document(json!({"t":n}));
    let reference = render_scene_cpu(
        &resolve_document(&doc).unwrap(),
        &Default::default(),
        &AssetStore::default(),
    )
    .unwrap();
    doc.fonts.get_mut("font:manrope").unwrap().family = "A catalog label that is not a font".into();
    let actual = render_scene_cpu(
        &resolve_document(&doc).unwrap(),
        &Default::default(),
        &AssetStore::default(),
    )
    .unwrap();
    assert_eq!(reference.rgba, actual.rgba);
    assert!(actual.rgba.chunks_exact(4).any(|p| p[0] < 100));
}
#[test]
fn optical_font_family_is_visible_and_matches_embedded_svg_css() {
    let mut n = node("t", [0., 0., 0., 1.]);
    n["kind"] = json!("text");
    n["text"] = json!({"runs":[{"text":"REAL TYPE","font_id":"font:manrope","font_size":12}]});
    let mut doc = document(json!({"t":n}));
    doc.fonts.get_mut("font:manrope").unwrap().family = "DM Sans".into();
    let mut assets = AssetStore::default();
    assets.insert(
        "asset:manrope",
        include_bytes!("../../api/assets/design-fonts/gf-dmsans-400-normal.ttf").to_vec(),
    );
    let scene = resolve_document(&doc).unwrap();
    let svg = design_renderer::scene_artboard_svg(&scene, "a", &assets).unwrap();
    assert!(svg.contains("font-family:'DM Sans 9pt'"));
    assert!(svg.contains("font-family=\"&apos;DM Sans 9pt&apos;\""));
    let image = render_scene_cpu(&scene, &Default::default(), &assets).unwrap();
    assert!(image.rgba.chunks_exact(4).any(|pixel| pixel[0] < 100));
}
#[test]
fn bad_dimensions_are_rejected_before_allocating() {
    let scene = resolve_document(&document(json!({}))).unwrap();
    assert!(
        design_renderer::render_viewport_cpu(
            &scene,
            &Viewport {
                width: 10000,
                ..Default::default()
            },
            &AssetStore::default()
        )
        .is_err()
    );
}
#[test]
fn normalized_crop_decodes_source_size_without_asset_metadata() {
    let mut bytes = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut bytes, 4, 2);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().unwrap();
        let row = [
            255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255,
        ];
        writer.write_image_data(&[row, row].concat()).unwrap();
    }
    let mut doc=serde_json::to_value(document(json!({"photo":{"id":"photo","artboard_id":"a","kind":"image","frame":{"x":8,"y":8,"w":48,"h":48},"image":{"asset_id":"photo-data","fit":"stretch","crop":{"x":0.5,"y":0,"w":0.5,"h":1}}}}))).unwrap();
    doc["assets"]["photo-data"] = json!({"id":"photo-data","kind":"image","uri":"/api/v1/media/assets/example","media_type":"image/png"});
    let scene = resolve_document(&serde_json::from_value(doc).unwrap()).unwrap();
    let mut resources = AssetStore::default();
    resources.insert("photo-data", bytes);
    let image = render_scene_cpu(&scene, &Default::default(), &resources).unwrap();
    assert_eq!(pixel(&image, 32, 32), [0, 0, 255, 255]);
    assert_eq!(pixel(&image, 45, 32), [0, 0, 255, 255]);
    let svg = design_renderer::scene_artboard_svg(&scene, "a", &resources).unwrap();
    assert!(svg.contains("viewBox=\"2 0 2 2\""));
}
#[test]
fn overview_renders_independent_artboards_with_bounded_surfaces() {
    let mut doc = serde_json::to_value(document(json!({}))).unwrap();
    let mut boards = vec![];
    let mut nodes = serde_json::Map::new();
    for b in 0..8 {
        let id = format!("board{b}");
        boards.push(json!({"id":id,"name":id,"frame":{"x":(b%4)*160,"y":(b/4)*160,"w":64,"h":64},"background":{"type":"solid","color":[1,1,1,1]}}));
        for i in 0..9 {
            let name = format!("node{b}-{i}");
            let mut n = node(&name, [1., 0., 0., 1.]);
            n["artboard_id"] = json!(id);
            nodes.insert(name, n);
        }
    }
    doc["artboards"] = json!(boards);
    doc["nodes"] = json!(nodes);
    let scene = resolve_document(&serde_json::from_value(doc).unwrap()).unwrap();
    let image = design_renderer::render_viewport_cpu(
        &scene,
        &Viewport {
            width: 1024,
            height: 512,
            ..Default::default()
        },
        &AssetStore::default(),
    )
    .unwrap();
    assert_eq!(pixel(&image, 32, 32), [255, 0, 0, 255]);
    assert_eq!(pixel(&image, 192, 192), [255, 0, 0, 255]);
    assert_eq!(pixel(&image, 100, 100), [0, 0, 0, 0]);
}
#[cfg(feature = "gpu")]
#[ignore = "requires an actual GPU adapter; invoked explicitly on GPU hosts"]
#[test]
fn wgsl_blends_match_cpu_pixels() {
    let mut a = node("a", [0.4, 0.7, 0.2, 0.8]);
    a["z_index"] = json!(0);
    let mut b = node("b", [0.9, 0.3, 0.6, 0.7]);
    b["z_index"] = json!(1);
    b["style"]["blend_mode"] = json!("overlay");
    b["style"]["effects"] =
        json!([{"type":"blend_if","channel":"r","source":[0,0,1,1],"backdrop":[0,0.4,0.8,1]}]);
    let scene = resolve_document(&document(json!({"a":a,"b":b}))).unwrap();
    let assets = AssetStore::default();
    let viewport = Viewport {
        width: 64,
        height: 64,
        ..Default::default()
    };
    let cpu = design_renderer::render_viewport_cpu(&scene, &viewport, &assets).unwrap();
    let gpu=pollster::block_on(design_renderer::gpu::GpuCompositor::new()).expect("This test requires a WebGPU/Vulkan/DX12 adapter; run CPU tests with --no-default-features on headless hosts");
    let result = gpu.render(&scene, &viewport, &assets).unwrap();
    for (a, b) in cpu.rgba.iter().zip(result.rgba) {
        assert!(
            (*a as i32 - b as i32).abs() <= 2,
            "CPU/GPU pixel mismatch: {a}/{b}"
        );
    }
}
