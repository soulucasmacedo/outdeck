import {randomUUID} from 'node:crypto';
import type {BlendMode,DesignDocument,Effect,Node,Operation} from '@outdeck/design-model';
import {DesignError} from './design-core.js';

export type MaskOptions={mode?:'alpha'|'luminance';invert?:boolean};
export type CreateMaskGroupInput=MaskOptions&{mask_node_id:string;content_node_ids:string[];group_id?:string;name?:string};
export type SetGroupMaskInput=MaskOptions&{group_id:string;mask_node_id:string};
export type BlendIfOptions={channel:'luminance'|'r'|'g'|'b';source:[number,number,number,number];backdrop:[number,number,number,number]};
export type CompositingInput={node_ids:string[];blend_mode?:BlendMode;opacity?:number;blend_if?:BlendIfOptions|null};
type Mask={node_id:string;mode?:'alpha'|'luminance';invert?:boolean};
type Group=Extract<Node,{kind:'group'}>;
function invalid(message:string,code='DESIGN_COMPOSITING_TARGET'):never{throw new DesignError(422,code,message);}
const parentId=(node:Node)=>node.parent_id??null;
const maskOf=(node:Node):Mask|null|undefined=>node.kind==='group'?node.mask:undefined;

/** These helpers only prepare operations. context.apply/core owns the atomic commit,
 * permission checks for manual edits, and complete inverse node snapshots for undo.
 * No helper changes a protection flag or mutates the supplied document. */
function targets(document:DesignDocument,ids:string[],allowed:string[]):Node[]{
  if(!ids.length||ids.length>101||new Set(ids).size!==ids.length)invalid('Escolha objetos existentes e únicos, sem repetir a máscara no conteúdo.');
  const nodes=ids.map(id=>document.nodes[id]);
  if(nodes.some((node,i)=>!node||node.id!==ids[i]))invalid('Um dos objetos não existe neste documento.');
  if(nodes.some(node=>!allowed.includes(node.artboard_id)))invalid('Um objeto está fora das pranchetas autorizadas.','DESIGN_TOOL_SCOPE');
  return nodes;
}

/** Validate every affected subtree and ancestor before preparing an operation.
 * Unchanged descendants retain their local transforms and protection flags. */
function checkTrees(document:DesignDocument,nodes:Node[],allowed:string[]):void{
  const children=new Map<string,Node[]>();
  for(const node of Object.values(document.nodes))if(node.parent_id){const list=children.get(node.parent_id)??[];list.push(node);children.set(node.parent_id,list);}
  const check=(node:Node)=>{
    if(!allowed.includes(node.artboard_id))invalid('A hierarquia alcança uma prancheta não autorizada.','DESIGN_TOOL_SCOPE');
    const board=document.artboards.find(board=>board.id===node.artboard_id);
    if(!board)invalid('O objeto referencia uma prancheta inexistente.');
    if(node.locked||board.locked)invalid('Esse objeto ou sua prancheta está bloqueado.','LOCKED');
    if(node.id!==document.nodes[node.id]?.id)invalid('A hierarquia contém identificadores inválidos.');
    if(node.kind==='group'&&node.mask){
      const mask=document.nodes[node.mask.node_id];
      if(!mask||mask.parent_id!==node.id||mask.artboard_id!==node.artboard_id)invalid('A máscara deve ser filha direta do seu grupo.','DESIGN_MASK_REFERENCE');
    }
  };
  for(const root of nodes){
    const ancestors=new Set<string>();let current:Node|undefined=root;
    while(current){
      if(ancestors.has(current.id)||ancestors.size>=256)invalid('A hierarquia contém um ciclo ou profundidade excessiva.','DESIGN_MASK_REFERENCE');
      ancestors.add(current.id);check(current);
      if(!current.parent_id)break;
      const parent:Node|undefined=document.nodes[current.parent_id];
      if(!parent||parent.kind!=='group'||parent.artboard_id!==current.artboard_id)invalid('O pai precisa ser um grupo da mesma prancheta.','DESIGN_MASK_REFERENCE');
      current=parent;
    }
    const visited=new Set<string>();
    const visit=(node:Node,depth:number)=>{
      if(visited.has(node.id)||depth>=256)invalid('A hierarquia contém um ciclo ou profundidade excessiva.','DESIGN_MASK_REFERENCE');
      visited.add(node.id);check(node);
      for(const child of children.get(node.id)??[]){
        if(node.kind!=='group'||child.artboard_id!==node.artboard_id)invalid('Um descendente não pertence ao grupo ou à prancheta.','DESIGN_MASK_REFERENCE');
        visit(child,depth+1);
      }
    };
    visit(root,0);
  }
}

