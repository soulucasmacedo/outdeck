const assert=require('node:assert/strict');
const {test}=require('node:test');
const {mkdtemp,readdir,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {designAgentModel}=require('../dist/services/design-agent-model.js');
const {designFunctions}=require('../dist/services/design-agent-functions.js');
const {designReadOnlyExtensions}=require('../dist/services/design-tool-extensions.js');
test('provider transport uses native functions and accepts conversational text without inventing edits',async(t)=>{
 const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_CAPTURE_DIR','OUTDECK_STORAGE_ROOT'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch;
 const folder=await mkdtemp(path.join(tmpdir(),'outdeck-provider-'));assert.equal(path.dirname(folder),path.resolve(tmpdir()));
 t.after(async()=>{global.fetch=original;for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];await rm(folder,{recursive:true,force:true});});
 Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'chat',WORKERS_AI_API_TOKEN:'private-chat-test-token',WORKERS_AI_GENERATION_ACCOUNT_ID:'generation',WORKERS_AI_GENERATION_API_TOKEN:'private-generation-test-token',DESIGN_STUDIO_ACCEPTANCE:'1',OUTDECK_STORAGE_ROOT:folder,DESIGN_AI_CAPTURE_DIR:path.join(folder,'private')});
 let next,calls=0,expectedTools=designFunctions.filter(tool=>tool.function.name!=='plan_creation').length,expectedApproval=false,readonly=false;
 global.fetch=async(url,options)=>{
   calls++;const request=JSON.parse(options.body);
   assert.equal(request.tool_choice,'auto');assert.equal(request.tools.length,expectedTools);assert.equal(request.response_format,undefined);
   if(readonly){assert.ok(request.tools.every(tool=>['inspect_scene','search_images',...designReadOnlyExtensions].includes(tool.function.name)));assert.ok(!request.tools.some(tool=>tool.function.name==='edit_text'));}
   else{assert.ok(request.tools.some(tool=>tool.function.name==='edit_text'));if(expectedTools>1){const deck=request.tools.find(tool=>tool.function.name==='compose_deck');assert.ok(deck);assert.equal(deck.function.parameters.required.includes('direction'),expectedApproval);assert.ok(request.tools.some(tool=>tool.function.name==='apply_operations'));}}
   return new Response(JSON.stringify(next),{headers:{'content-type':'application/json'}});
 };
 next={choices:[{message:{content:'OutDeck transforma ideias em peças editáveis.',reasoning_content:'private reasoning'},finish_reason:'stop'}]};
 const chat=await designAgentModel([{role:'user',content:'Explique o OutDeck.'}],'chat');
 assert.equal(chat.reply,next.choices[0].message.content);assert.deepEqual(chat.tools,[]);assert.equal(chat.done,true);
 next={choices:[{message:{content:null,tool_calls:[{id:'call-1',type:'function',function:{name:'apply_operations',arguments:JSON.stringify({summary:'Round card',operations:[{op:'node.update',id:'card',patch:{style:{corner_radii:{tl:64,tr:64,br:64,bl:64}}}}]})}}]},finish_reason:'tool_calls'}]};
 const edit=await designAgentModel([{role:'user',content:'Round card'}],'generation');
 assert.equal(edit.tools[0].name,'apply_operations');assert.equal(edit.tools[0].operations[0].patch.style.corner_radii.tl,64);assert.equal(edit.done,true);
 next.choices[0].message.tool_calls=[{function:{name:'inspect_scene',arguments:'{}'}}];
 assert.equal((await designAgentModel([],'chat')).done,false,'Reads need their result before a later model step');
 next.choices[0].message.tool_calls=[{function:{name:'delete_server',arguments:'{}'}}];
 await assert.rejects(designAgentModel([],'generation'),e=>e.code==='DESIGN_TOOL_DENIED');
 next.choices[0].message.tool_calls=[{function:{name:'apply_operations',arguments:'{"operations":['}}];
 await assert.rejects(designAgentModel([],'generation'),e=>e.code==='DESIGN_TOOL_ARGUMENTS');
 readonly=true;expectedTools=designFunctions.filter(tool=>['inspect_scene','search_images',...designReadOnlyExtensions].includes(tool.function.name)).length;next={choices:[{message:{content:'A direção utiliza contraste e títulos curtos.'},finish_reason:'stop'}]};await designAgentModel([{role:'user',content:JSON.stringify({text_edit_only:false,discussion_only:true})}],'chat');
 readonly=false;expectedTools=designFunctions.filter(tool=>tool.function.name!=='plan_creation').length;expectedApproval=true;next.choices[0].message.tool_calls=[{function:{name:'inspect_scene',arguments:'{}'}}];
 await designAgentModel([{role:'user',content:JSON.stringify({text_edit_only:false,approval_required:true})}],'generation');
 expectedApproval=false;
 expectedTools=1;
 next.choices[0].message.tool_calls=[{function:{name:'edit_text',arguments:'{"role":"title","text":"Da ideia ao design em uma conversa"}'}}];
 const focused=await designAgentModel([{role:'user',content:JSON.stringify({text_edit_only:true})}],'chat');
 assert.equal(focused.tools[0].role,'title');
 expectedTools=designFunctions.filter(tool=>tool.function.name!=='plan_creation').length;
 next.choices[0].message.tool_calls=[{function:{name:'inspect_scene',arguments:'{"name":"apply_operations"}'}}];
 await assert.rejects(designAgentModel([],'generation'),e=>e.code==='DESIGN_TOOL_ARGUMENTS');
 next={choices:[{message:{content:'Texto sem estrutura '.repeat(1000)},finish_reason:'stop'}]};await assert.rejects(designAgentModel([],'generation'),e=>e.code==='DESIGN_AI_RESPONSE');
 next={choices:[{message:{content:'<think>private reasoning that must stay hidden'},finish_reason:'stop'}]};const hidden=await designAgentModel([],'chat');assert.equal(hidden.reply,'');assert.equal(hidden.tools.length,0);
 const files=await readdir(path.join(folder,'private'));assert.equal(files.length,calls);
 for(const file of files){const value=await readFile(path.join(folder,'private',file),'utf8');assert.ok(!value.includes('private-chat-test-token'));assert.ok(!value.includes('private-generation-test-token'));assert.ok(!value.includes('private reasoning'));assert.ok(!value.includes('reasoning_content'));}
});
