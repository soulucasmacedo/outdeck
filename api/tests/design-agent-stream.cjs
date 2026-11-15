const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const Fastify=require('fastify'),store=require('../dist/services/design-agent-store.js'),documents=require('../dist/services/design-documents.js'),agent=require('../dist/services/design-agent.js');
const {designAgentRoutes}=require('../dist/routes/design-agent.js');
test('SSE completion waits for durable finalization; failed commits never stream success',async t=>{
 const saved={begin:store.beginDesignAgentTurn,finish:store.finishDesignAgentTurn,read:documents.readDesign,run:agent.runDesignAgentTurn,enabled:process.env.DESIGN_STUDIO_ENABLED};
 process.env.DESIGN_STUDIO_ENABLED='1';let fail=false,replay=false,finalizations=0,writes=[];
 const task={id:randomUUID(),status:'running',context:{}},id=randomUUID();
 store.beginDesignAgentTurn=async()=>({task:{...task},history:[],...(replay?{replay:{status:'completed',reply:'Previously saved',receipts:[]}}:{})});
 documents.readDesign=async()=>({document:{id,version:0},canUndo:false,canRedo:false});
 agent.runDesignAgentTurn=async turn=>{turn.emit('activity',{phase:'review',label:'Checking'});turn.emit('message',{text:'Verified every page'});turn.emit('task',{...task,status:'completed'});return{status:'completed',reply:'Verified every page',receipts:[]};};
 store.finishDesignAgentTurn=async()=>{finalizations++;assert.ok(!writes.join('').includes('Verified every page'),'Success must not precede its commit');assert.ok(!writes.join('').includes('"status":"completed"'));if(fail)throw Error('Concurrent final write failed');};
 const app=Fastify();app.decorateRequest('principal',null);app.addHook('onRequest',async(request,reply)=>{request.principal={kind:'user',id:randomUUID(),role:'member'};const write=reply.raw.write;reply.raw.write=function(...args){writes.push(String(args[0]));return write.apply(this,args);};});await app.register(designAgentRoutes);
 t.after(async()=>{await app.close();store.beginDesignAgentTurn=saved.begin;store.finishDesignAgentTurn=saved.finish;documents.readDesign=saved.read;agent.runDesignAgentTurn=saved.run;if(saved.enabled===undefined)delete process.env.DESIGN_STUDIO_ENABLED;else process.env.DESIGN_STUDIO_ENABLED=saved.enabled;});
 const send=()=>app.inject({method:'POST',url:`/designs/${id}/agent/messages`,payload:{message_id:randomUUID(),message:'Edit all pages'}});
 const success=await send();assert.match(success.body,/Verified every page/);assert.equal(finalizations,1);
 writes=[];fail=true;const rejected=await send();assert.doesNotMatch(rejected.body,/Verified every page/);assert.doesNotMatch(rejected.body,/"status":"completed"/);assert.match(rejected.body,/DESIGN_AGENT_PERSISTENCE/);assert.match(rejected.body,/"status":"failed"/);
 writes=[];replay=true;const cached=await send();assert.match(cached.body,/Previously saved/);assert.equal(finalizations,2,'Replay never finalizes or executes again');
});
