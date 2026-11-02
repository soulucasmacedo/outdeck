#!/usr/bin/env node
// Explicit acceptance adapter for the same Rust core compiled off-host.
const fs=require('node:fs'),path=require('node:path');
(async()=>{
 const wasm=fs.readFileSync(process.env.DESIGN_CORE_WASM||path.join(__dirname,'design_core.wasm'));
 const {instance}=await WebAssembly.instantiate(wasm,{}),e=instance.exports;
 const parts=[];let size=0;
 for await(const part of process.stdin){size+=part.length;if(size>32*1024*1024)throw Error('Input limit');parts.push(part);}
 const input=Buffer.concat(parts),pointer=e.design_alloc(input.length);if(!pointer)throw Error('Allocation failed');
 let output=0,length=0;
 try{
  new Uint8Array(e.memory.buffer,pointer,input.length).set(input);
  const packed=e.design_dispatch(pointer,input.length);output=Number(packed&0xffffffffn);length=Number(packed>>32n);
  if(!output||!length)throw Error('No response');
  const response=new TextDecoder().decode(new Uint8Array(e.memory.buffer,output,length));
  process.stdout.write(response+'\n');if(!JSON.parse(response).ok)process.exitCode=1;
 }finally{if(output)e.design_free(output,length);e.design_free(pointer,input.length);}
})().catch(()=>{process.stdout.write(JSON.stringify({ok:false,error:{code:'DESIGN_WASM_ADAPTER',message:'The acceptance core could not process this request.'}})+'\n');process.exitCode=1;});
