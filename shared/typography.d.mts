export type Typography = { display: string; heading: string; body: string; caption: string; font_ids: string[]; reason: string; selected_by: string; warnings: string[] };
export const typographyCatalog: { id: string; family: string; roles: string[]; character: string; width: string; widthFactor: number; weights: number[] }[];
export function typographyFont(value: unknown): typeof typographyCatalog[number] | undefined;
export function typographyWidthFactor(value: unknown): number;
export function typographyTextWidth(value: unknown, family: unknown, points: number): number;
export function resolveTypography(request?: Partial<Typography>, reference?: { condensed?: boolean }, brief?: Record<string, unknown>): Typography;
