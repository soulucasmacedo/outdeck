export * from './types.js';
export * from './migrate.js';
export * from './wasm.js';
export * from './conversation-limits.js';
export * from './design-tools.js';
export * from './design-presets.js';
export * from './image-adjustments.js';
export * from './rich-text.js';
import type { CoreRequest, CoreResponse, DesignDocument } from './types.js';
/** Transport may be the native CLI or the WASM ABI. Semantics stay in Rust. */
export type CoreTransport = (request:CoreRequest)=>Promise<CoreResponse>;
export function designClient(transport:CoreTransport) {
  const call=async(request:CoreRequest)=>{const result=await transport(request);if(!result.ok)throw Object.assign(new Error(result.error.message),{code:result.error.code});return result;};
  return {request:call,create:(id:string,title='Untitled')=>call({action:'create',id,title}),validate:(document:DesignDocument)=>call({action:'validate',document}),resolve:(document:DesignDocument)=>call({action:'resolve',document}),apply:(input:Extract<CoreRequest,{action:'apply'}>)=>call(input)};
}
