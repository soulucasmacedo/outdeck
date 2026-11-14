import type { DesignDocument } from '../../packages/design-model/src/types';
type Runtime = {DesignRenderer:{create(canvas:HTMLCanvasElement,forceCpu:boolean):Promise<Engine>};default:(input?:{module_or_path?:string})=>Promise<unknown>};
type Engine = {backend:string;fallback_reason?:string;set_document(document:string,resources:string):void;set_scene?(document:string):void;render(viewport:string):void;hit_test(x:number,y:number):string;free():void};
export type RenderViewport = {width:number;height:number;dpr?:number;x:number;y:number;scale:number};
export type DesignRenderer = {backend:'webgpu'|'cpu';fallbackReason:string|null;diagnostics:{assetErrors:string[];warnings:string[]};setDocument(document:DesignDocument,resources?:Record<string,string>):Promise<void>;render(viewport:RenderViewport):Promise<void>;hitTest(x:number,y:number):{nodeId:string;artboardId:string}|null;destroy():void};
let runtime:Promise<Runtime>|undefined;
/** Only visible nodes need their image/font bytes for the current render. */
export function visibleResourceIds(document:DesignDocument):Set<string>{
 const used=new Set<string>();
 for(const node of Object.values(document.nodes)){
  if(node.visible===false)continue;
  let parent=node.parent_id,visible=true;const seen=new Set<string>();
  while(parent){
   if(seen.has(parent)){visible=false;break;}
   seen.add(parent);const ancestor=document.nodes[parent];
   if(!ancestor||ancestor.visible===false){visible=false;break;}
   parent=ancestor.parent_id;
  }
  if(!visible)continue;
  if(node.kind==='image')used.add(node.image.asset_id);
  if(node.kind==='text')for(const run of node.text.runs){const asset=document.fonts[run.font_id]?.asset_id;if(asset)used.add(asset);}
 }
 return used;
}
/** The engine receives bytes, never credentials or remote URLs. No server round-trip for viewport rendering. */
export async function createDesignRenderer(canvas:HTMLCanvasElement,options:{forceCpu?:boolean;baseUrl?:string}={}):Promise<DesignRenderer>{
 const base=options.baseUrl??'/design/';
 runtime??=(async()=>{const url=new URL(`${base}design_renderer.js`,globalThis.location.href).href;const module=await import(/* @vite-ignore */url) as Runtime;await module.default({module_or_path:`${base}design_renderer_bg.wasm`});return module;})();
 let module:Runtime;try{module=await runtime;}catch(error){runtime=undefined;throw new Error(`Motor Rust indisponível. Execute o build do Design Studio. ${error instanceof Error?error.message:''}`);}
 const forceCpu=options.forceCpu===true||!globalThis.navigator||!('gpu' in navigator)||!navigator.gpu;
 const engine=await module.DesignRenderer.create(canvas,forceCpu);let alive=true;let previousResources:Record<string,string>|undefined;
 const diagnostics={assetErrors:[]as string[],warnings:[]as string[]};
 return {backend:engine.backend==='webgpu'?'webgpu':'cpu',fallbackReason:engine.fallback_reason??null,diagnostics,
  async setDocument(document,resources={}){if(!alive)throw new Error('Renderer destroyed');const used=visibleResourceIds(document);diagnostics.assetErrors=Object.values(document.assets).filter(a=>a.kind==='image'&&used.has(a.id)&&!resources[a.id]).map(a=>a.id);const keys=Object.keys(resources);const unchanged=previousResources&&keys.length===Object.keys(previousResources).length&&keys.every(key=>resources[key]===previousResources![key]);const scene=JSON.stringify(document);if(unchanged&&engine.set_scene)engine.set_scene(scene);else{engine.set_document(scene,JSON.stringify(resources));previousResources=resources;}},
  async render(viewport){if(!alive)return;const dpr=Math.max(1,Math.min(3,viewport.dpr??devicePixelRatio??1));const width=Math.max(1,Math.round(viewport.width*dpr)),height=Math.max(1,Math.round(viewport.height*dpr));engine.render(JSON.stringify({width,height,zoom:viewport.scale*dpr,pan_x:viewport.x,pan_y:viewport.y,max_pixels:16_777_216}));},
  hitTest(x,y){return alive?JSON.parse(engine.hit_test(x,y)):null;},destroy(){if(alive){alive=false;engine.free();}}
 };
}
