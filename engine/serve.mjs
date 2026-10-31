#!/usr/bin/env node
// Tiny static server for the engine demo (no dependencies).
// Run `node engine/build.mjs` first, then `node engine/serve.mjs [port]`
// and open http://localhost:5179/
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const engineDir = dirname(fileURLToPath(import.meta.url));
const repo = resolve(engineDir, "..");
const publicDir = join(repo, "pptx-studio", "apps", "web", "public");
const port = Number(process.argv[2] ?? process.env.PORT ?? 5179);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".ttf": "font/ttf",
};

const firstExisting = (...paths) => paths.find((p) => existsSync(p));

/** Maps a URL path to a file; only known files are served. */
function resolvePath(pathname) {
  switch (pathname) {
    case "/":
    case "/demo.html":
      return join(engineDir, "web", "demo.html");
    case "/demo.js":
      return join(engineDir, "web", "demo.js");
    case "/sample-scene.json":
      return join(engineDir, "web", "sample-scene.json");
    case "/engine.js":
      return join(engineDir, "target", "web", "engine.js");
    case "/outdeck_engine.wasm":
      return firstExisting(
        join(publicDir, "engine", "outdeck_engine.wasm"),
        join(engineDir, "target", "wasm32-unknown-unknown", "release", "outdeck_engine.wasm"),
      );
  }
  if (pathname.startsWith("/fonts/")) {
    const file = basename(decodeURIComponent(pathname));
    if (extname(file) !== ".ttf") return undefined;
    return firstExisting(join(publicDir, "fonts", file), join(repo, "ops", "reference-v4", "processor", "assets", "fonts", file));
  }
  return undefined;
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  const file = resolvePath(pathname);
  try {
    if (!file) throw new Error("not found");
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    const hint = pathname === "/engine.js" ? " (rode node engine/build.mjs)" : "";
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end(`404 ${pathname}${hint}`);
  }
}).listen(port, () => {
  console.log(`OutDeck engine demo: http://localhost:${port}/`);
});
