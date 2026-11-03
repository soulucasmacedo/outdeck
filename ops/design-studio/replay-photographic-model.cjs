// Replays real tool proposals after compiler compatibility fixes. No new model
// response or manual scene edit. Input photos and pinned CPU weights are local.
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const fixture=require('../../api/tests/fixtures/design-photographic-model.json');
const {runDesignAgentTurn}=require('../../api/dist/services/design-agent.js'),{designCore,designBinary,runDesignProcess}=require('../../api/dist/services/design-core.js');
const {saveDesignAsset}=require('../../api/dist/services/design-assets.js'),{loadDesignResources}=require('../../api/dist/services/design-resources.js');
const {createProposalPreviews}=require('../../api/dist/services/design-proposal-preview.js'),{readDesignArtifact}=require('../../api/dist/services/design-delivery.js');
const output=path.resolve(process.argv[2]||'tmp/photographic-replay-'+Date.now()),input=path.resolve(process.argv[3]||'tmp/creative-real-production-round7/photos');
if(fs.existsSync(output))throw Error('Use a new output directory');fs.mkdirSync(output,{recursive:true});
Object.assign(process.env,{OUTDECK_STORAGE_ROOT:path.join(output,'storage'),DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:String(fixture.responses.length)});
global.fetch=async()=>{throw Error('This replay never uses the network');};
(async()=>{
 let state={document:(await designCore({action:'create',id:randomUUID(),title:'OutDeck'})).document,canUndo:false,canRedo:false},calls=0,imports=0;
 const task={id:randomUUID(),status:'running',context:{}},principal={id:randomUUID(),kind:'user',role:'member'},events=[];
 const run=message=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal,emit:(event,value)=>{events.push({event,value});if(event==='activity')console.log(value.label);}},{core:designCore,previewProposal:(doc,boards,signal)=>createProposalPreviews(doc,principal.id,randomUUID(),boards,signal),model:async()=>{const response=fixture.responses[calls++];if(!response)throw Error('No extra model response is permitted');return structuredClone(response);},media:async(method,route,body)=>{
  if(method==='GET'){const query=new URL(route,'https://local.invalid').searchParams.get('q'),result=fixture.searches.find(search=>search.query===query);if(!result)throw Error('Unexpected search');return structuredClone(result);}
  if(method!=='POST'||route!=='/api/v1/media/pexels/import')throw Error('Unexpected media route');
  const photo=fixture.photos.find(photo=>photo.id===body.photoId);if(!photo)throw Error('Unexpected import');imports++;
  const asset=await saveDesignAsset(fs.readFileSync(path.join(input,'pexels-'+photo.id+'.jpg')),'jpg','image/jpeg',{source:'pexels',source_id:String(photo.id),photographer:photo.photographer,photographer_url:photo.photographer_url,source_url:photo.pexels_url});
  return{asset_id:asset.id,storage_key:asset.id+'.jpg',alt_text:photo.alt,photographer:photo.photographer,photographer_url:photo.photographer_url,source_url:photo.pexels_url};
 },checkpoint:async()=>{},mutate:async request=>{const result=await designCore({action:'apply',document:state.document,base_version:request.base_version,transaction_id:request.operation_id,actor:'agent',editable_node_ids:request.editable_node_ids,operations:request.operations});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;}});
 const proposed=await run('Crie duas páginas de apresentação do OutDeck, ambas de 1600x1000 px: uma capa com fotografia recortada atravessando tipografia condensada e uma página de conteúdo editorial.');
 if(!task.context.proposal){
  const files=[];for(const[index,preview]of (task.context.creative_draft?.previews??[]).entries()){const artifact=await readDesignArtifact(state.document.id,principal.id,preview.artifact.id),file=path.join(output,'draft-'+(index+1)+'.png');fs.writeFileSync(file,artifact.data);files.push(file);}
  const report={authorship:fixture.authorship,fresh_generation:false,new_paid_ai_calls:0,recorded_generation_calls:fixture.recorded_generation_calls,replayed_responses:fixture.replayed_responses,manual_scene_edits:false,artistic_acceptance:false,status:'rejected_before_approval',failure:task.context.last_failure,native_objects:Object.keys(state.document.nodes).length,files,creative_draft:task.context.creative_draft};
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(output,'events.json'),JSON.stringify(events,null,2));
  if(report.failure?.code!=='DESIGN_COMPOSITION_MISMATCH')throw Error(JSON.stringify(report));console.log(JSON.stringify(report));return;
 }
 fs.writeFileSync(path.join(output,'proposal.json'),JSON.stringify(task.context.proposal,null,2));
 const before=calls;if((await run('aprovo')).status!=='completed'||calls!==before)throw Error('Approval must reuse the exact proposal');
 const assets=await loadDesignResources(state.document),files=[],receipts=[];
 for(const[index,board]of state.document.artboards.entries()){
  const file=path.join(output,'real-'+(index+1)+'.png'),result=await runDesignProcess(designBinary('export'),{document:state.document,format:'png',artboard_ids:[board.id],assets},['--output',file],undefined,180000);
  if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==result.receipt.sha256)throw Error('Receipt mismatch');files.push(file);receipts.push(result.receipt);
 }
 fs.writeFileSync(path.join(output,'document.outdeck'),JSON.stringify(state.document,null,2));fs.writeFileSync(path.join(output,'events.json'),JSON.stringify(events,null,2));
 const report={authorship:fixture.authorship,fresh_generation:false,new_paid_ai_calls:0,recorded_generation_calls:fixture.recorded_generation_calls,replayed_responses:fixture.replayed_responses,omitted_response:{number:3,reason:'Invalid provider protocol; no executable native tool call'},technical_normalizations:['Portuguese written page count','Optional null direction font treated as absent','typography + image means mixed','Exact declared resource aliases resolved to real assets'],manual_scene_edits:false,imports,photos:fixture.photos,files,receipts,native_objects:Object.keys(state.document.nodes).length,quality:task.context.quality_review,composition:task.context.composition_review,artistic_acceptance:false};
 fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({output,files,native_objects:report.native_objects,quality:report.quality,artistic_acceptance:false}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
