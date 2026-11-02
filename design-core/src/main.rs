use std::io::{Read, Write};
fn main() {
    let mut input = String::new();
    let result = std::io::stdin()
        .take(32 * 1024 * 1024 + 1)
        .read_to_string(&mut input);
    let output = if result.is_err() || input.len() > 32 * 1024 * 1024 {
        r#"{"ok":false,"error":{"code":"INPUT_LIMIT","message":"input exceeds limit or is not UTF-8"}}"#.into()
    } else {
        design_core::dispatch_json(&input)
    };
    let ok = serde_json::from_str::<serde_json::Value>(&output)
        .ok()
        .and_then(|v| v.get("ok").and_then(|v| v.as_bool()))
        .unwrap_or(false);
    let _ = writeln!(std::io::stdout(), "{output}");
    if !ok {
        std::process::exit(1);
    }
}
