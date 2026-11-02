import {spawnSync} from 'node:child_process';
import {mkdirSync,copyFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(fileURLToPath(import.meta.url));
const destination=path.resolve(root,'../pptx-studio/apps/web/public/design');
const run=(command,args)=>{const result=spawnSync(command,args,{cwd:root,stdio:'inherit',shell:false,env:process.env});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);};
const toolchain=process.env.DESIGN_RUST_TOOLCHAIN;
run('cargo',[...(toolchain?[`+${toolchain}`]:[]),'build','--locked','--release','--target','wasm32-unknown-unknown']);
mkdirSync(destination,{recursive:true});
run(process.env.WASM_BINDGEN_BIN??'wasm-bindgen',['--target','web','--out-dir',destination,'--out-name','design_renderer',path.join(root,'target/wasm32-unknown-unknown/release/design_renderer.wasm')]);
// The same core is also exposed independently for local validation/command transactions.
run('cargo',[...(toolchain?[`+${toolchain}`]:[]),'build','--locked','--release','--target','wasm32-unknown-unknown','--manifest-path',path.resolve(root,'../design-core/Cargo.toml')]);
copyFileSync(path.resolve(root,'../design-core/target/wasm32-unknown-unknown/release/design_core.wasm'),path.join(destination,'design_core.wasm'));
