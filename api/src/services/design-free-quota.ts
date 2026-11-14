import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DesignError} from './design-core.js';

function enabled(){return process.env.DESIGN_AI_FREE_QUOTA_PAUSE==='1';}
function stateFile(account:string){return resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','private','ai-free-quota',createHash('sha256').update(account.trim().toLowerCase()).digest('hex')+'.json');}
function quotaError(resetAt:number){
  const reset=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(resetAt);
  return new DesignError(503,'DESIGN_AI_QUOTA',`A franquia gratuita de IA acabou. Ela renova em ${reset} (horário de Brasília). Seu pedido e suas imagens foram preservados; você poderá continuar após a renovação.`);
}

/** A known exhausted account stays paused across tasks, tokens and restarts. */
export async function assertWorkersDailyQuota(account:string,now=Date.now()):Promise<void>{
  if(!enabled())return;
  let raw:string;
  try{raw=await readFile(stateFile(account),'utf8');}
  catch(error){
    if((error as NodeJS.ErrnoException).code==='ENOENT')return;
    throw new DesignError(503,'DESIGN_AI_QUOTA_STATE','Não foi possível consultar a pausa da franquia gratuita. Nenhuma chamada foi enviada.');
  }
  let resetAt:unknown;
  try{resetAt=JSON.parse(raw).resetAt;}catch{/* Invalid state must not silently enable new calls. */}
  if(typeof resetAt!=='number'||!Number.isFinite(resetAt))
    throw new DesignError(503,'DESIGN_AI_QUOTA_STATE','O registro da pausa da franquia gratuita precisa ser revisado. Nenhuma chamada foi enviada.');
  if(now<resetAt)throw quotaError(resetAt);
}

/** Only an explicit daily-allocation rejection proves a pause until 00:00 UTC. */
export async function recordWorkersDailyQuota(account:string,body:any,now=Date.now()):Promise<DesignError|undefined>{
  if(!enabled())return;
  const errors=Array.isArray(body?.errors)?body.errors:body?.error?[body.error]:[];
  if(!errors.some((error:any)=>String(error?.code)==='3036'||/daily free allocation|daily.*(?:quota|limit|exhaust)/i.test(String(error?.message??''))))return;
  const date=new Date(now),resetAt=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()+1);
  const file=stateFile(account),directory=resolve(file,'..'),temporary=resolve(directory,randomUUID()+'.tmp');
  try{
    await mkdir(directory,{recursive:true,mode:0o700});
    await writeFile(temporary,JSON.stringify({resetAt}),{flag:'wx',mode:0o600});
    await rename(temporary,file);
  }catch{
    throw new DesignError(503,'DESIGN_AI_QUOTA_STATE','A franquia gratuita acabou, mas não foi possível registrar sua pausa. Seu pedido foi preservado.');
  }
  return quotaError(resetAt);
}
