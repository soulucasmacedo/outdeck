import * as fs from "node:fs/promises";
import { resolve, relative, isAbsolute, sep } from "node:path";
import type { DesignDocument } from "@outdeck/design-model";
import { DesignError } from "./design-core.js";
import {loadGoogleFontBytes} from './design-fonts.js';

const UUID =
  "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const mediaUri = new RegExp(`^/api/v1/media/assets/(${UUID})$`, "i");
const legacyMediaUri = new RegExp(`^assets/(${UUID})\\.(png|jpg|webp)$`, "i");
const catalog = new Set([
  "Manrope-Regular.ttf",
  "Manrope-Bold.ttf",
  "Manrope-Variable.ttf",
  "Poppins-Regular.ttf",
  "Poppins-Bold.ttf",
  "Montserrat-Regular.ttf",
  "Montserrat-Bold.ttf",
  "Montserrat-Variable.ttf",
  "BarlowCondensed-Regular.ttf",
  "BarlowCondensed-Bold.ttf",
  "DMSerifDisplay-Regular.ttf",
  "Anton-Regular.ttf",
]);
const RESOURCE_LIMIT = 128 * 1024 * 1024;

export interface ResourceRoots {
  storage?: string;
  fonts?: string;
}

/** Only application-managed files are resolved. Document strings never become arbitrary paths or URLs. */
export async function loadDesignResources(
  document: DesignDocument,
  roots: ResourceRoots = {},
): Promise<Record<string, string>> {
  const storage = resolve(
    roots.storage ?? process.env.OUTDECK_STORAGE_ROOT ?? "/app/storage",
    "assets",
  );
  const fonts = resolve(
    roots.fonts ??
      process.env.DESIGN_FONT_CATALOG_ROOT ??
      resolve(__dirname, "../../../ops/reference-v4/processor/assets/fonts"),
  );
  const required = new Set<string>();
  for (const node of Object.values(document.nodes)) {
    if (node.visible === false) continue;
    let ancestor = node.parent_id,
      hidden = false;
    while (ancestor) {
      const parent = document.nodes[ancestor];
      if (!parent || parent.visible === false) {
        hidden = true;
        break;
      }
      ancestor = parent.parent_id;
    }
    if (hidden) continue;
    if (node.kind === "image") required.add(node.image.asset_id);
    if (node.kind === "text")
      for (const run of node.text.runs) {
        const font = document.fonts[run.font_id];
        if (!font)
          throw new DesignError(
            422,
            "DESIGN_FONT_MISSING",
            `Fonte não registrada: ${run.font_id}`,
          );
        required.add(font.asset_id);
      }
  }
  const result: Record<string, string> = {};
  let total = 0;
  for (const id of required) {
    const asset = document.assets[id];
    if (!asset)
      throw new DesignError(
        422,
        "DESIGN_ASSET_MISSING",
        `Recurso não registrado: ${id}`,
      );
    let bytes: Buffer;
    if (asset.kind === "font") {
      const google=/^\/api\/v1\/design\/fonts\/(gf-[a-z0-9-]+)\/file$/.exec(asset.uri);
      if(google){bytes=await loadGoogleFontBytes(google[1]);total+=bytes.length;if(total>RESOURCE_LIMIT)throw new DesignError(413,'DESIGN_RESOURCE_LIMIT','Os recursos excedem 128 MB.');result[id]=bytes.toString('base64');continue;}
      const name = asset.uri.startsWith("catalog/")
        ? asset.uri.slice("catalog/".length)
        : "";
      if (!catalog.has(name))
        throw new DesignError(
          422,
          "DESIGN_FONT_UNRESOLVED",
          `A fonte ${id} precisa ser importada para o catálogo antes de exportar.`,
        );
      bytes = await readManagedFile(
        fonts,
        name,
        8 * 1024 * 1024,
        "DESIGN_FONT_UNAVAILABLE",
      );
    } else if (asset.kind === "image") {
      const canonical = mediaUri.exec(asset.uri),
        legacy = legacyMediaUri.exec(asset.uri);
      if (!canonical && !legacy)
        throw new DesignError(
          422,
          "DESIGN_ASSET_UNRESOLVED",
          `A imagem ${id} precisa ser importada para a biblioteca antes de exportar.`,
        );
      const uuid = (canonical?.[1] ?? legacy![1]).toLowerCase();
      const extensions = legacy
        ? [legacy[2].toLowerCase()]
        : ["png", "jpg", "webp", "svg"];
      let found: Buffer | undefined;
      for (const extension of extensions) {
        try {
          found = await readManagedFile(
            storage,
            `${uuid}.${extension}`,
            12 * 1024 * 1024,
            "DESIGN_ASSET_UNAVAILABLE",
          );
          break;
        } catch (error) {
          if (
            !(error instanceof DesignError) ||
            error.code !== "DESIGN_ASSET_UNAVAILABLE"
          )
            throw error;
        }
      }
      if (!found)
        throw new DesignError(
          422,
          "DESIGN_ASSET_UNAVAILABLE",
          `A imagem ${id} não está disponível na biblioteca.`,
        );
      bytes = found;
    } else
      throw new DesignError(
        422,
        "DESIGN_ASSET_UNSUPPORTED",
        `Tipo de recurso não suportado para ${id}.`,
      );
    total += bytes.length;
    if (total > RESOURCE_LIMIT)
      throw new DesignError(
        413,
        "DESIGN_RESOURCE_LIMIT",
        "Os recursos excedem 128 MB. Exporte uma seleção menor.",
      );
    result[id] = bytes.toString("base64");
  }
  return result;
}

async function readManagedFile(
  root: string,
  filename: string,
  limit: number,
  missing: string,
): Promise<Buffer> {
  let handle: fs.FileHandle | undefined;
  try {
    const actualRoot = await fs.realpath(root),
      target = await fs.realpath(resolve(root, filename));
    const child = relative(actualRoot, target);
    if (
      !child ||
      child === ".." ||
      child.startsWith(`..${sep}`) ||
      isAbsolute(child)
    )
      throw new DesignError(
        422,
        "DESIGN_RESOURCE_PATH",
        "O recurso está fora da biblioteca permitida.",
      );
    handle = await fs.open(target, "r");
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size <= 0 || stat.size > limit)
      throw new DesignError(
        413,
        "DESIGN_RESOURCE_SIZE",
        "O recurso está vazio ou excede o limite permitido.",
      );
    const bytes = await handle.readFile();
    if (bytes.length > limit)
      throw new DesignError(
        413,
        "DESIGN_RESOURCE_SIZE",
        "O recurso excede o limite permitido.",
      );
    return bytes;
  } catch (error) {
    if (error instanceof DesignError) throw error;
    throw new DesignError(
      422,
      missing,
      "Um recurso do documento não está disponível na biblioteca.",
    );
  } finally {
    await handle?.close();
  }
}
