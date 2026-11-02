import type { CoreTransport } from './index.js';
import type { CoreResponse } from './types.js';
export type DesignWasmExports = {memory:WebAssembly.Memory;design_alloc:(length:number)=>number;design_free:(pointer:number,length:number)=>void;design_dispatch:(pointer:number,length:number)=>bigint};
/** Both native CLI and browser WASM run the same Rust dispatch function. */
export function createWasmTransport(exports:DesignWasmExports):CoreTransport {
  const encoder=new TextEncoder(),decoder=new TextDecoder();
  return async request=>{
    const bytes=encoder.encode(JSON.stringify(request));if(bytes.length>32*1024*1024)throw new Error('Design request exceeds32MiB');
    const ptr=exports.design_alloc(bytes.length);if(!ptr)throw new Error('Design core allocation failed');
    let out=0,len=0;
    try{
      new Uint8Array(exports.memory.buffer,ptr,bytes.length).set(bytes);
      const packed=exports.design_dispatch(ptr,bytes.length);out=Number(packed&0xffffffffn);len=Number(packed>>32n);
      if(!out||!len)throw new Error('Design core returned no response');
      return JSON.parse(decoder.decode(new Uint8Array(exports.memory.buffer,out,len))) as CoreResponse;
    }finally{if(out)exports.design_free(out,len);exports.design_free(ptr,bytes.length);}
  };
}
