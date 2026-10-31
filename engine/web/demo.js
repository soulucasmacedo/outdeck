// Demo glue for the OutDeck engine (plain ES module, no dependencies).
// Query parameters: ?slide=N focuses a slide, ?select=S,E selects an element.
import { OutdeckEngine, BACKGROUND_ELEMENT } from "./engine.js";

const IMAGE_TEXTURE = 3;
const canvas = document.getElementById("canvas");
const status = document.getElementById("status");
const errorBox = document.getElementById("error");

function showError(err) {
  errorBox.style.display = "block";
  errorBox.textContent = String(err && err.stack ? err.stack : err);
  document.body.dataset.ready = "error";
}

/** Procedural image drawn on a canvas, converted to an ImageBitmap. */
async function makeImage() {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 400;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 640, 400);
  g.addColorStop(0, "#1b6ca8");
  g.addColorStop(0.5, "#81b29a");
  g.addColorStop(1, "#f2cc8f");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 640, 400);
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    ctx.arc(80 + i * 62, 200 + Math.sin(i) * 90, 26 + (i % 3) * 14, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.15 + (i % 4) * 0.1})`;
    ctx.fill();
  }
  ctx.fillStyle = "#1f2a44";
  ctx.font = "bold 64px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("IMAGEM", 320, 222);
  return createImageBitmap(c, { premultiplyAlpha: "premultiply" });
}

async function main() {
  const [engine, scene, bitmap] = await Promise.all([
    OutdeckEngine.create(canvas, "./outdeck_engine.wasm", "./fonts/"),
    fetch("./sample-scene.json").then((r) => r.json()),
    makeImage(),
  ]);
  window.__engine = engine;
  engine.setScene(scene);
  engine.setImage(IMAGE_TEXTURE, bitmap);

  const params = new URLSearchParams(location.search);
  if (params.has("slide")) engine.focusSlide(Number(params.get("slide")));
  else engine.fitAll();
  if (params.has("select")) {
    const [s, e] = params.get("select").split(",").map(Number);
    engine.select(s, e);
  }

  document.getElementById("fit").onclick = () => engine.fitAll();
  for (const b of document.querySelectorAll("[data-slide]")) {
    b.onclick = () => engine.focusSlide(Number(b.dataset.slide));
  }

  // Selection + drag (move / resize via handles) using the public API only.
  let selected = null;
  let drag = null;
  const frameOf = (s, e) => scene.slides[s].elements[e];

  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || engine.panning) return;
    const r = canvas.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    const handle = selected ? engine.handleHit(x, y) : -1;
    if (handle < 0) {
      const hit = engine.hitTest(x, y);
      if (hit && hit.element !== BACKGROUND_ELEMENT) {
        selected = hit;
        engine.select(hit.slide, hit.element);
      } else {
        selected = null;
        engine.clearSelection();
        return;
      }
    }
    const el = frameOf(selected.slide, selected.element);
    drag = { handle, start: engine.screenToWorld(x, y), orig: { x: el.x, y: el.y, w: el.w, h: el.h }, pointer: ev.pointerId };
    canvas.setPointerCapture(ev.pointerId);
  });

  canvas.addEventListener("pointermove", (ev) => {
    const r = canvas.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const y = ev.clientY - r.top;
    const [wx, wy] = engine.screenToWorld(x, y);
    const [, , scale] = engine.camera();
    status.textContent = `mundo ${(wx / 914400).toFixed(2)}″, ${(wy / 914400).toFixed(2)}″ · zoom ${(scale * 1e5).toFixed(2)}`;
    if (!drag || drag.pointer !== ev.pointerId) return;
    const dx = wx - drag.start[0];
    const dy = wy - drag.start[1];
    let { x: fx, y: fy, w, h } = drag.orig;
    const hnd = drag.handle;
    if (hnd < 0) {
      fx += dx;
      fy += dy;
    } else {
      // Handles: 0 NW, 1 N, 2 NE, 3 E, 4 SE, 5 S, 6 SW, 7 W (unrotated math).
      if (hnd === 0 || hnd === 6 || hnd === 7) { fx += dx; w -= dx; }
      if (hnd === 2 || hnd === 3 || hnd === 4) { w += dx; }
      if (hnd === 0 || hnd === 1 || hnd === 2) { fy += dy; h -= dy; }
      if (hnd === 4 || hnd === 5 || hnd === 6) { h += dy; }
    }
    drag.current = { x: fx, y: fy, w, h };
    engine.previewFrame(selected.slide, selected.element, fx, fy, w, h);
  });

  const endDrag = (ev) => {
    if (!drag || drag.pointer !== ev.pointerId) return;
    if (drag.current) {
      // Commit to the document (the app would emit a command here).
      Object.assign(frameOf(selected.slide, selected.element), drag.current);
      engine.setScene(scene);
    }
    drag = null;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  const m = engine.measureText(4, 18, 914400 * 2, "Ação, coração, ênfase, já, você");
  console.log("measureText", m);
  requestAnimationFrame(() => requestAnimationFrame(() => (document.body.dataset.ready = "1")));
}

main().catch(showError);
