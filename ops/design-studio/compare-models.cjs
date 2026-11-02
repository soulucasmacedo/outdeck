// Authorized acceptance only. Durable ceiling: four requests, never production DB.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const database=new URL(process.env.DATABASE_URL??'postgres://invalid/invalid').pathname;
if(database!=='/outdeck_design_test_stage'||process.env.DESIGN_STUDIO_ACCEPTANCE!=='1')throw Error('Isolated acceptance database required');
const directory='/app/storage/private/conversation-compare-20261102';fs.mkdirSync(directory,{recursive:true,mode:0o700});
process.env.DESIGN_AI_CAPTURE_DIR=directory;process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';
const ledgerPath=path.join(directory,'ledger.json'),ledger=fs.existsSync(ledgerPath)?JSON.parse(fs.readFileSync(ledgerPath)): {budget:4,used:0,candidates:{}};
if(ledger.budget!==4||ledger.used>4)throw Error('Unexpected acceptance budget');
const save=()=>fs.writeFileSync(ledgerPath,JSON.stringify(ledger,null,2),{mode:0o600});
const db=require('/app/api/dist/db/index.js');
const {createDesign,readDesign,mutateDesign}=require('/app/api/dist/services/design-documents.js');
const {runDesignAgentTurn}=require('/app/api/dist/services/design-agent.js');
const {designAgentModel}=require('/app/api/dist/services/design-agent-model.js');
const {resolveTextNode,composeSlide,newCompositionBoard}=require('/app/api/dist/services/design-composition.js');
const store=require('/app/api/dist/services/design-agent-store.js');
const brief='preciso criar uma apresentação moderna com a proposta de apresentar o outdeck';
const candidates=[['gpt-oss','@cf/openai/gpt-oss-120b'],['llama','@cf/meta/llama-3.3-70b-instruct-fp8-fast']];
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
async function execute(principal,candidate,model,kind,input){
 const record=candidate[kind]??={message_id:crypto.randomUUID()};save();
 input={...input,message_id:record.message_id};
 const begun=await store.beginDesignAgentTurn(candidate.document_id,principal,input);
 if(begun.replay)return;
 const started=Date.now();
 const outcome=await runDesignAgentTurn({input,principal,state:await readDesign(candidate.document_id),task:begun.task,history:begun.history,emit:()=>{}},{
  checkpoint:(task,receipts)=>store.checkpointDesignAgent(input.message_id,task,receipts),
  mutate:change=>mutateDesign(candidate.document_id,principal,change),
  model:async(messages,accountKind)=>{
   if(record.response)return record.response;
   if(record.attempted)throw Error('Previous request outcome unknown; do not spend twice');
   if(ledger.used>=ledger.budget)throw Error('Approved provider budget exhausted');
   if(accountKind!==kind)throw Error('Unexpected account routing');
   record.attempted=true;ledger.used++;save();
   const before=new Set(fs.readdirSync(directory));
   try{
    process.env.WORKERS_AI_MODEL=model;process.env.WORKERS_AI_GENERATION_MODEL=model;
    const response=await designAgentModel(messages,accountKind);record.response=response;
    const capture=fs.readdirSync(directory).filter(file=>!before.has(file)&&file.endsWith('.json')&&file!=='ledger.json').map(file=>JSON.parse(fs.readFileSync(path.join(directory,file)))).find(v=>v.kind===kind&&v.model===model);
    record.usage=capture?.usage;save();return response;
   }catch(error){record.provider_error=error.code??error.message;save();throw error;}
  },
 });
 await store.finishDesignAgentTurn(input.message_id,begun.task,outcome);
 record.status=outcome.status;record.reply=outcome.reply;record.error_code=outcome.error_code;record.tool_failure=begun.task.context.last_failure;record.elapsed_ms=Date.now()-started;save();
}
(async()=>{
 const row=(await db.query("SELECT id,email,name,role FROM users WHERE email='admin@design-stage.local' LIMIT 1")).rows[0];if(!row)throw Error('Stage admin missing');
 const principal={kind:'service',...row};
 for(const [key,model]of candidates){
  const candidate=ledger.candidates[key]??={model};save();
  if(!candidate.document_id){candidate.document_id=(await createDesign(principal,'Nova apresentação')).document.id;save();}
  await execute(principal,candidate,model,'generation',{message:brief});
  let state=await readDesign(candidate.document_id);
  candidate.generated_slides=state.document.artboards.length;
  candidate.layouts=[...new Set(state.document.artboards.map(b=>b.metadata.layout))];
  if(!state.document.artboards.length){
   // Still measure the edit when generation failed; label this fallback explicitly.
   candidate.edit_fixture='offline fallback; generation did not create a deck';
   const board=newCompositionBoard(state.document,0,{request_id:crypto.randomUUID(),width:1600,height:900},crypto.randomUUID());
   state=await mutateDesign(candidate.document_id,principal,{operation_id:crypto.randomUUID(),base_version:state.document.version,operations:composeSlide(state.document,board,{layout:'cover',title:'preciso criar uma apresentação moderna com a proposta de apresentar o outdeck',subtitle:'Apresente o OutDeck a novos clientes.',items:[{title:'Objetos editáveis',body:'Textos e formas continuam ajustáveis no editor.'},{title:'Diversos formatos',body:'Exporte o mesmo documento para apresentação e imagem.'}]},'citrus',0,1),summary:'Preparar fixture de edição'});
  }
  const board=state.document.artboards[0],heading=resolveTextNode(state.document,board.id,'title'),card=Object.values(state.document.nodes).find(n=>n.artboard_id===board.id&&n.kind==='rect'&&n.metadata.semantic_role==='card');
  if(!heading||!card){candidate.edit_skipped='Generation did not yield editable text and a card';save();continue;}
  if(!candidate.edit_prepared){
   state=await mutateDesign(candidate.document_id,principal,{operation_id:crypto.randomUUID(),base_version:state.document.version,operations:[{op:'node.update',id:heading.id,patch:{name:'Título editado manualmente'}},{op:'node.update',id:card.id,patch:{name:'Card selecionado'}}],summary:'Preparar seleção não textual e texto manual'});
   candidate.before_title=state.document.nodes[heading.id].text.runs.map(r=>r.text).join('');candidate.card_digest=digest(state.document.nodes[card.id]);candidate.edit_prepared=true;save();
  }
  const prepared=(await db.query("SELECT r.result->'document'->'nodes'->$2 AS node FROM design_receipts r JOIN design_history h ON h.operation_id=r.operation_id WHERE r.design_id=$1 AND h.actor_kind='user' AND h.summary LIKE 'Preparar sele%' ORDER BY h.seq DESC LIMIT 1",[candidate.document_id,card.id])).rows[0]?.node;
  if(prepared)candidate.card_digest=digest(prepared);
  await execute(principal,candidate,model,'chat',{message:'mude o titulo não faz sentido',selection_ids:[card.id],artboard_id:board.id});
  state=await readDesign(candidate.document_id);
  candidate.after_title=state.document.nodes[heading.id].text.runs.map(r=>r.text).join('');candidate.title_changed=candidate.before_title!==candidate.after_title;candidate.card_unchanged=candidate.card_digest===digest(state.document.nodes[card.id]);save();
 }
 const report={approved_budget:ledger.budget,provider_calls:ledger.used,candidates:Object.fromEntries(Object.entries(ledger.candidates).map(([key,c])=>[key,{model:c.model,document_id:c.document_id,generated_slides:c.generated_slides,layouts:c.layouts,generation:{status:c.generation?.status,elapsed_ms:c.generation?.elapsed_ms,usage:c.generation?.usage,error:c.generation?.provider_error,failure:c.generation?.tool_failure},edit:{status:c.chat?.status,title_changed:c.title_changed,card_unchanged:c.card_unchanged,before:c.before_title,after:c.after_title,elapsed_ms:c.chat?.elapsed_ms,usage:c.chat?.usage,error:c.chat?.provider_error,failure:c.chat?.tool_failure},fallback:c.edit_fixture,edit_skipped:c.edit_skipped}]))};
 fs.writeFileSync(path.join(directory,'report.json'),JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify(report));await db.closePool();
})().catch(async(error)=>{console.log(JSON.stringify({status:'failed',error:error.message,provider_calls:ledger.used}));await db.closePool();process.exitCode=1;});