function maskOptions(input:MaskOptions):Required<MaskOptions>{
  const mode=input.mode??'alpha',invert=input.invert??false;
  if(!['alpha','luminance'].includes(mode)||typeof invert!=='boolean')invalid('Use máscara alpha ou luminance e inversão booleana.','DESIGN_MASK_OPTIONS');
  return {mode,invert};
}

function groupTarget(document:DesignDocument,id:string,allowed:string[]):Group{
  const [node]=targets(document,[id],allowed);if(node.kind!=='group')invalid('Escolha um grupo existente.');
  checkTrees(document,[node],allowed);return node as Group;
}

/** Place existing siblings in an identity-transform group. Keeping a zero origin,
 * zero rotation and the same child frames preserves their world transforms,
 * including nested rotated groups. Existing content IDs and styles are retained.
 * Content layers must be consecutive: grouping interleaved external layers would
 * silently change their order. The consumed mask may occupy any sibling layer. */
export function createMaskGroup(document:DesignDocument,input:CreateMaskGroupInput,allowedArtboardIds:string[]){
  if(!Array.isArray(input.content_node_ids)||!input.content_node_ids.length||input.content_node_ids.length>100)invalid('Escolha de 1 a 100 objetos de conteúdo.');
  const [mask,...content]=targets(document,[input.mask_node_id,...input.content_node_ids],allowedArtboardIds);
  if(mask.kind==='legacy')invalid('Converta o objeto legado antes de usá-lo como máscara.');
  if(content.some(node=>node.artboard_id!==mask.artboard_id||parentId(node)!==parentId(mask)))invalid('Máscara e conteúdo precisam ser irmãos na mesma prancheta.','DESIGN_MASK_PARENT');
  checkTrees(document,[mask,...content],allowedArtboardIds);
  const roots=new Set([mask.id,...content.map(node=>node.id)]);
  for(const node of Object.values(document.nodes))if(maskOf(node)&&roots.has(maskOf(node)!.node_id))invalid('Um objeto escolhido já é a máscara de outro grupo. Remova esse vínculo antes de movê-lo.','DESIGN_MASK_REFERENCE');
  const group_id=input.group_id??`mask:${randomUUID()}`;
  if(typeof group_id!=='string'||!group_id||/[\s\u0000-\u001f\u007f]/.test(group_id)||group_id.length>160||document.nodes[group_id]||document.artboards.some(board=>board.id===group_id))invalid('O identificador do novo grupo precisa ser válido e único.');
  if(input.name!==undefined&&(typeof input.name!=='string'||input.name.length>160))invalid('O nome do grupo deve ter até 160 caracteres.');
  const zValues=content.map(node=>node.z_index??0),low=Math.min(...zValues),high=Math.max(...zValues);
  const interleaved=Object.values(document.nodes).some(node=>node.artboard_id===mask.artboard_id&&parentId(node)===parentId(mask)&&!roots.has(node.id)&&(node.z_index??0)>=low&&(node.z_index??0)<=high);
  if(interleaved)invalid('Agrupe camadas de conteúdo consecutivas, sem outras camadas intercaladas ou com a mesma ordem.','DESIGN_MASK_STACKING');
  const parent=mask.parent_id?document.nodes[mask.parent_id]:undefined;
  const board=document.artboards.find(board=>board.id===mask.artboard_id)!;
  const group:Node={id:group_id,kind:'group',name:input.name??'Grupo com máscara',artboard_id:mask.artboard_id,parent_id:parentId(mask),frame:{x:0,y:0,w:parent?.frame.w??board.frame.w,h:parent?.frame.h??board.frame.h},rotation:0,z_index:low,clip_content:false,mask:{node_id:mask.id,...maskOptions(input)}};
  const operations:Operation[]=[{op:'node.add',node:group},...[mask,...content].map((node):Operation=>({op:'node.update',id:node.id,patch:{parent_id:group_id}}))];
  return {operations,group_id,mask_node_id:mask.id,content_node_ids:content.map(node=>node.id)};
}

/** Select a direct child as an existing group's mask. Replacing the reference
 * releases the previous mask for ordinary rendering; neither node is deleted. */
