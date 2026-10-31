#!/usr/bin/env node
// Builds the engine:
//   1. cargo build --release --target wasm32-unknown-unknown
//   2. copies the .wasm to pptx-studio/apps/web/public/engine/outdeck_engine.wasm
//   3. copies the 10 engine fonts to pptx-studio/apps/web/public/fonts/
//   4. type-checks web/engine.ts (strict) and emits target/web/engine.js for the demo
//      (uses the TypeScript compiler installed in pptx-studio/apps/web).
// Usage: node engine/build.mjs [--no-ts]
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const engineDir = dirname(fileURLToPath(import.meta.url));
const repo = resolve(engineDir, "..");
const webApp = join(repo, "pptx-studio", "apps", "web");
const fontsSrc = join(repo, "ops", "reference-v4", "processor", "assets", "fonts");
const FONTS = [
  "Anton-Regular.ttf",
  "BarlowCondensed-Regular.ttf",
  "BarlowCondensed-Bold.ttf",
  "DMSerifDisplay-Regular.ttf",
  "Manrope-Regular.ttf",
  "Manrope-Bold.ttf",
  "Montserrat-Regular.ttf",
  "Montserrat-Bold.ttf",
  "Poppins-Regular.ttf",
  "Poppins-Bold.ttf",
];

function run(cmd, args, cwd) {
  console.log(`> ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;

// 1. WASM
run("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown"], engineDir);
const wasm = join(engineDir, "target", "wasm32-unknown-unknown", "release", "outdeck_engine.wasm");

// 2. Publish the wasm
const wasmOut = join(webApp, "public", "engine", "outdeck_engine.wasm");
mkdirSync(dirname(wasmOut), { recursive: true });
copyFileSync(wasm, wasmOut);
const size = statSync(wasmOut).size;
console.log(`wasm: ${wasmOut}\n      ${size} bytes (${kib(size)})`);

// 3. Fonts
const fontsOut = join(webApp, "public", "fonts");
mkdirSync(fontsOut, { recursive: true });
for (const f of FONTS) copyFileSync(join(fontsSrc, f), join(fontsOut, f));
console.log(`fonts: ${FONTS.length} arquivos em ${fontsOut}`);

// 4. TypeScript shim
if (!process.argv.includes("--no-ts")) {
  const tsc = join(webApp, "node_modules", "typescript", "bin", "tsc");
  if (!existsSync(tsc)) {
    console.warn(`aviso: TypeScript não encontrado em ${tsc}; rode npm install em pptx-studio/apps/web (ou use --no-ts)`);
  } else {
    run(
      process.execPath,
      [tsc, "--strict", "--target", "es2022", "--lib", "es2022,dom", "--module", "es2022", "--outDir", join(engineDir, "target", "web"), join(engineDir, "web", "engine.ts")],
      engineDir,
    );
    console.log(`engine.js: ${join(engineDir, "target", "web", "engine.js")}`);
  }
}
