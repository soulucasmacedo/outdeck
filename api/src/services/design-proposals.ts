import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod/v3';
import {stableJson} from './reference-contract.js';
import type {ScenePlan} from './design-scene.js';
import type {DesignArtifact} from './design-delivery.js';
const hex=z.string().regex(/^#[a-f\d]{6}$/i);
export const directionSchema=z.object({concept:z.string().min(10).max(800),typography:z.string().min(5).max(400),imagery:z.string().min(5).max(400),rhythm:z.string().min(5).max(400),palette:z.object({paper:hex,ink:hex,accent:hex,muted:hex,card:hex,alternate:hex}).strict(),font_id:z.preprocess(value=>value===null?undefined:value,z.string().min(1).max(160).optional())}).strict();
export type ArtDirection=z.infer<typeof directionSchema>;
export interface DesignProposalPreview {artboard_id:string;title:string;width:number;height:number;artifact:DesignArtifact}
export interface DesignProposal {id:string;revision:number;status:'proposed'|'approved'|'completed'|'discarded';base_version:number;plan_hash:string;title:string;summary:string;slides:Array<{title:string;layout:string}>;references:Array<{id:string;revision:number;title:string}>;previews?:DesignProposalPreview[]}
export interface ProposalAction {action:'approve'|'revise'|'discard';proposal_id:string;revision:number}
export function planHash(plan:unknown){return createHash('sha256').update(stableJson(JSON.parse(JSON.stringify(plan)))).digest('hex');}
/** Exact user replies only. Quoted text, negation and mixed approval/changes never approve. */
export function proposalReply(message:string):ProposalAction['action']|undefined {
 const text=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[.!]+$/,'').trim();
 if(/^(?:descartar|descarte|cancele|cancelar|nao quero mais)(?: (?:a )?proposta)?$/.test(text))return 'discard';
 if(/^(?:nao (?:aprovo|gostei|quero assim)|desaprovo|quero (?:ajustar|revisar)|revise|revisar)(?:[\s,:;].*)?$/.test(text)||/^(?:aprovo|aprovado|pode criar|pode seguir).*(?:\bmas\b|\bporem\b|\btroque\b|\baltere\b)/.test(text))return 'revise';
 if(/^(?:aprovo|aprovad[oa]|crie|cria|criar|gere|gerar|monte|montar|pode criar|pode seguir|pode gerar|pode fazer|sim,? pode criar|aprovar e criar)$/.test(text))return 'approve';
 return undefined;
}
export function makeProposal(plan:{deck_title?:string;theme?:string;recipes?:Array<{title:string;layout:string}>;scene?:ScenePlan;direction?:ArtDirection},version:number,revision:number,references:DesignProposal['references']=[]):DesignProposal {
 const direction=plan.direction;
 const colors=plan.theme==='ink'?'fundo escuro e contraste claro':plan.theme==='coral'?'tons quentes, coral e lavanda':'fundo claro, verde cítrico e lavanda';
 const intentions=plan.scene?.artboards.filter(board=>board.intent).map(board=>`${board.name}: ${board.intent!.thesis}`)??[];
 const summary=[direction?.concept||`Uma narrativa visual para ${plan.deck_title||'sua ideia'}, com ${colors}.`,direction?`Tipografia: ${direction.typography}`:'Tipografia: títulos amplos e texto de apoio legível.',direction?`Composição: ${direction.imagery}`:'Composição: objetos vetoriais editáveis; imagens só serão inseridas quando disponíveis.',direction?`Ritmo: ${direction.rhythm}`:'Ritmo: alternar abertura, conteúdo, destaques e fechamento.',direction?.palette?`Paleta: fundo ${direction.palette.paper}, texto ${direction.palette.ink}, acento ${direction.palette.accent}.`:'',intentions.length?`Ideias visuais:\n${intentions.join('\n')}`:''].filter(Boolean).join('\n\n');
 return {id:randomUUID(),revision,status:'proposed',base_version:version,plan_hash:planHash(plan),title:plan.deck_title||'Direção de arte',summary,slides:plan.scene?plan.scene.artboards.map(board=>({title:board.name,layout:'free'})):(plan.recipes??[]).map(({title,layout})=>({title,layout})),references};
}
