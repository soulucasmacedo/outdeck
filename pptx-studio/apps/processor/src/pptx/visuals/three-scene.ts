type ThreeSceneSpec = {
  id: string;
  scene_type: 'orbital_system' | 'layered_process';
  title: string;
  alt_text: string;
  nodes: Array<{ id: string; label: string; visual_weight: 'focal' | 'secondary' | 'supporting' }>;
  colors: string[];
};

type DynamicImport = (specifier: string) => Promise<any>;
const importModule = new Function('specifier', 'return import(specifier)') as DynamicImport;
const WIDTH = 960;
const HEIGHT = 540;
let modulesPromise: Promise<{ THREE: any; SVGRenderer: any; JSDOM: any }> | undefined;

async function modules(): Promise<{ THREE: any; SVGRenderer: any; JSDOM: any }> {
  modulesPromise ??= Promise.all([
    importModule('three'),
    importModule('three/addons/renderers/SVGRenderer.js'),
    importModule('jsdom'),
  ]).then(([THREE, renderer, jsdom]) => ({
    THREE,
    SVGRenderer: renderer.SVGRenderer,
    JSDOM: jsdom.JSDOM,
  }));
  return modulesPromise;
}

function hex(value: string): number {
  return Number.parseInt(value.replace(/^#/, ''), 16);
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-');
}

function makeMaterial(THREE: any, color: number): any {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.12, flatShading: true });
}

function addOrbitalSystem(THREE: any, scene: any, visual: ThreeSceneSpec, colors: number[]): void {
  const centralMaterial = makeMaterial(THREE, colors[0]);
  const center = new THREE.Mesh(new THREE.IcosahedronGeometry(1.18, 2), centralMaterial);
  center.rotation.set(0.18, 0.35, 0.08);
  scene.add(center);

  const innerCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.63, 32, 20),
    makeMaterial(THREE, colors[1 % colors.length]),
  );
  scene.add(innerCore);

  const ringRadii = [1.75, 2.35, 2.95];
  ringRadii.forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, index === 0 ? 0.018 : 0.012, 5, 128),
      new THREE.MeshBasicMaterial({ color: colors[(index + 2) % colors.length], transparent: true, opacity: 0.62 }),
    );
    ring.rotation.set(Math.PI / 2 + index * 0.17, index * 0.28, index * 0.11);
    scene.add(ring);
  });

  visual.nodes.forEach((node, index) => {
    const orbit = ringRadii[index % ringRadii.length];
    const angle = (index / visual.nodes.length) * Math.PI * 2 + index * 0.27;
    const tilt = index % 2 === 0 ? 0.2 : -0.28;
    const radius = node.visual_weight === 'focal' ? 0.43 : node.visual_weight === 'supporting' ? 0.21 : 0.31;
    const geometry = index % 3 === 0
      ? new THREE.OctahedronGeometry(radius * 1.2, 1)
      : index % 3 === 1
        ? new THREE.IcosahedronGeometry(radius, 1)
        : new THREE.SphereGeometry(radius, 20, 14);
    const satellite = new THREE.Mesh(geometry, makeMaterial(THREE, colors[(index + 2) % colors.length]));
    satellite.position.set(Math.cos(angle) * orbit, Math.sin(angle) * orbit * tilt, Math.sin(angle) * orbit);
    satellite.rotation.set(angle * 0.3, angle * 0.7, index * 0.24);
    scene.add(satellite);

    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 12, 8),
      new THREE.MeshBasicMaterial({ color: colors[(index + 3) % colors.length] }),
    );
    pin.position.copy(satellite.position);
    pin.position.y += radius + 0.1;
    scene.add(pin);
  });
}

function addLayeredProcess(THREE: any, scene: any, visual: ThreeSceneSpec, colors: number[]): void {
  const count = visual.nodes.length;
  visual.nodes.forEach((node, index) => {
    const layerWidth = node.visual_weight === 'focal' ? 3.55 : node.visual_weight === 'supporting' ? 2.2 : 2.85;
    const depth = 1.48 - Math.min(0.3, index * 0.025);
    const thickness = 0.34;
    const geometry = new THREE.BoxGeometry(layerWidth, thickness, depth);
    const layer = new THREE.Mesh(geometry, makeMaterial(THREE, colors[index % colors.length]));
    layer.position.set((index - (count - 1) / 2) * 0.1, (index - (count - 1) / 2) * 0.63, (index % 2) * 0.12);
    layer.rotation.y = -0.2 + index * 0.045;
    scene.add(layer);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: colors[(index + 2) % colors.length], transparent: true, opacity: 0.7 }),
    );
    edges.position.copy(layer.position);
    edges.rotation.copy(layer.rotation);
    scene.add(edges);

    if (index < count - 1) {
      const connector = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.32, 12),
        new THREE.MeshBasicMaterial({ color: colors[(index + 3) % colors.length] }),
      );
      connector.position.set(layer.position.x, layer.position.y + 0.47, layer.position.z);
      scene.add(connector);
    }
  });
}

export async function renderThreeScene(visual: ThreeSceneSpec, themeColors: string[]): Promise<string> {
  const { THREE, SVGRenderer, JSDOM } = await modules();
  const runtime = globalThis as any;
  const priorDocument = runtime.document;
  const priorWindow = runtime.window;
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  runtime.document = dom.window.document;
  runtime.window = dom.window;

  try {
    const colors = (visual.colors.length ? visual.colors : themeColors).map(hex);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, WIDTH / HEIGHT, 0.1, 100);
    camera.position.set(7.4, 5.6, 8.6);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 2.15));
    const key = new THREE.DirectionalLight(0xfff0db, 2.6);
    key.position.set(-4, 8, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(colors[2 % colors.length], 1.35);
    rim.position.set(5, 2, -6);
    scene.add(rim);

    if (visual.scene_type === 'orbital_system') addOrbitalSystem(THREE, scene, visual, colors);
    else addLayeredProcess(THREE, scene, visual, colors);

    const renderer = new SVGRenderer();
    renderer.setQuality('high');
    renderer.setSize(WIDTH, HEIGHT);
    renderer.setPrecision(2);
    renderer.render(scene, camera);

    const token = safeId(visual.id);
    const raw = renderer.domElement.outerHTML as string;
    const openTagEnd = raw.indexOf('>');
    const backdrop = `<defs><radialGradient id="${token}-halo"><stop offset="0%" stop-color="#D88773" stop-opacity=".22"/><stop offset="100%" stop-color="#D88773" stop-opacity="0"/></radialGradient><linearGradient id="${token}-floor" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#A94E60" stop-opacity=".12"/><stop offset="100%" stop-color="#493039" stop-opacity=".02"/></linearGradient></defs><ellipse cx="480" cy="276" rx="420" ry="246" fill="url(#${token}-halo)"/><ellipse cx="480" cy="454" rx="228" ry="35" fill="url(#${token}-floor)"/>`;
    const accessibleTitle = `<title>${visual.title.replace(/[&<>"']/g, '') || 'Cena 3D do OutDeck'}</title><desc>${visual.alt_text.replace(/[&<>"']/g, '') || visual.title.replace(/[&<>"']/g, '')}</desc>`;
    return `${raw.slice(0, openTagEnd + 1)}${accessibleTitle}${backdrop}${raw.slice(openTagEnd + 1)}`;
  } finally {
    dom.window.close();
    if (priorDocument === undefined) delete runtime.document;
    else runtime.document = priorDocument;
    if (priorWindow === undefined) delete runtime.window;
    else runtime.window = priorWindow;
  }
}
