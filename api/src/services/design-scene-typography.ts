import type { DesignDocument, Node } from '@outdeck/design-model';
import { scenePlanSchema, type ScenePlan } from './design-scene.js';
import { measureDesignText, scaledText } from './design-text-metrics.js';
import { fitCatalogReadingFlow } from './design-scene-flow.js';
/** Solve bounded typography/reading-order constraints before approval. Never
 * removes words, changes typefaces or edits an existing user's document. */
export async function fitSceneTypography(raw: ScenePlan, preview: DesignDocument, boardIds: string[]) {
    const scene = scenePlanSchema.parse(raw), changes: Array<{
        artboard: string;
        node: string;
        kind: 'fit' | 'flow' | 'rebreak' | 'graphic_fit';
        from: number;
        to: number;
    }> = [];
    for (const [index, spec] of scene.artboards.entries()) {
        if (!spec.intent)
            continue;
        const board = preview.artboards.find(board => board.id === boardIds[index]);
        if (!board)
            continue;
        const nodes = new Map(Object.values(preview.nodes).filter(node => node.artboard_id === board.id && node.kind === 'text').map(node => [String(node.metadata?.scene_node_id), structuredClone(node) as Extract<Node, {
                kind: 'text';
            }>]));
        const byId = new Map(spec.nodes.map(node => [node.id, node])), measurements = new Map<string, Awaited<ReturnType<typeof measureDesignText>>>();
        const minimum = Math.max(12, Math.min(spec.width, spec.height) * .009);
        let focalFactor = 1;
        for (const [id, node] of nodes) {
            const rawNode = byId.get(id)!;
            // For a display region with automatic wrapping, choose word breaks from
            // real font metrics. Explicit line breaks and nowrap remain authoritative.
            if (rawNode.text_fit === 'fill' && spec.intent.typography_policy !== 'strict' && node.text.wrap !== false && node.text.runs.length === 1 && /^\S+(?: \S+){1,5}$/.test(node.text.runs[0].text)) {
                const run = node.text.runs[0], words = run.text.split(' '), original = run.text, base = await measureDesignText(preview, { ...node, text: { ...node.text, wrap: false } });
                let best = original, bestScale = Math.min(node.frame.w / base.width, node.frame.h / base.height);
                for (let mask = 1; mask < (1 << (words.length - 1)); mask++) {
                    if (mask.toString(2).replace(/0/g, '').length > 2)
                        continue;
                    let candidate = words[0];
                    for (let i = 1; i < words.length; i++)
                        candidate += ((mask & (1 << (i - 1))) ? '\n' : ' ') + words[i];
                    const measured = await measureDesignText(preview, { ...node, text: { ...node.text, wrap: false, runs: [{ ...run, text: candidate }] } }), scale = Math.min(node.frame.w / measured.width, node.frame.h / measured.height);
                    if (scale > bestScale * 1.04) {
                        best = candidate;
                        bestScale = scale;
                    }
                }
                if (best !== original) {
                    node.text = { ...node.text, wrap: false, runs: [{ ...run, text: best }] };
                    rawNode.text = best;
                    rawNode.text_style = { ...rawNode.text_style, wrap: false };
                    changes.push({ artboard: spec.name, node: id, kind: 'rebreak', from: 1, to: best.split('\n').length });
                }
            }
            const metric = await measureDesignText(preview, node);
            measurements.set(id, metric);
            if (spec.intent.typography_policy === 'strict' || spec.intent.bleed_nodes.includes(id) || (!metric.overflow_x && !metric.overflow_y))
                continue;
            const factor = Math.min(1, node.frame.w / metric.width, node.frame.h / metric.height) * .985;
            if (factor >= .65 && spec.intent.focal_nodes.includes(id))
                focalFactor = Math.min(focalFactor, factor);
        }
        for (const [id, node] of nodes) {
            if (spec.intent.typography_policy === 'strict' || spec.intent.bleed_nodes.includes(id))
                continue;
            const rawNode = byId.get(id)!, original = Math.max(...node.text.runs.map(run => run.font_size)), metric = measurements.get(id)!;
            const fill = rawNode.text_fit === 'fill';
            const needed = fill || metric.overflow_x || metric.overflow_y ? Math.min(fill ? 2000 / original : 1, node.frame.w / metric.width, node.frame.h / metric.height) * .985 : 1;
            if (!fill && needed < .65)
                continue; // Material redesign needs the model, not tiny unreadable text.
            let factor = fill ? needed : Math.min(needed, focalFactor);
            factor = Math.max(factor, Math.min(1, minimum / Math.min(...node.text.runs.map(run => run.font_size))));
            if (Math.abs(factor - 1) > .001) {
                node.text = scaledText(node.text, factor);
                rawNode.size = original * factor;
                rawNode.text_style = { ...rawNode.text_style, ...node.text };
                changes.push({ artboard: spec.name, node: id, kind: 'fit', from: original, to: original * factor });
                measurements.set(id, await measureDesignText(preview, node));
            }
        }
        if (spec.intent.flow_policy === 'fixed')
            continue;
        const order = spec.intent.reading_order.filter(id => nodes.has(id));
        for (let i = 1; i < order.length; i++) {
            const a = nodes.get(order[i - 1])!, b = nodes.get(order[i])!;
            if (a.parent_id !== b.parent_id || a.rotation || b.rotation || spec.intent.bleed_nodes.includes(order[i]) || spec.intent.overlaps.some(link => [link.front, link.back].includes(order[i - 1]) && [link.front, link.back].includes(order[i])))
                continue;
            const overlap = Math.max(0, Math.min(a.frame.x + a.frame.w, b.frame.x + b.frame.w) - Math.max(a.frame.x, b.frame.x));
            if (overlap / Math.min(a.frame.w, b.frame.w) < .6 || b.frame.y < a.frame.y)
                continue;
            const gap = Math.max(8, Math.min(...b.text.runs.map(run => run.font_size)) * .2), y = a.frame.y + a.frame.h + gap;
            const parent = b.parent_id ? preview.nodes[b.parent_id] : undefined, limit = parent?.frame.h ?? spec.height;
            if (b.frame.y < y && y + b.frame.h <= limit) {
                const from = b.frame.y;
                b.frame.y = y;
                byId.get(order[i])!.box[1] = y;
                changes.push({ artboard: spec.name, node: order[i], kind: 'flow', from, to: y });
            }
        }
        changes.push(...fitCatalogReadingFlow(spec, preview, board.id, nodes));
    }
    return { scene, changes };
}
