/** Artboards one creation, preview or export may cover. The native core has no
 * such cap; this bounds model output size and render time per request. */
const configured = Number(process.env.DESIGN_MAX_ARTBOARDS);
export const MAX_ARTBOARDS = Number.isInteger(configured) && configured >= 1 ? Math.min(configured, 50) : 12;
