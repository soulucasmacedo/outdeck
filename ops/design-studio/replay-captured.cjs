// Acceptance-only replay of the already-paid proposal. Never contacts a model.
const fs=require('node:fs'),crypto=require('node:crypto');
(async()=>{
 if(process.env.DESIGN_STUDIO_ACCEPTANCE!=='1')throw Error('Acceptance only');
 const documentId=process.argv[2],messageId=process.argv[3];
 if(!/^[a-f0-9-]{36}$/.test(documentId)||!/^[a-f0-9-]{36}$/.test(messageId))throw Error('Invalid replay IDs');
 const folder='/app/storage/private/design-ai-capture';
 const entries=fs.readdirSync(folder).map(file=>JSON.parse(fs.readFileSync(`${folder}/${file}`)));
 const {readDesign,mutateDesign}=require('/app/api/dist/services/design-documents.js');
 const db=require('/app/api/dist/db/index.js');
 const state=await readDesign(documentId);
 const capture=entries.find(entry=>entry.kind==='generation'&&entry.tool_calls?.some(call=>{
   try{return JSON.parse(call.function.arguments).operations?.some(op=>state.document.nodes[op.id]);}catch{return false;}
 }));
 if(!capture)throw Error('No matching cached generation proposal');
 const tools=capture.tool_calls.map(call=>({name:call.function.name,...JSON.parse(call.function.arguments)}));
 if(tools.some(tool=>tool.name!=='apply_operations'))throw Error('Only cached native edit batches may be replayed');
 const row=(await db.query("SELECT id,email,name,role FROM users WHERE email='admin@design-stage.local' LIMIT 1")).rows[0];
 const principal={kind:'service',...row};
 const input={message_id:messageId,message:'continue'};
 const store=require('/app/api/dist/services/design-agent-store.js');
 const turn=await store.beginDesignAgentTurn(documentId,principal,input);
 if(turn.replay){console.log(JSON.stringify({status:'replayed',document_id:documentId,reply:turn.replay.reply}));await db.closePool();return;}
 const {runDesignAgentTurn}=require('/app/api/dist/services/design-agent.js');
 const outcome=await runDesignAgentTurn({input,principal,state,task:turn.task,history:turn.history,emit:()=>{}},{
   model:async()=>({reply:'',tools,done:true}),
   mutate:change=>mutateDesign(documentId,principal,change),
   checkpoint:(task,receipts)=>store.checkpointDesignAgent(messageId,task,receipts),
 });
 await store.finishDesignAgentTurn(messageId,turn.task,outcome);
 const final=await readDesign(documentId);
 console.log(JSON.stringify({status:outcome.status,document_id:documentId,version:final.document.version,committed:outcome.receipts.filter(r=>r.changed).map(r=>r.version),model_calls:0,source:'captured-provider-proposal'}));
 await db.closePool();if(outcome.status!=='completed')process.exitCode=1;
})().catch(()=>{console.log(JSON.stringify({status:'failed',error:'Cached proposal replay failed; inspect the private acceptance records.'}));process.exitCode=1;});
