import {createHash} from 'node:crypto';
import {readFile,realpath} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import type {Operation} from '@outdeck/design-model';
import catalog from './design-font-catalog.json';
import {DesignError} from './design-core.js';
export const googleFontFamilies=catalog.families;
const variants=new Map(catalog.families.flatMap(f=>f.variants.map(v=>[v.id,{...v,family:f.family,category:f.category,license_url:f.license_url,license_text:f.license_text}] as const)));
const cache=new Map<string,Buffer>();
export function searchDesignFonts(query='',category='',limit=20){
 const terms=query.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().split(/\s+/).filter(Boolean);
 return catalog.families.filter(f=>(!category||f.category===category)&&terms.every(q=>(f.family+' '+f.category).toLowerCase().includes(q))).slice(0,Math.max(1,Math.min(50,Math.trunc(limit)||20))).map(({id,family,category,variants})=>({id,family,category,variants:variants.map(({id,weight,style})=>({id,weight,style}))}));
}
export function designFontVariant(id:string){const value=variants.get(id);if(!value)throw new DesignError(404,'DESIGN_FONT_CATALOG','Escolha uma variante retornada pelo catálogo de fontes.');return value;}
export async function loadGoogleFontBytes(id:string,rootOverride?:string){
 const variant=designFontVariant(id);if(!rootOverride&&cache.has(id))return cache.get(id)!;
 const root=await realpath(rootOverride??process.env.DESIGN_GOOGLE_FONT_ROOT??resolve(__dirname,'../../assets/design-fonts'));
 const file=await realpath(resolve(root,id+'.ttf'));if(dirname(file)!==root)throw new DesignError(422,'DESIGN_FONT_PATH','Fonte fora do catálogo permitido.');
 const bytes=await readFile(file);if(bytes.length!==variant.bytes||createHash('sha256').update(bytes).digest('hex')!==variant.sha256)throw new DesignError(422,'DESIGN_FONT_INTEGRITY','A fonte não corresponde à versão verificada do catálogo.');
 if(!rootOverride)cache.set(id,bytes);return bytes;
}
export async function registerDesignFont(variantId:string):Promise<{font_id:string;message:string;operations:Operation[]}>{
 const variant=designFontVariant(variantId);await loadGoogleFontBytes(variantId);
 const assetId='asset:'+variantId,fontId='font:'+variantId;
 return {font_id:fontId,message:`Fonte ${variant.family} ${variant.weight}${variant.style==='italic'?' itálico':''} registrada para o design.`,operations:[{op:'asset.put',asset:{id:assetId,kind:'font',uri:`/api/v1/design/fonts/${variantId}/file`,media_type:'font/ttf',metadata:{sha256:variant.sha256,source:variant.url,license_url:variant.license_url}}},{op:'font.put',font:{id:fontId,family:variant.family,asset_id:assetId,weight:variant.weight,style:variant.style as 'normal'|'italic'}}]};
}
