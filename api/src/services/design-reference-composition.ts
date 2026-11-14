import {MAX_ARTBOARDS} from './design-limits.js';
import { z } from 'zod/v3';
import { directionSchema } from './design-proposals.js';
import { sceneNodeSchema, scenePlanSchema, type ScenePlan } from './design-scene.js';
import { referenceSchema } from './reference-contract.js';
import examples from './design-calibration-examples.json';
import { DesignError } from './design-core.js';
const nativeExamples = examples.map(example => ({ ...example, scene: scenePlanSchema.parse(example.scene) }));
const key = z.string().min(1).max(160), hex = z.string().regex(/^#[a-f\d]{6}$/i);
const rgba = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]);
const paint = z.object({ type: z.literal('solid'), color: rgba }).strict();
const nativeShape = z.preprocess(raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const {kind,...shape}=raw as Record<string,unknown>;
    if(kind!==undefined&&(shape.type===undefined||shape.type===kind))return {...shape,type:kind};
    return raw;
},z.object({ type: z.enum(['rect', 'ellipse', 'path']), fill: paint.optional(), commands: sceneNodeSchema.shape.commands,
    style: z.object({ fill: paint.optional(), fills: z.array(paint).max(8).optional(), opacity: z.number().min(0).max(1).optional(), stroke: z.object({ paint, width: z.number().min(0).max(100000),cap:z.enum(['butt','round','square']).optional(),join:z.enum(['miter','round','bevel']).optional() }).strict().optional() }).strict().optional(),
}).strict().refine(value => !!(value.fill || value.style?.fill || value.style?.fills?.length || value.style?.stroke), 'A forma precisa de preenchimento ou contorno.'));
const box = z.tuple([z.number().min(-1).max(2), z.number().min(-1).max(2), z.number().positive().max(3), z.number().positive().max(3)]);
export const referenceCompositionSchema = z.object({
    name: z.literal('compose_reference_scene'), title: z.string().min(1).max(120), direction: directionSchema.extend({font_id:directionSchema.shape.font_id.nullish().transform(value=>value??undefined)}),
    resources: scenePlanSchema.shape.resources,
    artboards: z.array(z.object({ name: z.string().min(1).max(120), width: z.number().positive().max(100000), height: z.number().positive().max(100000), background: hex, reference_id: key, study: key,
        bindings: z.array(z.object({ region_id: key, text: z.string().min(1).max(4000).optional(), font_id: key.optional(), color: hex.optional(), fill: hex.optional(), asset_ref: key.optional(),
            shape: z.union([z.enum(['rect', 'ellipse']), nativeShape]).optional(), radius: z.number().min(0).max(100000).optional(),
            native_fragment: z.object({ example_id: key, node_id: key }).strict().optional(),
            box: box.optional(), rotation: z.number().finite().optional(),
        }).strict()).min(1).max(40),
    }).strict()).min(1).max(MAX_ARTBOARDS),
}).strict();
export type ReferenceComposition = z.infer<typeof referenceCompositionSchema>;
export function referenceGuidanceRequested(text: string) {
    const brief = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/\bsem (?:usar |as |essas |qualquer )?referenc|\b(?:nao (?:use|usar|utilize|quero)|ignore|desconsidere)[^.?!]{0,55}referenc/.test(brief))
        return false;
    return /referencia|inspirad|reference/.test(brief);
}
type Source = {
    id: string;
    revision?: number;
    title?: string;
    name?: string;
    studies?: unknown;
    anatomy?: unknown;
};
const studySchema = referenceSchema.shape.layout_studies.element;
function scaled(value: any, scale: number): any {
    if (Array.isArray(value))
        return value.map(item => scaled(item, scale));
    if (!value || typeof value !== 'object')
        return value;
    const result: any = {};
    for (const [key, item] of Object.entries(value)) {
        if (typeof item === 'number' && ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'width', 'radius', 'blur', 'offset_x', 'offset_y', 'tl', 'tr', 'br', 'bl', 'font_size', 'letter_spacing'].includes(key))
            result[key] = item * scale;
        else if (['from', 'to'].includes(key) && Array.isArray(item))
            result[key] = item.map(n => typeof n === 'number' ? n * scale : n);
        else
            result[key] = scaled(item, scale);
    }
    return result;
}
/** Reference regions are a free-form layout graph, not a finite layout enum.
 * Only sources already authorized and supplied to this turn may be selected. */
