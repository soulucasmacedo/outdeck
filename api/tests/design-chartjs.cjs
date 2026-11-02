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
