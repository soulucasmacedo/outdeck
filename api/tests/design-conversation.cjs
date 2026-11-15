const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {selectConversationHistory,extendDesignBrief}=require('../dist/services/design-conversation.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');

test('conversation history retains recent complete turns and the original brief',()=>{
  const history=Array.from({length:20},(_,i)=>({message:`pedido ${i}`,reply:`resposta ${i}`})).reverse();
  const selected=selectConversationHistory(history);
  assert.equal(selected.length,20);assert.equal(selected[0].message,'pedido 0');assert.equal(selected.at(-1).message,'pedido 19');
  const limited=selectConversationHistory(history,70);
  assert.ok(limited.length<20);assert.equal(limited.at(-1).message,'pedido 19');
  const initial='Objetivo original da apresentação. '+'.'.repeat(9000);
  const source='novo pedido '.repeat(3000)+'decisão final';
  const brief=extendDesignBrief(initial,source);
  assert.equal(brief,initial+'\n'+source);assert.match(brief,/^Objetivo original/);assert.match(brief,/decisão final$/);
});

test('the agent can inspect objects beyond the initial scene summary',async()=>{
  const nodes=Object.fromEntries(Array.from({length:710},(_,i)=>[`node-${i}`,{id:`node-${i}`,kind:'rect',artboard_id:'board',frame:{x:i,y:0,w:10,h:10}}]));
  const document={id:randomUUID(),title:'Teste',version:0,artboards:[{id:'board',name:'Página',frame:{x:0,y:0,w:1600,h:900}}],nodes,fonts:{},assets:{},datasets:{}};
  const turn={input:{message_id:randomUUID(),message:'O que há nesta página?'},principal:{id:randomUUID(),kind:'user',role:'member'},state:{document,canUndo:false,canRedo:false},task:{id:randomUUID(),status:'running',context:{}},emit:()=>{}};
  let calls=0;
  const result=await runDesignAgentTurn(turn,{checkpoint:async()=>{},mutate:async()=>{throw Error('A read must not mutate');},model:async messages=>{
    calls++;
    if(calls===1){const context=JSON.parse(messages.at(-1).content);assert.equal(context.document.node_page.next_offset,700);return {reply:'',tools:[{name:'inspect_scene',offset:700,limit:20}],done:false};}
    const response=JSON.parse(messages.findLast(message=>message.role==='tool').content).result.document;
    assert.equal(response.node_page.total,710);assert.equal(response.nodes.length,10);assert.equal(response.nodes[0].id,'node-700');
    return {reply:'A página contém vários elementos.',tools:[],done:true};
  }});
  assert.equal(result.status,'completed');assert.equal(calls,2);
});

test('scene inspection cannot reveal another page outside the selected scope',async()=>{
 const document={id:randomUUID(),title:'Teste',version:0,artboards:['a','b'].map(id=>({id,name:id,frame:{x:0,y:0,w:1600,h:900}})),nodes:{private:{id:'private',kind:'rect',artboard_id:'b',frame:{x:0,y:0,w:10,h:10}}},fonts:{},assets:{},datasets:{}};
 const turn={input:{message_id:randomUUID(),message:'O que há nesta página?',scope:'page',artboard_id:'a'},principal:{id:randomUUID(),kind:'user',role:'member'},state:{document,canUndo:false,canRedo:false},task:{id:randomUUID(),status:'running',context:{}},emit:()=>{}};
 let calls=0;await runDesignAgentTurn(turn,{checkpoint:async()=>{},mutate:async()=>{throw Error('A read must not mutate');},model:async messages=>{
  calls++;if(calls===1)return {tools:[{name:'inspect_scene',artboard_id:'b'}],done:false};
  const result=JSON.parse(messages.findLast(m=>m.role==='tool').content).result;assert.equal(result.code,'DESIGN_TOOL_SCOPE');assert.equal(result.document,undefined);return {reply:'Posso analisar a página atual.',tools:[],done:true};
 }});assert.equal(calls,2);
});
