import type {DesignDocument} from '@outdeck/design-model';
import {api,pb} from '../api';
import type {DesignState} from './types';
export type PendingSave={path:string;payload:Record<string,unknown>;document:DesignDocument};
const backupKey=(id:string)=>`outdeck.backup.v1:${String(pb.authStore.record?.id??'session')}:${id}`;
async function digest(text:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(value=>value.toString(16).padStart(2,'0')).join('');}
export async function backupDesign(save:PendingSave){
 const body=JSON.stringify({version:1,saved_at:new Date().toISOString(),...save}),checksum=await digest(body),key=backupKey(save.document.id);
 localStorage.setItem(key,JSON.stringify({body,checksum}));
 const stored=JSON.parse(localStorage.getItem(key)??'null');if(!stored||await digest(stored.body)!==stored.checksum)throw new Error('Não foi possível verificar a cópia local.');
}
export async function readDesignBackup(id:string):Promise<PendingSave|undefined>{
 const raw=localStorage.getItem(backupKey(id));if(!raw)return;
 const stored=JSON.parse(raw);if(await digest(stored.body)!==stored.checksum)throw new Error('A cópia local está incompleta.');
 const value=JSON.parse(stored.body);if(value.version!==1||value.document?.id!==id)throw new Error('Cópia local inválida.');return value;
}
export function clearDesignBackup(id:string){localStorage.removeItem(backupKey(id));}
export function uncertainSave(error:unknown){const status=(error as {status?:number})?.status;return !status||status>=500;}
export async function sendDesignSave(save:PendingSave):Promise<DesignState>{
 // One operation_id survives lost acknowledgements. The server receipt is the authority.
 try{return await api<DesignState>(save.path,{method:'POST',body:JSON.stringify(save.payload)});}
 catch(error){if(!uncertainSave(error))throw error;return api<DesignState>(save.path,{method:'POST',body:JSON.stringify(save.payload)});}
}
