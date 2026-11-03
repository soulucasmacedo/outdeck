const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID,createHash}=require('node:crypto');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{unzipSync}=require('fflate');
const {createDesignDelivery,readDesignArtifact,deliverySchema,deliveryFromMessage,designDeliveryIntent}=require('../dist/services/design-delivery.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const document={id:randomUUID(),version:7,title:'Test',artboards:[{id:'a'},{id:'b'}],nodes:{shape:{}},assets:{},fonts:{},datasets:{}};
const actor=randomUUID(),message=randomUUID(),options=format=>deliverySchema.parse({name:'export_design',format,all_artboards:true});
const render=async body=>{const data=Buffer.from(`verified ${body.format} ${body.artboard_ids?.join(',')}`),receipt=Buffer.from(JSON.stringify({source_document_id:document.id,source_version:7,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),content_type:'image/png',fidelity:'raster',warnings:[]})).toString('base64url');return{data,receipt};};
async function storage(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-delivery-'));const old=process.env.OUTDECK_STORAGE_ROOT;process.env.OUTDECK_STORAGE_ROOT=root;t.after(async()=>{if(old===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=old;await fs.rm(root,{recursive:true,force:true});});return root;}
test('batch delivery verifies native receipts and creates private versioned ZIP snapshots',async t=>{
 await storage(t);const artifact=await createDesignDelivery(document,actor,message,options('png'),['a','b'],'a',render);
 assert.equal(artifact.format,'zip');assert.equal(artifact.source_version,7);assert.ok(!('actor_id' in artifact));
 const saved=await readDesignArtifact(document.id,actor,artifact.id),files=unzipSync(saved.data);assert.equal(Object.keys(files).length,2);assert.equal(Buffer.from(files['outdeck-01.png']).toString(),'verified png a');
 await assert.rejects(readDesignArtifact(document.id,randomUUID(),artifact.id),e=>e.status===404);
 await assert.rejects(readDesignArtifact(randomUUID(),actor,artifact.id),e=>e.status===404);
 await assert.rejects(readDesignArtifact(document.id,actor,'../escape'),e=>e.status===404);
});
test('invalid receipts, unauthorized boards, corruption and expired links never deliver',async t=>{
 const root=await storage(t);
 await assert.rejects(createDesignDelivery(document,actor,message,options('pdf'),['outside'],'a',render),e=>e.code==='DESIGN_DELIVERY_INPUT');
 await assert.rejects(createDesignDelivery(document,actor,message,options('pdf'),['a','b'],'a',async body=>({...await render(body),receipt:'invalid'})),e=>e.code==='DESIGN_DELIVERY_RECEIPT');
 const artifact=await createDesignDelivery(document,actor,message,options('pdf'),['a','b'],'a',render);
 await fs.writeFile(path.join(root,'design-exports',artifact.id+'.data'),'corrupt');await assert.rejects(readDesignArtifact(document.id,actor,artifact.id),e=>e.code==='DESIGN_DELIVERY_INTEGRITY');
 const file=path.join(root,'design-exports',artifact.id+'.json'),manifest=JSON.parse(await fs.readFile(file));manifest.expires_at='2000-01-01';await fs.writeFile(file,JSON.stringify(manifest));await assert.rejects(readDesignArtifact(document.id,actor,artifact.id),e=>e.status===410);
});
test('explicit export commands execute without inference, mutation or a fabricated success',async t=>{
 await storage(t);const events=[],task={id:randomUUID(),status:'running',context:{}};
 const result=await runDesignAgentTurn({input:{message_id:message,message:'Exporte todas as páginas em PNG',artboard_id:'a'},principal:{id:actor,kind:'user',role:'member'},state:{document,canUndo:false,canRedo:false},task,emit:(event,value)=>events.push({event,value})},{exportDesign:render,checkpoint:async()=>{},mutate:async()=>{throw Error('must not mutate');},model:async()=>{throw Error('must not infer');}});
 assert.equal(result.status,'completed',result.reply);assert.match(result.reply,/ZIP pronto/);assert.equal(task.context.artifacts.length,1);assert.equal(events.filter(e=>e.event==='artifact').length,1);assert.equal(result.receipts.length,0);
 assert.equal(deliveryFromMessage('Baixe em JPG').format,'jpeg');assert.equal(designDeliveryIntent('não exporte ainda'),false);
 assert.equal(deliveryFromMessage('quero em PDF').format,'pdf');assert.equal(designDeliveryIntent('quero uma apresentação em PDF'),false);
 const exported=[];const multiple=await runDesignAgentTurn({input:{message_id:randomUUID(),message:'Exporte o slide 2 em PNG e PDF'},principal:{id:actor},state:{document},task,emit:()=>{}},{exportDesign:async body=>{exported.push(body);return render(body);},checkpoint:async()=>{},mutate:async()=>{throw Error();},model:async()=>{throw Error();}});
 assert.equal(multiple.status,'completed');assert.equal(exported.length,2);assert.ok(exported.every(body=>body.artboard_ids.length===1&&body.artboard_ids[0]==='b'),'An explicit page must constrain even multipage formats');
 const denied=await runDesignAgentTurn({input:{message_id:randomUUID(),message:'Exporte PDF',scope:'selection',selection_ids:['shape']},principal:{id:actor},state:{document},task,emit:()=>{}},{exportDesign:render,checkpoint:async()=>{},mutate:async()=>{throw Error();},model:async()=>{throw Error();}});assert.equal(denied.error_code,'DESIGN_DELIVERY_SELECTION');
});
test('download HTTP route requires authentication and isolates actors without database access',async t=>{
 await storage(t);const Fastify=require('fastify'),{designAgentRoutes}=require('../dist/routes/design-agent.js');
 const old=process.env.DESIGN_STUDIO_ENABLED;process.env.DESIGN_STUDIO_ENABLED='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_STUDIO_ENABLED;else process.env.DESIGN_STUDIO_ENABLED=old;});
 const artifact=await createDesignDelivery(document,actor,message,options('pdf'),['a','b'],'a',render),app=Fastify();
 app.addHook('preHandler',async request=>{const id=request.headers['x-test-actor'];if(id)request.principal={id,kind:'user',role:'member'};});await app.register(designAgentRoutes,{prefix:'/api/v1'});t.after(()=>app.close());
 const url=artifact.uri;assert.equal((await app.inject({url})).statusCode,401);assert.equal((await app.inject({url,headers:{'x-test-actor':randomUUID()}})).statusCode,404);
 const response=await app.inject({url,headers:{'x-test-actor':actor}});assert.equal(response.statusCode,200);assert.equal(response.headers['cache-control'],'private, no-store');assert.match(response.headers['content-disposition'],/outdeck-v7.pdf/);assert.equal(response.rawPayload.length,artifact.bytes);
});
