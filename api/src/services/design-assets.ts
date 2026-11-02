import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import type {Asset} from '@outdeck/design-model';
import {DesignError} from './design-core.js';
/** Only validated callers choose the media type; content IDs make replay idempotent. */
export async function saveDesignAsset(bytes:Buffer,extension:'svg'|'png'|'jpg'|'webp',mime:string,metadata:Record<string,any>={},dimensions?:{width:number;height:number}):Promise<Asset>{
 if(!bytes.length||bytes.length>12*1024*1024)throw new DesignError(413,'DESIGN_ASSET_LIMIT','O recurso deve ter até 12 MB.');
 const digest=createHash('sha256').update(bytes).digest('hex'),b=Buffer.from(digest.slice(0,32),'hex');b[6]=(b[6]&15)|80;b[8]=(b[8]&63)|128;const h=b.toString('hex'),id=`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
 const root=resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','assets');await mkdir(root,{recursive:true});const file=resolve(root,id+'.'+extension);
 try{await writeFile(file,bytes,{flag:'wx',mode:0o600});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;const existing=await readFile(file);if(createHash('sha256').update(existing).digest('hex')!==digest)throw new DesignError(409,'DESIGN_ASSET_INTEGRITY','O identificador de conteúdo não corresponde ao arquivo.');}
 return {id,kind:'image',uri:`/api/v1/media/assets/${id}`,media_type:mime,...dimensions,metadata:{...metadata,sha256:digest}};
}
