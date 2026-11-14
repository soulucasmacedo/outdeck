const {test}=require('node:test'),assert=require('node:assert/strict');
const {designAgentModel}=require('../dist/services/design-agent-model.js');
test('reference composition restricts initial creation tools while ordinary creation and edits retain their contracts',async t=>{
 const keys=['WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','DESIGN_STUDIO_ACCEPTANCE'],saved=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch;
 Object.assign(process.env,{WORKERS_AI_GENERATION_ACCOUNT_ID:'local-test',WORKERS_AI_GENERATION_API_TOKEN:'local-test',DESIGN_STUDIO_ACCEPTANCE:'0'});
 t.after(()=>{global.fetch=original;for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];});
 let names=[];global.fetch=async(url,init)=>{names=JSON.parse(init.body).tools.map(t=>t.function.name);return new Response(JSON.stringify({choices:[{message:{content:'Direção pronta.'},finish_reason:'stop'}]}));};
 const run=context=>designAgentModel([{role:'user',content:JSON.stringify({text_edit_only:false,...context})}],'generation');
 await run({free_composition_required:true,creation_request:{count:2},reference_guided_creation:true,reference_ideas:[{anatomy:{regions:[{id:'title'}]}}]});assert.ok(names.includes('compose_reference_scene'));assert.ok(names.includes('compose_scene'));assert.ok(names.includes('use_image'));assert.ok(names.includes('remove_background'));assert.ok(!names.includes('apply_operations'));assert.ok(names.includes('search_fonts'));
 await run({free_composition_required:true,creation_request:{count:2},reference_guided_creation:false});assert.ok(names.includes('compose_scene'));assert.ok(!names.includes('compose_deck'));assert.ok(!names.includes('compose_reference_scene'));
 await run({free_composition_required:true});assert.ok(names.includes('apply_operations'));assert.ok(names.includes('edit_text'));
});
