import type { PendingReference } from './types';

export async function readReferenceImages(files: File[], existing: PendingReference[]): Promise<PendingReference[]> {
  if (!files.length) return existing;
  if (files.length + existing.length > 8) throw new Error('Envie até 8 referências por mensagem.');
  if (files.some((file) => !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024 || !file.size)) {
    throw new Error('Envie imagens PNG, JPG ou WebP de até 8 MB cada.');
  }
  const chosen = await Promise.all(files.map(async (file) => ({
    name: file.name.slice(0, 160) || 'Referência visual',
    data_url: await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      reader.readAsDataURL(file);
    }),
  })));
  return [...existing, ...chosen].filter((item, index, all) => all.findIndex((other) => other.data_url === item.data_url) === index);
}
