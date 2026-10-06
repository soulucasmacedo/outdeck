export const coherentStylePairs: Record<string,string[]>;
export type ModuleDecision = {slide_index: number; role: string; family: string; selected_by: string; reason?: string};
export function resolveStyleMixing(primary: string, request: {family?: string; reason?: string; roles?: string[]; slide_indices?: number[]} | null | undefined, outline: {role: string}[], families: Record<string,{condensed?: boolean}>): {primary: string; complementary: string | null; reason: string; limit: number; modules: ModuleDecision[]; warnings: string[]};
