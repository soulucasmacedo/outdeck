const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const {runDesignAgentTurn}=require('../../api/dist/services/design-agent.js');
const {designCore,designBinary,runDesignProcess}=require('../../api/dist/services/design-core.js');
const {loadDesignResources}=require('../../api/dist/services/design-resources.js');
const {referenceSchema,referenceBrief}=require('../../api/dist/services/reference-contract.js');
const fixture=require('../../api/tests/fixtures/design-reference-model.json');
// Reproduce a recorded FINAL tool response. This does not generate new artwork
// and does not certify its visual quality. It never calls an inference provider.
const output=path.resolve(process.argv[2]||'tmp/creative-model-replay-'+Date.now());
if(fs.existsSync(output))throw Error('Choose a new output directory; existing artifacts are preserved.');
fs.mkdirSync(output,{recursive:true});
process.env.OUTDECK_STORAGE_ROOT=path.join(output,'storage');
process.env.DESIGN_FREE_COMPOSITION='1';process.env.DESIGN_ART_DIRECTION_APPROVAL='1';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';
global.fetch=async()=>{throw Error('Offline replay never permits network calls');};
(async()=>{
 let state={document:(await designCore({action:'create',id:randomUUID(),title:'Recorded model replay'})).document,canUndo:false,canRedo:false},replays=0;
 const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',role:'member',id:randomUUID()},events=[];
 const run=message=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal,emit:(event,value)=>events.push({event,value})},{core:designCore,model:async()=>{if(replays++)throw Error('Approval must reuse the saved scene');return structuredClone(fixture.answer);},references:async text=>[referenceBrief('manual-quality-target',1,referenceSchema.parse(fixture.reference),{text,width:1080,height:1350})],checkpoint:async()=>{},mutate:async input=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',operations:input.operations,editable_node_ids:input.editable_node_ids});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;}});
 const proposal=await run('Crie duas artes sobre o OutDeck seguindo as referencias: cartaz 1080x1350 px e capa editorial classica 1600x900 px.');
 if(task.context.proposal?.status!=='proposed')throw Error(JSON.stringify({reply:proposal.reply,failure:task.context.last_failure}));
 fs.writeFileSync(path.join(output,'approved-scene.json'),JSON.stringify(task.context.generation_plan.scene,null,2));
 const approved=await run('aprovo');if(approved.status!=='completed'||replays!==1)throw Error(approved.reply);
 const assets=await loadDesignResources(state.document),artifacts=[];
 for(const format of ['png','jpeg','webp','svg','pdf','pptx','outdeck']){
   const jobs=['png','jpeg','webp','svg'].includes(format)?state.document.artboards.map(board=>[board.id]):[state.document.artboards.map(board=>board.id)];
   for(const [index,artboard_ids]of jobs.entries()){
     const file=path.join(output,format+'-'+(index+1)+'.'+format),result=await runDesignProcess(designBinary('export'),{document:state.document,format,artboard_ids:format==='outdeck'?[]:artboard_ids,assets},['--output',file],undefined,90000),bytes=fs.readFileSync(file),sha256=createHash('sha256').update(bytes).digest('hex');
     if(result.receipt?.sha256!==sha256||result.receipt?.source_version!==state.document.version||result.receipt?.bytes!==bytes.length)throw Error('Invalid native receipt for '+format);
     artifacts.push({format,file,bytes:bytes.length,sha256,warnings:result.receipt.warnings});
   }
 }
 const report={source:fixture.provenance,new_ai_calls:0,model_responses_replayed:replays,manual_scene_edits:0,native_objects:Object.keys(state.document.nodes).length,artistic_acceptance:false,visual_limitation:'The editorial hero remains a simple symbol; this replay does not meet the requested illustration quality.',quality:task.context.quality_review,composition:task.context.composition_review,artifacts};
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(output,'events.json'),JSON.stringify(events,null,2));console.log(JSON.stringify({output,new_ai_calls:0,native_objects:report.native_objects,artifacts:artifacts.length,formats:7,artistic_acceptance:false}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
