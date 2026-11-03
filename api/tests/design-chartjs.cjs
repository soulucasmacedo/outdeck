const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{mkdirSync,writeFileSync}=require('node:fs'),path=require('node:path');
const {designCore}=require('../dist/services/design-core.js');
const {renderChartJs,createChartJs,syntheticChartAuthorized}=require('../dist/services/design-chartjs.js');
test('Chart.js renders eight modern chart types deterministically with real fonts',async()=>{
 const document=(await designCore({action:'create',id:randomUUID()})).document;
 const output=path.resolve(__dirname,'../../tmp/chartjs-design-qa');mkdirSync(output,{recursive:true});
 for(const type of ['bar','line','pie','doughnut','radar','polarArea','scatter','bubble']){
  const spec={type,title:'Evolução da ideia',labels:['Contexto','Direção','Arte'],series:[{label:'Exemplo',values:[25,55,90],...(['scatter','bubble'].includes(type)?{points:[{x:1,y:25,r:8},{x:2,y:55,r:12},{x:3,y:90,r:16}]}:{})}],width:800,height:480};
  const result=await renderChartJs(document,spec,true);assert.deepEqual(result.bytes.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));assert.ok(result.bytes.length>2000);writeFileSync(path.join(output,type+'.png'),result.bytes);
  if(type==='bar')assert.deepEqual((await renderChartJs(document,spec,true)).bytes,result.bytes);
 }
});
test('Chart.js cannot fabricate business metrics or treat a negative as synthetic consent',async()=>{
 assert.equal(syntheticChartAuthorized('Não invente dados'),false);assert.equal(syntheticChartAuthorized('Invente valores apenas para exemplificar'),true);
 let applied=0;const context={document:()=>({nodes:{},datasets:{}}),message:'Apresente os nossos resultados',messageId:randomUUID(),allowedBoards:()=>[],apply:()=>{applied++;}};
 const spec={type:'bar',labels:['A','B'],series:[{label:'Vendas',values:[10,20]}]};
 await assert.rejects(createChartJs({spec,synthetic:true},context),e=>e.code==='DESIGN_CHART_CONSENT');
 await assert.rejects(createChartJs({spec},context),e=>e.code==='DESIGN_CHART_DATA');assert.equal(applied,0);
});
test('a chart registered before free composition remains discoverable and editable after insertion',async t=>{
 const fs=require('node:fs/promises'),os=require('node:os'),{compileScene}=require('../dist/services/design-scene.js'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-chart-edit-')),previous=process.env.OUTDECK_STORAGE_ROOT;
 assert.equal(path.dirname(directory),path.resolve(os.tmpdir()));process.env.OUTDECK_STORAGE_ROOT=directory;t.after(async()=>{if(previous===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=previous;await fs.rm(directory,{recursive:true,force:true});});
 let document=(await designCore({action:'create',id:randomUUID()})).document;
 const apply=async operations=>{const r=await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations});document=r.document;return {changed:r.receipt.changed,version:document.version};};
 const context={document:()=>document,message:'Use dados fictícios para exemplificar',messageId:randomUUID(),allowedBoards:()=>document.artboards.map(b=>b.id),apply};
 const registered=await createChartJs({synthetic:true,spec:{type:'bar',labels:['A','B'],series:[{label:'Etapas',values:[35,65]}],width:600,height:400}},context);
 const direction={concept:'A ideia ganha forma em dados editáveis.',typography:'Texto amplo e apoio legível.',imagery:'Formas próprias e gráfico.',rhythm:'Uma composição clara e dinâmica.',palette:{paper:'#FFFFFF',ink:'#112233',accent:'#7C3AED',muted:'#667788',card:'#EEEEEE',alternate:'#DDDDDD'}};
 const compiled=compileScene(document,{title:'Dados em movimento',direction,artboards:[{name:'Dados',width:800,height:600,background:'#FFFFFF',nodes:[{id:'chart',kind:'image',box:[40,80,700,450],asset_id:registered.asset_id}]}]},randomUUID(),randomUUID());await apply(compiled[0].operations);
 const node=Object.values(document.nodes).find(n=>n.kind==='image');assert.equal(node.metadata.chartjs_dataset_id,registered.dataset_id);assert.equal(node.metadata.chartjs_spec.type,'bar');const frame=structuredClone(node.frame);
 context.message='Troque o gráfico para rosca';await createChartJs({node_id:node.id,spec:{...node.metadata.chartjs_spec,type:'doughnut'}},context);assert.equal(document.nodes[node.id].metadata.chartjs_spec.type,'doughnut');assert.deepEqual(document.nodes[node.id].frame,frame);assert.equal(document.nodes[node.id].metadata.chartjs_dataset_id,registered.dataset_id);
});
