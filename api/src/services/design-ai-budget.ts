import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {DesignError} from './design-core.js';

/** One persistent reservation per external attempt, shared by chat, generation and vision. */
export async function reserveAcceptanceCall(kind:'chat'|'generation'|'vision',model:string):Promise<void>{
  if(process.env.DESIGN_STUDIO_ACCEPTANCE!=='1'||process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS===undefined)return;
  const limit=Number(process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS),storage=resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','private'),directory=resolve(process.env.DESIGN_AI_ACCEPTANCE_LEDGER??'');
  if(!Number.isInteger(limit)||limit<1||limit>100||!directory.startsWith(storage+sep))throw new DesignError(503,'DESIGN_AI_BUDGET_CONFIG','O orçamento de homologação precisa de um limite de 1 a 100 e um diretório privado válido.');
  await mkdir(directory,{recursive:true,mode:0o700});
  for(let index=1;index<=limit;index++)try{
    await writeFile(resolve(directory,`attempt-${index}.json`),JSON.stringify({kind,model,at:new Date().toISOString()}),{flag:'wx',mode:0o600});return;
  }catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw new DesignError(503,'DESIGN_AI_BUDGET_STORE','Não foi possível reservar o orçamento privado da homologação.');}
  throw new DesignError(503,'DESIGN_AI_BUDGET_EXHAUSTED','O limite de requisições desta homologação foi atingido. Nenhuma nova chamada foi enviada.');
}
