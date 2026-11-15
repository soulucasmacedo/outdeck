import {createHash} from 'node:crypto';
import type {DesignDocument,Node,Operation,ApplyReceipt} from '@outdeck/design-model';
import {stableJson} from './reference-contract.js';
import {designNodeBounds} from './design-review.js';
import {DesignError} from './design-core.js';
import type {DesignProposalPreview} from './design-proposals.js';

export type EditPageStatus='pending'|'changed'|'verified'|'rejected'|'blocked'|'uncertain';
export interface EditVisualVerdict {
 verdict:'pass'|'fail'|'uncertain';change_visible:boolean;request_satisfied:boolean;text_readable:boolean;composition_ok:boolean;summary:string;issues:string[];
}
export interface EditPageEvidence {before_hash:string;after_hash:string;before_pixels:string;after_pixels:string;changed_pixels:number;review:EditVisualVerdict;preview?:DesignProposalPreview}
export interface EditTarget {
 artboard_id:string;name:string;status:EditPageStatus;reason?:string;touched:boolean;applied_node_ids:string[];evidence?:EditPageEvidence;verification_error?:{after_hash:string;message:string};
}
export interface DesignEditContract {
 version:1;id:string;request:string;kind:'add_visuals'|'edit';scope:'selection'|'page'|'document';selection_ids:string[];preserve_text:boolean;
 baseline:DesignDocument;editable_node_ids:string[];targets:EditTarget[];status:'running'|'partial'|'verified'|'blocked';created_at:string;review_round?:number;
}
const plain=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const editHash=(value:unknown)=>createHash('sha256').update(stableJson(JSON.parse(JSON.stringify(value)))).digest('hex');
function visualNode(node:Node){
 const {id,artboard_id,parent_id,kind,frame,rotation,z_index,visible,style}=node;
 const spans=node.metadata?.['outdeck.textSpans'] as {version?:number;runs?:Array<{underline?:boolean;strikethrough?:boolean}>}|undefined;
 const decorations=node.kind==='text'?node.text.runs.map((_,i)=>({underline:spans?.version===1&&spans.runs?.[i]?.underline===true,strikethrough:spans?.version===1&&spans.runs?.[i]?.strikethrough===true})):undefined;
 return {id,artboard_id,parent_id,kind,frame,rotation:rotation??0,z_index:z_index??0,visible:visible!==false,style,decorations,payload:node.kind==='text'?node.text:node.kind==='path'?node.path:node.kind==='image'?node.image:node.kind==='group'?{mask:node.mask,clip_content:node.clip_content}:null};
}
/** Only rendering data counts, including native text decorations. Bookkeeping does not. */
export function editBoardHash(document:DesignDocument,id:string){
 const board=document.artboards.find(b=>b.id===id),nodes=Object.values(document.nodes).filter(n=>n.artboard_id===id).sort((a,b)=>a.id<b.id?-1:1),fontIds=new Set(nodes.flatMap(n=>n.kind==='text'?n.text.runs.map(r=>r.font_id):[])),assetIds=new Set(nodes.flatMap(n=>n.kind==='image'?[n.image.asset_id]:[]));
 for(const font of fontIds){const f=document.fonts[font];if(f)assetIds.add(f.asset_id);}
 return editHash({board:board?{frame:board.frame,background:board.background,clip_content:board.clip_content}:null,nodes:nodes.map(visualNode),fonts:[...fontIds].sort().map(id=>document.fonts[id]),assets:[...assetIds].sort().map(id=>{const a=document.assets[id];return a?{id:a.id,uri:a.uri,sha256:a.metadata?.sha256}:null;})});
}
export function createEditContract(document:DesignDocument,id:string,request:string,boards:string[],scope:DesignEditContract['scope'],selection:string[],editable=Object.keys(document.nodes)):DesignEditContract{
 if(!boards.length||boards.some(id=>!document.artboards.some(b=>b.id===id)))throw new DesignError(422,'DESIGN_EDIT_TARGET','O pedido não possui páginas válidas no alcance autorizado.');
 const message=plain(request),add=/\b(?:adicione|adicionar|insira|inserir|inclua|incluir|coloque|colocar|mais|acrescente)\b/.test(message)&&/\b(?:vetor|vetores|svg|icones?|ilustrac|olhos?|palpebra|grafism|desenh)/.test(message);
 const textChange=/\b(?:reescrev|reescreva|resuma|resumir|traduza|traduzir|corrija|corrigir|substitua|troque|mude|altere|apague|remova|edite)\b/.test(message)&&/\b(?:texto|titulo|subtitulo|conteudo|palavras?|frase|mensagem|ortografia)\b/.test(message)||/\b(?:texto|tipografia)\b[\s\S]*\b(?:curvas|outlines|rasteriz|vetoriz)/.test(message);
  return{version:1,id,request,kind:add?'add_visuals':'edit',scope,selection_ids:[...selection],editable_node_ids:[...editable],preserve_text:add||!textChange,baseline:structuredClone(document),created_at:new Date().toISOString(),status:'running',targets:[...new Set(boards)].map(artboard_id=>({artboard_id,name:document.artboards.find(b=>b.id===artboard_id)!.name,status:'pending',touched:false,applied_node_ids:[]}))};
}
function textPreserved(contract:DesignEditContract,document:DesignDocument,id:string){
 if(!contract.preserve_text)return true;
 return Object.values(contract.baseline.nodes).filter(n=>n.artboard_id===id&&n.kind==='text').every(old=>{const current=document.nodes[old.id];return old.kind==='text'&&current?.kind==='text'&&old.text.runs.map(r=>r.text).join('')===current.text.runs.map(r=>r.text).join('')&&!(old.visible!==false&&current.visible===false);});
}
function visibleCandidate(document:DesignDocument,node:Node){
 if(!['path','ellipse','rect','image'].includes(node.kind)||node.visible===false||(node.style?.opacity??1)<=0)return false;
 let parent=node.parent_id;const visited=new Set<string>();while(parent){if(visited.has(parent))return false;visited.add(parent);const p=document.nodes[parent];if(!p||p.visible===false||(p.style?.opacity??1)<=0)return false;parent=p.parent_id;}
 const b=document.artboards.find(b=>b.id===node.artboard_id);if(!b)return false;const box=designNodeBounds(document,node);
 return Math.min(b.frame.w,box.x+box.w)-Math.max(0,box.x)>1&&Math.min(b.frame.h,box.y+box.h)-Math.max(0,box.y)>1;
}
export function recordEditCommit(contract:DesignEditContract,before:DesignDocument,after:DesignDocument,receipt:ApplyReceipt){
 for(const target of contract.targets){if(editBoardHash(before,target.artboard_id)===editBoardHash(after,target.artboard_id))continue;
  target.touched=true;target.evidence=undefined;target.verification_error=undefined;target.status='changed';target.reason=undefined;
  const ids=receipt.changed_nodes.filter(id=>after.nodes[id]?.artboard_id===target.artboard_id||before.nodes[id]?.artboard_id===target.artboard_id);target.applied_node_ids=[...new Set([...target.applied_node_ids,...ids])];
 }
}
export function evaluateEditContract(contract:DesignEditContract,document:DesignDocument){
 for(const target of contract.targets){
  const id=target.artboard_id,board=document.artboards.find(b=>b.id===id),hash=editBoardHash(document,id);
  if(!board){target.status='blocked';target.reason='A página alvo foi removida; não é possível comprovar a edição.';continue;}
  if(board.locked){target.status='blocked';target.reason='A página está bloqueada.';continue;}
  if(!target.touched||hash===editBoardHash(contract.baseline,id)){target.status='pending';target.reason='Nenhuma alteração visual deste pedido foi confirmada nesta página.';continue;}
  if(!textPreserved(contract,document,id)){target.status='rejected';target.reason='O texto existente mudou sem autorização; restaure o conteúdo antes de concluir.';continue;}
  if(contract.kind==='add_visuals'&&!target.applied_node_ids.some(key=>!contract.baseline.nodes[key]&&document.nodes[key]&&visibleCandidate(document,document.nodes[key]))){target.status='pending';target.reason='Falta um novo elemento visual potencialmente visível; registrar um recurso não basta.';continue;}
  if(target.verification_error?.after_hash===hash){target.status='uncertain';target.reason=target.verification_error.message;continue;}
  if(target.evidence?.after_hash===hash&&target.evidence.before_hash===editBoardHash(contract.baseline,id)){
   const {review,changed_pixels}=target.evidence;target.status=review.verdict==='pass'&&review.change_visible&&review.request_satisfied&&review.text_readable&&review.composition_ok&&changed_pixels>0?'verified':review.verdict==='uncertain'?'uncertain':'rejected';target.reason=target.status==='verified'?undefined:review.issues.join(' ')||review.summary;
  }else{target.status='changed';target.reason='Alteração salva; falta conferir a captura de imagem.';target.evidence=undefined;}
 }
 const verified=contract.targets.filter(t=>t.status==='verified').length;
 contract.status=verified===contract.targets.length?'verified':contract.targets.some(t=>t.status==='blocked')?'blocked':contract.targets.some(t=>t.touched)?'partial':'running';
 return{verified,total:contract.targets.length,complete:contract.status==='verified',remaining:contract.targets.filter(t=>t.status!=='verified')};
}
export function editContractSummary(contract:DesignEditContract){return{id:contract.id,kind:contract.kind,request:contract.request,scope:contract.scope,preserve_text:contract.preserve_text,status:contract.status,base_version:contract.baseline.version,verified:contract.targets.filter(t=>t.status==='verified').length,total:contract.targets.length,targets:contract.targets.map(({artboard_id,name,status,reason,evidence})=>({artboard_id,name,status,reason,preview:evidence?.preview,review:evidence?.review}))};}
export function publicEditTask(task:any){const contract=task?.context?.edit_contract;if(!contract?.baseline)return task;return{...task,context:{...task.context,edit_contract:editContractSummary(contract)}};}
/** Validate immutable scope and content before mutation, not after data loss. */
export function assertEditCandidate(contract:DesignEditContract,before:DesignDocument,after:DesignDocument){
 const allowed=new Set(contract.targets.map(t=>t.artboard_id));
 if(before.artboards.length!==after.artboards.length||before.artboards.some(b=>!after.artboards.some(next=>next.id===b.id)))throw new DesignError(422,'DESIGN_EDIT_SCOPE','Este contrato edita páginas existentes; não autoriza criar nem remover páginas.');
 for(const board of before.artboards)if(!allowed.has(board.id)&&editBoardHash(before,board.id)!==editBoardHash(after,board.id))throw new DesignError(422,'DESIGN_EDIT_SCOPE','A edição alcança uma página fora dos alvos do pedido.');
 for(const target of contract.targets)if(!textPreserved(contract,after,target.artboard_id))throw new DesignError(422,'DESIGN_EDIT_TEXT','A operação removeria ou alteraria texto que o pedido deve preservar.');
 if(contract.scope==='selection'){
  const selected=new Set(contract.selection_ids),descendant=(node:Node)=>{let n:Node|undefined=node;const seen=new Set<string>();while(n&&!seen.has(n.id)){if(selected.has(n.id))return true;seen.add(n.id);n=n.parent_id?before.nodes[n.parent_id]:undefined;}return false;};
  for(const [id,node]of Object.entries(before.nodes))if(!descendant(node)&&(!after.nodes[id]||editHash(visualNode(node))!==editHash(visualNode(after.nodes[id]))))throw new DesignError(422,'DESIGN_EDIT_SCOPE','A edição altera um objeto fora da seleção.');
 }
}
