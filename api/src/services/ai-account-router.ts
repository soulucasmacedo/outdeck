import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,writeFile,rename,unlink,lstat} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DesignError} from './design-core.js';

export type AiKind='chat'|'generation'|'vision';
export type AiProvider={url:string;token:string;model:string;workers:boolean;account?:string;label?:string;workspace?:string};
export type AiRejection='quota'|'rate_limit'|'busy'|'unavailable'|'access'|'request';
/** Existing local files use mixed-case aliases; reject ambiguous duplicates. */
export function aiEnv(name:string,env:NodeJS.ProcessEnv=process.env):string|undefined{
 const values=[...new Set(Object.entries(env).filter(([key])=>key.toUpperCase()===name.toUpperCase()).map(([,value])=>value?.trim()).filter((value):value is string=>Boolean(value)))];
 if(values.length>1)throw new DesignError(503,'DESIGN_AI_CONFIG',`Há valores conflitantes para ${name}.`);
 return values[0];
}
export function workerFailovers(kind:AiKind,primary:AiProvider,env:NodeJS.ProcessEnv=process.env):AiProvider[]{
 if(aiEnv('WORKERS_AI_FAILOVER_ENABLED',env)==='0')return[];
 const selected=aiEnv(`WORKERS_AI_${kind.toUpperCase()}_FALLBACK_ACCOUNTS`,env)??(kind==='vision'?undefined:aiEnv('WORKERS_AI_FALLBACK_ACCOUNTS',env));
 if(kind==='vision'&&!selected)return[]; // Image input/agreements require explicit account setup.
 const names=selected?selected.split(',').map(s=>s.trim().toUpperCase()).filter(Boolean):Object.keys(env).flatMap(key=>/^WORKERS_AI_([A-Z][A-Z0-9_]*)_ACCOUNT_ID$/i.exec(key)?.slice(1).map(s=>s.toUpperCase())??[]).filter(name=>!['GENERATION','VISION'].includes(name)).sort();
 const result:AiProvider[]=[];
 for(const name of [...new Set(names)]){
  if(!/^[A-Z][A-Z0-9_]{0,31}$/.test(name))throw new DesignError(503,'DESIGN_AI_CONFIG','Use aliases válidos na lista de contas alternativas.');
  const prefix=`WORKERS_AI_${name}_`,account=aiEnv(prefix+'ACCOUNT_ID',env),token=aiEnv(prefix+'API_TOKEN',env)??aiEnv(`TOKEN_${name}_WORKERAI`,env);
  if(!account||!token){if(selected)throw new DesignError(503,'DESIGN_AI_CONFIG',`A conta alternativa ${name} precisa de ACCOUNT_ID e API_TOKEN correspondentes.`);continue;}
  if(!/^[a-f\d]{32}$/i.test(account))throw new DesignError(503,'DESIGN_AI_CONFIG',`O identificador da conta ${name} é inválido.`);
  const model=aiEnv(prefix+kind.toUpperCase()+'_MODEL',env)??(kind==='vision'?undefined:aiEnv(prefix+'MODEL',env))??primary.model;
  if(!/^@cf\/[a-z\d._/-]+$/i.test(model))throw new DesignError(503,'DESIGN_AI_CONFIG',`O modelo da conta alternativa ${name} é inválido.`);
  if(kind==='vision'&&model==='@cf/meta/llama-3.2-11b-vision-instruct'&&aiEnv(prefix+'VISION_LICENSE_ACCEPTED',env)!=='1')throw new DesignError(503,'REFERENCE_AI_LICENSE',`Confirme o aceite do modelo visual na conta ${name} antes de habilitá-la.`);
  result.push({account,token,model,workers:true,label:name,url:kind==='vision'?`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`:`https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`});
 }
 return result;
}
export function aiProviderKey(provider:AiProvider){return createHash('sha256').update(provider.workers?`workers:${(provider.account??new URL(provider.url).pathname.split('/accounts/')[1]?.split('/')[0]??'').toLowerCase()}`:`external:${provider.url}:${provider.token}`).digest('hex');}
export function uniqueAiProviders(providers:AiProvider[]){const seen=new Set<string>();return providers.filter(p=>{const key=aiProviderKey(p);if(seen.has(key))return false;seen.add(key);return true;});}
export function classifyAiRejection(status:number,body:any):AiRejection|undefined{
 const errors=Array.isArray(body?.errors)?body.errors:body?.error?[body.error]:[],codes=new Set(errors.map((e:any)=>String(e?.code??''))),message=errors.map((e:any)=>String(e?.message??'')).join(' ').toLowerCase();
 // Authentication/agreements are never disguised as a quota fallback.
 if(status===401||status===403)return'access';
 if(codes.has('3036')||/\bquota\b|\bcota\b|daily free allocation|daily.*(?:limit|exhaust)/.test(message))return'quota';
 if(codes.has('3040')||/out of capacity|at capacity|model.*busy/.test(message))return'busy';
 if(status===429)return'rate_limit';
 if(status>=500)return'unavailable';
 if(status>=400)return'request';
}
const root=()=>resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','private','ai-routing');
const eventName=/^([a-f\d]{64})-(\d{13})-([a-f\d-]{36})\.json$/;
/** Immutable atomic events preserve the longest cooldown even across processes. */
async function cooldowns(now:number){
 const states=new Map<string,{until:number;reason:AiRejection}>();let names:string[];
 try{names=await readdir(root());}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return states;throw new DesignError(503,'DESIGN_AI_ROUTING_STORE','Não foi possível consultar a disponibilidade das contas.');}
 for(const name of names){if(!eventName.test(name))continue;const file=resolve(root(),name);
  try{const info=await lstat(file);if(info.isSymbolicLink()||!info.isFile()||info.size>2048)throw Error('Invalid state');const state=JSON.parse(await readFile(file,'utf8'));
   if(state.version!==1||typeof state.until!=='number'||!Number.isFinite(state.until)||!['quota','rate_limit','busy','unavailable'].includes(state.reason)||state.key!==eventName.exec(name)![1])throw Error('Invalid state');
   if(state.until<=now){await unlink(file).catch(()=>{});continue;}if((states.get(state.key)?.until??0)<state.until)states.set(state.key,state);
  }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw new DesignError(503,'DESIGN_AI_ROUTING_STORE','O registro de disponibilidade das contas precisa ser revisado.');}
 }
 return states;
}
export async function availableAiProviders(providers:AiProvider[],now=Date.now()){
 const unique=uniqueAiProviders(providers);if(providers.length<2&&aiEnv('WORKERS_AI_FAILOVER_ENABLED')!=='1')return unique;
 const states=await cooldowns(now),available=unique.filter(p=>!states.has(aiProviderKey(p)));if(available.length)return available;
 const quota=unique.some(p=>states.get(aiProviderKey(p))?.reason==='quota');
 throw new DesignError(quota?503:429,quota?'DESIGN_AI_QUOTA':'DESIGN_AI_RATE_LIMIT',quota?'As contas de IA configuradas estão com a cota indisponível. Seu pedido foi preservado para continuar quando uma delas estiver disponível.':'As contas de IA estão temporariamente ocupadas. Seu pedido foi preservado para continuar.');
}
export async function recordAiRejection(provider:AiProvider,reason:AiRejection,retryAfter:string|null,now=Date.now()){
 if(!['quota','rate_limit','busy','unavailable'].includes(reason))return;
 const seconds=retryAfter?.trim()?Number(retryAfter):NaN,header=Number.isFinite(seconds)?now+Math.max(1,seconds)*1000:Date.parse(retryAfter??'');
 const tomorrow=new Date(now);tomorrow.setUTCHours(24,1,0,0);
 const fallback=reason==='quota'?tomorrow.getTime():now+(reason==='rate_limit'?60000:30000);
 const until=Math.min(now+7*86400000,Math.max(now+1000,Number.isFinite(header)&&header>now?header:fallback)),key=aiProviderKey(provider),name=`${key}-${String(now).padStart(13,'0')}-${randomUUID()}.json`,temp=resolve(root(),'.'+name+'.tmp');
 try{await mkdir(root(),{recursive:true,mode:0o700});await writeFile(temp,JSON.stringify({version:1,key,until,reason}),{flag:'wx',mode:0o600});await rename(temp,resolve(root(),name));}
 catch{await unlink(temp).catch(()=>{});throw new DesignError(503,'DESIGN_AI_ROUTING_STORE','Não foi possível registrar a conta indisponível. Seu pedido foi preservado.');}
}
