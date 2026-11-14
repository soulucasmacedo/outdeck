/** A small, attributed selection from NotAbstract's texture library. */
export type Texture = {
  id: string;
  name: string;
  category: string;
  description: string;
  sourceUrl?: string;
  originalName?: string;
};

export const textures: Texture[] = [
  { id: "subtle-freckles", name: "Grão delicado", category: "Grão", description: "Uma superfície orgânica e sutil." },
  { id: "asfalt-dark", name: "Asfalto", category: "Grão", description: "Textura irregular de baixa intensidade." },
  { id: "stardust", name: "Poeira estelar", category: "Grão", description: "Pontos finos para dar profundidade." },
  { id: "tactile-noise-dark", name: "Ruído escuro", category: "Grão", description: "Grão compacto para fundos claros." },
  { id: "tactile-noise-light", name: "Ruído claro", category: "Grão", description: "Grão compacto para fundos escuros." },
  { id: "45-degree-fabric-dark", name: "Tecido escuro", category: "Tecido", description: "Trama diagonal com acabamento têxtil." },
  { id: "45-degree-fabric-light", name: "Tecido claro", category: "Tecido", description: "Trama diagonal para superfícies escuras." },
  { id: "tiny-grid", name: "Micrograde", category: "Geométrico", description: "Uma grade discreta e repetível." },
];

export function textureUrl(texture: Texture): string {
  return texture.sourceUrl ?? `${import.meta.env.BASE_URL}design-textures/${texture.id}.png`;
}

/**
 * Materialize a repeating tile as a managed image. The current native document
 * has no repeat-paint primitive; persisting the pixels keeps canvas and export
 * consistent. Very large boards are capped to bound browser and upload memory.
 */
export async function makeTextureImage(
  texture: Texture,
  width: number,
  height: number,
  scale: number,
): Promise<{ file: File; width: number; height: number }> {
  if (![width, height, scale].every(Number.isFinite) || width <= 0 || height <= 0 || scale <= 0) {
    throw new Error("Não foi possível calcular o tamanho da textura.");
  }
  const image = new Image();
  image.src = textureUrl(texture);
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 8192 || image.naturalHeight > 8192 || image.naturalWidth * image.naturalHeight > 40_000_000) {
    throw new Error("A imagem da textura excede as dimensões permitidas.");
  }
  const ratio = Math.min(1, 4096 / width, 4096 / height, Math.sqrt(3_000_000 / (width * height)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width * ratio));
  canvas.height = Math.max(1, Math.floor(height * ratio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Não foi possível preparar a textura neste navegador.");
  const pattern = context.createPattern(image, "repeat");
  if (!pattern) throw new Error("Não foi possível repetir esta textura.");
  context.scale((canvas.width / width) * scale, (canvas.height / height) * scale);
  context.fillStyle = pattern;
  context.fillRect(0, 0, width / scale, height / scale);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size > 12 * 1024 * 1024) {
    throw new Error("A textura excedeu o tamanho permitido. Tente uma prancheta menor.");
  }
  return { file: new File([blob], `textura-${texture.id}.png`, { type: "image/png" }), width: canvas.width, height: canvas.height };
}
