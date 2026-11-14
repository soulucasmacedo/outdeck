// Live acceptance for the design agent: real model calls, real Rust core and
// renderer, no database. Run inside the candidate image with
// DESIGN_STUDIO_ACCEPTANCE=1 and a durable DESIGN_AI_ACCEPTANCE_LEDGER so every
// provider attempt (including failures) is counted against the approved budget.
//
//   node live-agent-acceptance.cjs <scenario.json> <output-dir>
//
// scenario: {"name":"…","document":"blank"|"/path/document.json","target":"artboard id"?,
//            "turns":[{"message":"…"}|{"message_file":"/path.txt"}]}
// Output: result.json (statuses, failures, calls used) and one PNG per final page.
// Message content is read from files so private briefs never enter the repository.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {runDesignAgentTurn}=require('/app/api/dist/services/design-agent.js');
const {designCore,designBinary,runDesignProcess}=require('/app/api/dist/services/design-core.js');
const {createProposalPreviews}=require('/app/api/dist/services/design-proposal-preview.js');
const {loadDesignResources}=require('/app/api/dist/services/design-resources.js');

const [scenarioFile,outDir]=process.argv.slice(2);
const scenario=JSON.parse(fs.readFileSync(scenarioFile,'utf8'));
fs.mkdirSync(outDir,{recursive:true,mode:0o700});
const ledger=process.env.DESIGN_AI_ACCEPTANCE_LEDGER;
const used=()=>ledger&&fs.existsSync(ledger)?fs.readdirSync(ledger).filter(name=>name.startsWith('attempt-')).length:0;

async function blank(){
  let document=(await designCore({action:'create',id:randomUUID(),title:'Novo design'})).document;
  return (await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'board-1',name:'Página 1',frame:{x:0,y:0,w:1600,h:900},background:{type:'solid',color:[1,1,1,1]}}}]})).document;
}
async function renderPng(document,id,file){
  const board=document.artboards.find(b=>b.id===id),factor=Math.min(1,1280/Math.max(board.frame.w,board.frame.h));
  const width=Math.max(1,Math.round(board.frame.w*factor)),height=Math.max(1,Math.round(board.frame.h*factor));
  const assets=await loadDesignResources({...document,nodes:Object.fromEntries(Object.entries(document.nodes).filter(([,n])=>n.artboard_id===id))});
  const result=await runDesignProcess(designBinary('export'),{document,format:'png',artboard_ids:[id],width,height,assets},['--output',file],undefined,90000);
  return result.path===file;
}

(async()=>{
  let document=scenario.document==='blank'?await blank():JSON.parse(fs.readFileSync(scenario.document,'utf8'));
  let state={document,canUndo:true,canRedo:false};
  const task={id:randomUUID(),status:'running',context:{}};
  const principal={kind:'user',id:randomUUID(),email:'acceptance@example.invalid',name:'Acceptance',role:'member'};
  const turns=[],history=[];
  for(const turn of scenario.turns){
    const message=turn.message??fs.readFileSync(turn.message_file,'utf8').trim();
    const before=used(),started=Date.now(),activity=[];const message_id=randomUUID();
    let outcome;
    try{
      outcome=await runDesignAgentTurn({input:{message_id,message,artboard_id:turn.artboard_id??scenario.target,scope:turn.scope},principal,state,task,history,emit:(event,value)=>{if(event==='activity')activity.push(value.code?`${value.phase}:${value.code}`:value.phase);}},{
        core:designCore,checkpoint:async()=>{},
        previewProposal:(doc,boards,signal)=>createProposalPreviews(doc,principal.id,message_id,boards,signal),
        mutate:async input=>{const r=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:input.actor,operations:input.operations,editable_node_ids:input.editable_node_ids});state={document:r.document,receipt:r.receipt,canUndo:true,canRedo:false};return state;},
      });
    }catch(error){outcome={status:'thrown',reply:String(error?.message??error),error_code:error?.code};}
    history.push({message,reply:outcome.reply});
    turns.push({message:message.slice(0,80),status:outcome.status,error_code:outcome.error_code,last_failure:task.context.last_failure,calls:used()-before,seconds:Math.round((Date.now()-started)/1000),activity,
      proposal_pages:task.context.proposal?.status==='proposed'?task.context.proposal.slides.length:undefined,reply:outcome.reply.slice(0,700)});
    fs.writeFileSync(path.join(outDir,'result.json'),JSON.stringify({name:scenario.name,turns,ledger_used:used()},null,1));
    if(outcome.status==='failed'||outcome.status==='thrown')break;
  }
  const doc=state.document,pages=[];
  for(const [i,board] of doc.artboards.entries()){
    const file=path.join(outDir,`page-${String(i+1).padStart(2,'0')}.png`);
    try{await renderPng(doc,board.id,file);pages.push({name:board.name,file:path.basename(file),objects:Object.values(doc.nodes).filter(n=>n.artboard_id===board.id).length});}
    catch(error){pages.push({name:board.name,render_error:error.code??String(error.message)});}
  }
  fs.writeFileSync(path.join(outDir,'document.json'),JSON.stringify(doc));
  fs.writeFileSync(path.join(outDir,'result.json'),JSON.stringify({name:scenario.name,turns,pages,quality_review:task.context.quality_review,composition_review:task.context.composition_review?.issues?.map(issue=>issue.code),ledger_used:used()},null,1));
  console.log(JSON.stringify({name:scenario.name,turns:turns.map(t=>({status:t.status,error:t.error_code,failure:t.last_failure?.code,calls:t.calls,s:t.seconds,pages:t.proposal_pages})),pages:pages.length,ledger_used:used()}));
})().catch(error=>{console.error('HARNESS',error?.code,error?.message);process.exit(1);});