export function setGroupMask(document:DesignDocument,input:SetGroupMaskInput,allowedArtboardIds:string[]){
  const [rawGroup,mask]=targets(document,[input.group_id,input.mask_node_id],allowedArtboardIds);
  if(rawGroup.kind!=='group'||mask.kind==='legacy'||mask.parent_id!==rawGroup.id||mask.artboard_id!==rawGroup.artboard_id)invalid('A máscara precisa ser um objeto nativo filho direto do grupo.','DESIGN_MASK_REFERENCE');
  checkTrees(document,[rawGroup],allowedArtboardIds);
  const options={mode:input.mode??rawGroup.mask?.mode,invert:input.invert??rawGroup.mask?.invert};
  const operations:Operation[]=[{op:'node.update',id:rawGroup.id,patch:{mask:{node_id:mask.id,...maskOptions(options)}}}];
  return {operations,group_id:rawGroup.id,mask_node_id:mask.id,content_node_ids:Object.values(document.nodes).filter(node=>node.parent_id===rawGroup.id&&node.id!==mask.id).map(node=>node.id)};
}

/** Removing a mask leaves the group, children, local transforms, styles and
 * visibility unchanged. The former mask renders normally again if it was visible.
 * Core receipt.undo restores the exact mask reference and prior node snapshots. */
export function removeGroupMask(document:DesignDocument,input:{group_id:string},allowedArtboardIds:string[]){
  const group=groupTarget(document,input.group_id,allowedArtboardIds);
  const operations:Operation[]=group.mask?[{op:'node.update',id:group.id,patch:{mask:null}}]:[];
  return {operations,group_id:group.id,mask_node_id:group.mask?.node_id??null};
}

function validateBlendIf(value:BlendIfOptions):Effect{
  if(!value||typeof value!=='object'||!['luminance','r','g','b'].includes(value.channel))invalid('Canal Blend If inválido.','DESIGN_BLEND_IF');
  for(const ramp of [value.source,value.backdrop])if(!Array.isArray(ramp)||ramp.length!==4||ramp.some((n,index)=>!Number.isFinite(n)||n<0||n>1||(index>0&&n<ramp[index-1])))invalid('As rampas Blend If precisam de quatro valores ordenados entre 0 e 1.','DESIGN_BLEND_IF');
  return {type:'blend_if',channel:value.channel,source:[...value.source],backdrop:[...value.backdrop]};
}

/** Change only requested compositing properties. A new Blend If replaces existing
 * Blend If effects in place; null removes them. Blur/shadow and every other style
 * property are preserved, including their ordering. */
export function applyCompositing(document:DesignDocument,input:CompositingInput,allowedArtboardIds:string[]){
  const nodes=targets(document,input.node_ids,allowedArtboardIds);checkTrees(document,nodes,allowedArtboardIds);
  if(input.blend_mode!==undefined&&!['normal','multiply','screen','overlay','darken','lighten','difference','exclusion'].includes(input.blend_mode))invalid('Modo de mesclagem inválido.','DESIGN_BLEND_MODE');
  if(input.opacity!==undefined&&(!Number.isFinite(input.opacity)||input.opacity<0||input.opacity>1))invalid('A opacidade precisa ficar entre 0 e 1.','DESIGN_OPACITY');
  if(input.blend_mode===undefined&&input.opacity===undefined&&input.blend_if===undefined)invalid('Informe modo de mesclagem, opacidade ou Blend If.');
  const blendIf=input.blend_if===undefined||input.blend_if===null?undefined:validateBlendIf(input.blend_if);
  const operations:Operation[]=nodes.map(node=>{
    const style={...structuredClone(node.style),...(input.blend_mode!==undefined?{blend_mode:input.blend_mode}:{}),...(input.opacity!==undefined?{opacity:input.opacity}:{})};
    if(input.blend_if!==undefined){
      const effects:Effect[]=[];let inserted=false;
      for(const effect of node.style?.effects??[]){
        if(effect.type!=='blend_if')effects.push(structuredClone(effect));
        else if(blendIf&&!inserted){effects.push(structuredClone(blendIf));inserted=true;}
      }
      if(blendIf&&!inserted)effects.push(structuredClone(blendIf));
      style.effects=effects;
    }
    return {op:'node.update',id:node.id,patch:{style}};
  });
  return {operations,node_ids:nodes.map(node=>node.id)};
}