export function compileReferenceComposition(raw: unknown, sources: Source[]): ScenePlan {
    const request = referenceCompositionSchema.parse(raw), boards: ScenePlan['artboards'] = [];
    for (const target of request.artboards) {
        const source = sources.find(source => source.id === target.reference_id);
        if (!source)
            throw new DesignError(422, 'DESIGN_COMPOSITION_SOURCE', 'Selecione uma referência realmente disponível neste pedido.');
        const studies = Array.isArray(source.studies) ? source.studies : source.anatomy ? [{ ...(source.anatomy as any), name: source.name ?? source.title ?? source.id, purpose: 'Referência visual do briefing.' }] : [];
        const candidate = studies.find((study: any) => study.name === target.study) as any;
        if (!candidate)
            throw new DesignError(422, 'DESIGN_REFERENCE_STUDY', `Estudo indisponível: ${target.study}. Estudos disponíveis: ${studies.map((study:any)=>study.name).join(', ')}.`);
        const study = studySchema.parse(Object.fromEntries(Object.keys(studySchema.shape).filter(key => candidate[key] !== undefined).map(key => [key, candidate[key]])));
        const nodes: ScenePlan['artboards'][number]['nodes'] = [], regionIds = new Map<string, string>(), used = new Set<string>();
        for (const [index, binding] of target.bindings.entries()) {
            if (used.has(binding.region_id))
                throw new DesignError(422, 'DESIGN_REFERENCE_REGION', 'Cada região deve ter uma única ligação de conteúdo.');
            used.add(binding.region_id);
            const matching = study.regions.filter(region => (region.id ?? region.role) === binding.region_id);
            if (matching.length !== 1)
                throw new DesignError(422, 'DESIGN_REFERENCE_REGION', `Região indisponível: ${binding.region_id}. No estudo ${target.study}, use: ${study.regions.map(region=>region.id??region.role).join(', ')}.`);
            const region = matching[0], b = binding.box ?? [region.frame.x, region.frame.y, region.frame.w, region.frame.h], frame: [
                number,
                number,
                number,
                number
            ] = [b[0] * target.width, b[1] * target.height, b[2] * target.width, b[3] * target.height], id = `region-${index}`;
            const alternatives = [binding.text !== undefined, !!binding.asset_ref, !!binding.native_fragment, binding.fill !== undefined, typeof binding.shape === 'object'].filter(Boolean).length;
            if (alternatives !== 1)
                throw new DesignError(422, 'DESIGN_REFERENCE_BINDING', 'Escolha texto, asset_ref, native_fragment ou fill para cada região.');
            regionIds.set(binding.region_id, id);
            if (binding.text !== undefined) {
                const headline = (region.priority ?? 3) <= 2 || /title|headline|titulo|principal/.test(region.role), font = binding.font_id ?? request.direction.font_id;
                nodes.push({ id, kind: 'text', box: frame, text: binding.text, font_id: font, color: binding.color ?? request.direction.palette.ink, rotation: binding.rotation ?? 0, role: headline ? 'title' : 'body', size: headline ? 48 : Math.min(frame[3] / 1.2, Math.min(target.width, target.height) * ((region.priority ?? 3) >= 4 ? .014 : .026)), text_fit: headline ? 'fill' : 'shrink', z_index: region.layer_order, text_style: { wrap: true, line_height: headline ? 1.02 : 1.15 } });
            }
            else if (binding.asset_ref)
                nodes.push({ id, kind: 'image', box: frame, asset_ref: binding.asset_ref, rotation: binding.rotation ?? 0, z_index: region.layer_order, role: 'image', fit: 'contain' });
            else if (binding.fill)
                nodes.push({ id, kind: typeof binding.shape === 'string' ? binding.shape : 'rect', box: frame, fill: binding.fill, radius: binding.radius, rotation: binding.rotation ?? 0, z_index: region.layer_order, role: 'decoration' });
            else if (typeof binding.shape === 'object') {
                const { type, commands, style, fill } = binding.shape, { fill: styleFill, ...rest } = style ?? {};
                nodes.push({ id, kind: type, box: frame, commands, rotation: binding.rotation ?? 0, z_index: region.layer_order, role: 'decoration', style: { ...rest, ...(fill || styleFill ? { fills: [fill ?? styleFill!] } : {}) } });
            }
            else if (binding.native_fragment) {
                const example = nativeExamples.find(example => example.id === binding.native_fragment!.example_id), master = example?.scene.artboards[0].nodes.find(node => node.id === binding.native_fragment!.node_id);
                if (!example || !master || master.parent || !['group', 'path'].includes(master.kind))
                    throw new DesignError(422, 'DESIGN_REFERENCE_FRAGMENT', 'Escolha um grupo ou desenho nativo disponível nos estudos de calibração.');
                const descendants = new Set([master.id]);
                for (let pass = 0; pass < example.scene.artboards[0].nodes.length; pass++)
                    for (const node of example.scene.artboards[0].nodes)
                        if (node.parent && descendants.has(node.parent))
                            descendants.add(node.id);
                const unit = Math.min(frame[2] / master.box[2], frame[3] / master.box[3]);
                nodes.push({ id, kind: 'group', box: [frame[0] + (frame[2] - master.box[2] * unit) / 2, frame[1] + (frame[3] - master.box[3] * unit) / 2, master.box[2] * unit, master.box[3] * unit], rotation: binding.rotation ?? master.rotation ?? 0, z_index: region.layer_order, role: 'illustration' });
                for (const node of example.scene.artboards[0].nodes.filter(node => descendants.has(node.id) && (node.id !== master.id || master.kind !== 'group'))) {
                    const copy: any = scaled(node, unit);
                    if (node.id === master.id && master.kind === 'path' && binding.color) {
                        const color: [
                            number,
                            number,
                            number,
                            number
                        ] = [parseInt(binding.color.slice(1, 3), 16) / 255, parseInt(binding.color.slice(3, 5), 16) / 255, parseInt(binding.color.slice(5, 7), 16) / 255, 1];
                        copy.style = { ...copy.style, ...(copy.style?.fills?.length ? { fills: copy.style.fills.map((paint: any) => paint.type === 'solid' ? { ...paint, color } : paint) } : {}), ...(copy.style?.stroke ? { stroke: { ...copy.style.stroke, paint: { type: 'solid', color } } } : {}) };
                    }
                    copy.id = id + '-' + node.id;
                    copy.parent = node.id === master.id || node.parent === master.id ? id : id + '-' + node.parent;
                    copy.box = node.id === master.id ? [0, 0, master.box[2] * unit, master.box[3] * unit] : node.box.map(n => n * unit);
                    nodes.push(copy);
                }
            }
        }
        const missing = study.regions.filter(region => (region.priority ?? 3) <= 2 && region.kind !== 'negative_space' && !used.has(region.id ?? region.role));
        if (missing.length)
            throw new DesignError(422, 'DESIGN_REFERENCE_BINDING', `As regiões essenciais precisam de conteúdo: ${missing.map(region => region.id ?? region.role).join(', ')}.`);
        const reading = (study.reading_order ?? study.regions.map(region => region.id ?? region.role)).map(id => regionIds.get(id)).filter((id): id is string => !!id), focal = study.regions.filter(region => (region.priority ?? 3) <= 2).map(region => regionIds.get(region.id ?? region.role)).filter((id): id is string => !!id);
        const overlaps: NonNullable<ScenePlan['artboards'][number]['intent']>['overlaps'] = [];
        for (const relation of study.relationships ?? []) {
            if (!['overlap', 'behind'].includes(relation.relation))
                continue;
            const from = regionIds.get(relation.from), to = regionIds.get(relation.to), a = nodes.find(node => node.id === from), b = nodes.find(node => node.id === to);
            if (!a || !b)
                continue;
            if (Math.min(a.box[0] + a.box[2], b.box[0] + b.box[2]) <= Math.max(a.box[0], b.box[0]) || Math.min(a.box[1] + a.box[3], b.box[1] + b.box[3]) <= Math.max(a.box[1], b.box[1]))
                continue;
            const front = relation.relation === 'behind' ? b : a, back = front === a ? b : a;
            overlaps.push({ front: front.id, back: back.id, purpose: relation.purpose.slice(0, 400) });
        }
        boards.push({ name: target.name, width: target.width, height: target.height, background: target.background, nodes, intent: { thesis: (study.focal_point ?? study.purpose).slice(0, 400), dominant_medium: target.bindings.some(binding => binding.native_fragment || binding.asset_ref) ? 'mixed' : 'typography', focal_nodes: (focal.length ? focal : [nodes[0].id]).slice(0, 8), reading_order: (reading.length ? reading : [nodes[0].id]).slice(0, 20), negative_space: (study.negative_space ?? 'Preservar as pausas e os eixos do estudo ao adaptar a composição.').slice(0, 400), typography_policy: 'fit', flow_policy: 'fixed', overlaps, bleed_nodes: [], reference_adaptations: [{ reference_id: source.id, principle: study.purpose.slice(0, 400), application: 'Anatomia adaptada ao formato e conteúdo atuais com objetos nativos.', node_ids: [...regionIds.values()].slice(0, 20) }] } });
    }
    return scenePlanSchema.parse({ title: request.title, direction: request.direction, resources: request.resources, artboards: boards });
}
