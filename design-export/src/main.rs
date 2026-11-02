use outdeck_design_export::{ExportRequest, export};
use serde_json::json;
use std::{
    env,
    fs::OpenOptions,
    io::{Read, Write},
    path::Path,
};

fn main() {
    if let Err((code, message)) = run() {
        println!(
            "{}",
            json!({"ok":false,"error":{"code":code,"message":message}})
        );
        std::process::exit(1);
    }
}

fn run() -> std::result::Result<(), (String, String)> {
    let args: Vec<_> = env::args().skip(1).collect();
    if args == ["--help"] {
        println!(
            "outdeck-export --output <new-file>\nReads ExportRequest JSON from stdin; writes the artifact to a new file and one receipt JSON to stdout. No network or arbitrary resource-path resolution."
        );
        return Ok(());
    }
    if args.len() != 2 || args[0] != "--output" {
        return Err((
            "USAGE".into(),
            "expected --output <new-file>; request JSON comes from stdin".into(),
        ));
    }
    let output = Path::new(&args[1]);
    let mut input = String::new();
    std::io::stdin()
        .take(192 * 1024 * 1024 + 1)
        .read_to_string(&mut input)
        .map_err(|e| ("READ_REQUEST".into(), e.to_string()))?;
    if input.len() > 192 * 1024 * 1024 {
        return Err(("REQUEST_LIMIT".into(), "request exceeds 192 MiB".into()));
    }
    let request: ExportRequest =
        serde_json::from_str(&input).map_err(|e| ("INVALID_REQUEST".into(), e.to_string()))?;
    let result = export(&request).map_err(|e| (e.code.into(), e.message))?;
    // create_new deliberately prevents overwriting existing files. The caller owns output path policy.
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)
        .map_err(|e| ("WRITE_OUTPUT".into(), e.to_string()))?;
    if let Err(e) = file.write_all(&result.data).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = std::fs::remove_file(output);
        return Err(("WRITE_OUTPUT".into(), e.to_string()));
    }
    println!(
        "{}",
        json!({"ok":true,"path":output,"receipt":result.receipt})
    );
    Ok(())
}
