/** Isolated browser acceptance: real Rust CLI + built WASM, mocked auth/HTTP/AI. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync,rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import {createRequire} from 'node:module';

const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=path.resolve(web,'../../..');
const binary=process.env.DESIGN_CORE_BIN??path.join(root,'design-core','target','debug',`design-core${process.platform==='win32'?'.exe':''}`);
const testExport=process.env.DESIGN_SMOKE_EXPORT==='1';
const testTexture=process.env.DESIGN_SMOKE_TEXTURE==='1';
const testText=process.env.DESIGN_SMOKE_TEXT==='1';
const testNative=process.env.DESIGN_SMOKE_NATIVE_TOOLS==='1';
process.env.DESIGN_CORE_BIN=binary;
const require=createRequire(import.meta.url);
const nativeTools=testNative?require(path.join(root,'api/dist/services/design-native-tools.js')):null;
const textSizing=testNative?require(path.join(root,'api/dist/services/design-text-sizing.js')):null;
const fontCatalog=testText?JSON.parse(readFileSync(path.join(root,'api/src/services/design-font-catalog.json'),'utf8')).families:[];
const exportBinary=process.env.DESIGN_EXPORT_BIN??path.join(root,'design-export','target','debug',`outdeck-export${process.platform==='win32'?'.exe':''}`);
assert.ok(existsSync(binary),'Build design-core before running the browser smoke test.');
if(testExport)assert.ok(existsSync(exportBinary),'Build design-export before enabling DESIGN_SMOKE_EXPORT=1.');
assert.ok(existsSync(path.join(web,'public/design/design_renderer_bg.wasm')),'Run node design-renderer/build.mjs before the browser smoke test.');
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright';
const {chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const executable=process.env.DESIGN_BROWSER_EXECUTABLE??(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined);
const output=path.resolve(process.env.DESIGN_SMOKE_OUTPUT??path.join(root,'tmp/design-browser-qa'));
mkdirSync(output,{recursive:true});
const nativeStorage=testNative?mkdtempSync(path.join(output,'native-assets-')):null;
if(nativeStorage)process.env.OUTDECK_STORAGE_ROOT=nativeStorage;
function core(request){
  const result=spawnSync(binary,[],{input:JSON.stringify(request),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
  if(result.error)throw result.error;
  const response=JSON.parse(result.stdout);if(!response.ok)throw Object.assign(Error(response.error.message),{code:response.error.code});return response;
}
const id=randomUUID(),tasks=[],uploads=new Map();
let resourceReads=0;
let document=core({action:'create',id,title:'Teste de aceitação do Design Studio'}).document;
document=core({action:'apply',document,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[
  {op:'artboard.add',artboard:{id:'artboard-1',name:'Apresentação 1',frame:{x:0,y:0,w:1600,h:900},background:{type:'solid',color:[.95,.93,.88,1]}}},
  {op:'asset.put',asset:{id:'asset:unused',kind:'image',uri:`/api/v1/media/assets/${randomUUID()}`,media_type:'image/png'}},
]}).document;
const applied=[],undone=[];
const receipts=new Map();let lostAcks=0;
const state=(receipt)=>({document,receipt,canUndo:applied.length>0,canRedo:undone.length>0});
function apply(operations,actor='user',transaction_id=randomUUID(),editable_node_ids=[]){
  const result=core({action:'apply',document,base_version:document.version,transaction_id,actor,operations,editable_node_ids});document=result.document;
  if(result.receipt.changed){applied.push({forward:operations,inverse:result.receipt.undo});undone.length=0;}
  return state(result.receipt);
}
let agentCommits=0,exportResult;
const exportRequests=[];
const api=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  let input={};
  try{
    const send=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(req.method==='POST'){
      const chunks=[];for await(const part of req)chunks.push(part);const body=Buffer.concat(chunks);
      if((testTexture||testNative)&&url.pathname==='/api/v1/media/uploads'){
        assert.deepEqual(body.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
        const assetId=testNative?(await require(path.join(root,'api/dist/services/design-assets.js')).saveDesignAsset(body,'png','image/png',{}, {width:body.readUInt32BE(16),height:body.readUInt32BE(20)})).id:randomUUID();uploads.set(assetId,body);
        return send({asset_id:assetId,storage_key:`assets/${assetId}.png`,source:'upload',alt_text:''},201);
      }
      input=JSON.parse(body.toString('utf8')||'{}');
    }
    if((testTexture||testNative)&&req.method==='GET'&&url.pathname.startsWith('/api/v1/media/assets/')){
      const key=url.pathname.split('/').pop();let asset=uploads.get(key);
      if(!asset&&testNative&&/^[a-f0-9-]{36}$/.test(key)){const file=path.join(nativeStorage,'assets',key+'.png');if(existsSync(file))asset=readFileSync(file);}
      if(asset){resourceReads++;res.writeHead(200,{'Content-Type':'image/png'});res.end(asset);return;}
    }
    if(url.pathname.endsWith('/overview'))return send({totals:{activeJobs:0,presentations:0,projects:0,completedJobs:0},recentJobs:[],recentPresentations:[]});
    if(url.pathname.endsWith('/studio/config'))return send({designStudioEnabled:true,families:[],fonts:[],media:{pexels:false}});
    if(testText&&url.pathname==='/api/v1/design/fonts')return send({families:fontCatalog.map(({id,family,category,variants})=>({id,family,category,variants:variants.map(({id,weight,style})=>({id,weight,style}))})),total_families:fontCatalog.length});
    if(testText&&/^\/api\/v1\/design\/fonts\/gf-[a-z0-9-]+\/(?:registration|file)$/.test(url.pathname)){
      const variantId=url.pathname.split('/').at(-2), family=fontCatalog.find(item=>item.variants.some(variant=>variant.id===variantId));
      assert.ok(family,'The selected font must belong to the real catalog');
      const variant=family.variants.find(item=>item.id===variantId);
      if(url.pathname.endsWith('/file')){const bytes=readFileSync(path.join(root,'api/assets/design-fonts',`${variantId}.ttf`));assert.equal(createHash('sha256').update(bytes).digest('hex'),variant.sha256);res.writeHead(200,{'Content-Type':'font/ttf'});res.end(bytes);return;}
      return send({font_id:`font:${variantId}`,operations:[{op:'asset.put',asset:{id:`asset:${variantId}`,kind:'font',uri:`/api/v1/design/fonts/${variantId}/file`,media_type:'font/ttf',metadata:{sha256:variant.sha256,source:variant.url,license_url:family.license_url}}},{op:'font.put',font:{id:`font:${variantId}`,family:family.family,asset_id:`asset:${variantId}`,weight:variant.weight,style:variant.style}}]});
    }
    if(/\/(?:projects|presentations)$/.test(url.pathname))return send({items:[],meta:{total:0,limit:24,offset:0}});
    if(url.pathname===`/api/v1/designs/${id}`)return send(state());
    if(testNative&&url.pathname===`/api/v1/designs/${id}/tools/plan`){assert.equal(input.base_version,document.version);return send({...await nativeTools.planNativeDesignTool(document,input.tool),base_version:document.version});}
    if(url.pathname===`/api/v1/designs/${id}/agent/tasks`)return send({tasks,messages:[]});
    if(testExport&&url.pathname===`/api/v1/designs/${id}/export`){
      assert.equal(input.source_version,document.version,'The UI must export the saved source version it displays.');
      assert.equal(input.format,'png');
      assert.deepEqual(input.artboard_ids,['artboard-1'],'Raster export must select the active artboard.');
      const snapshot=structuredClone(document),directory=mkdtempSync(path.join(output,'native-export-')),artifact=path.join(directory,'artifact.png');
      exportRequests.push(structuredClone(input));
      try{
        const {source_version,...options}=input;
        const assets=Object.fromEntries(Object.values(snapshot.assets).flatMap((asset)=>{
          const data=uploads.get(asset.uri.split('/').pop());return data?[[asset.id,data.toString('base64')]]:[];
        }));
        const native=spawnSync(exportBinary,['--output',artifact],{input:JSON.stringify({document:snapshot,...options,assets}),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
        if(native.error)throw native.error;
        const result=JSON.parse(native.stdout);
        assert.equal(result.ok,true,JSON.stringify(result.error));assert.equal(result.path,artifact);
        const data=readFileSync(artifact),receipt=result.receipt;
        assert.equal(receipt.source_version,snapshot.version);assert.equal(receipt.source_document_id,snapshot.id);
        assert.equal(receipt.content_type,'image/png');assert.equal(receipt.bytes,data.length);
        assert.equal(receipt.sha256,createHash('sha256').update(data).digest('hex'));
        exportResult={receipt,source_version,snapshot};
        res.writeHead(200,{'Content-Type':'image/png','Content-Length':data.length,'Content-Disposition':`attachment; filename="outdeck-v${snapshot.version}.png"`,'X-Outdeck-Source-Version':String(snapshot.version),'X-Outdeck-Export-Receipt':Buffer.from(JSON.stringify(receipt)).toString('base64url')});
        res.end(data);return;
      }finally{
        if(existsSync(artifact))unlinkSync(artifact);
        rmdirSync(directory);
      }
    }
    if(url.pathname===`/api/v1/designs/${id}/ops`){
      if(receipts.has(input.operation_id)){if(lostAcks){lostAcks--;req.socket.destroy();return;}return send(receipts.get(input.operation_id));}
      if(input.base_version!==document.version)return send({error:'DESIGN_VERSION_CONFLICT',message:'Version conflict'},409);
      if(testNative){const draft=core({action:'apply',document,base_version:document.version,transaction_id:input.operation_id,actor:'user',operations:input.operations}).document;input.operations.push(...await textSizing.planTextSizing(draft));}
      const result=apply(input.operations,'user',input.operation_id);receipts.set(input.operation_id,structuredClone(result));if(lostAcks){lostAcks--;req.socket.destroy();return;}return send(result);
    }
    if(url.pathname===`/api/v1/designs/${id}/undo`||url.pathname===`/api/v1/designs/${id}/redo`){
      if(input.base_version!==document.version)return send({error:'DESIGN_VERSION_CONFLICT',message:'Version conflict'},409);
      const undo=url.pathname.endsWith('/undo'),source=undo?applied:undone,destination=undo?undone:applied,item=source.pop();
      assert.ok(item,'History must exist');
      const result=core({action:'apply',document,base_version:document.version,transaction_id:input.operation_id,actor:'system',operations:undo?item.inverse:item.forward});
      document=result.document;
      if(undo)item.forward=result.receipt.undo;else item.inverse=result.receipt.undo;
      destination.push(item);return send(state(result.receipt));
    }
    if(url.pathname===`/api/v1/designs/${id}/agent/messages`){
      assert.ok(input.message_id);assert.ok(input.selection_ids?.length,'The active selection must reach the agent.');
      const nodeId=input.selection_ids[0],task={id:randomUUID(),status:'running',context:{brief:input.message}};
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','X-Accel-Buffering':'no'});
      const emit=(event,data)=>res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      emit('task',task);emit('activity',{phase:'applying',label:'Arredondando o card'});
      await delay(100);
      const first=apply([{op:'node.update',id:nodeId,patch:{style:{corner_radii:{tl:64,tr:64,br:64,bl:64}}}}],'agent',randomUUID(),[nodeId]);
      agentCommits++;emit('document',first);emit('activity',{phase:'committed',label:'Cantos ajustados',receipt:first.receipt});
      await delay(350);
      const second=apply([{op:'node.update',id:nodeId,patch:{style:{opacity:.7}}}],'agent',randomUUID(),[nodeId]);
      agentCommits++;emit('document',second);emit('activity',{phase:'committed',label:'Opacidade ajustada',receipt:second.receipt});
      task.status='completed';tasks.push(task);emit('message',{text:'Duas etapas confirmadas no documento.'});emit('task',task);emit('done',{task_id:task.id,status:'completed'});res.end();return;
    }
    return send({error:'MOCK_ENDPOINT_MISSING',message:url.pathname},404);
  }catch(error){console.error('Mock API:',error.message);if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'MOCK_FAILED',message:error.message}));}
});
await new Promise((resolve)=>api.listen(0,'127.0.0.1',resolve));
const apiOrigin=`http://127.0.0.1:${api.address().port}`;
const port=Number(process.env.DESIGN_SMOKE_PORT??5189),origin=`http://127.0.0.1:${port}`;
const vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:apiOrigin},stdio:['ignore','pipe','pipe']});
let viteOutput='';for(const stream of[vite.stdout,vite.stderr])stream.on('data',(data)=>{viteOutput+=data.toString();});
let browser,page;
async function eventually(predicate,message){for(let n=0;n<100;n++){if(await predicate())return;await delay(100);}throw Error(message);}
async function createShape(title){await page.getByTitle(title,{exact:true}).click();await page.getByLabel('Canvas de design',{exact:true}).click();}
try{
  await eventually(async()=>fetch(origin).then((r)=>r.ok).catch(()=>false),`Vite did not start: ${viteOutput}`);
  browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--disable-webgpu']});
  const context=await browser.newContext({viewport:{width:1600,height:1000},deviceScaleFactor:1});
  const token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'design-smoke-user'})).toString('base64url')}.synthetic`;
  const record={id:'design-smoke-user',email:'test@example.invalid',nome:'Design QA',collectionName:'users_copylot'};
  await context.addInitScript(({token,record})=>{
    localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));
    Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});
  },{token,record});
  await context.route('**/api/collections/**/auth-refresh',async(route)=>route.fulfill({json:{token,record}}));
  page=await context.newPage();const errors=[];
  page.on('pageerror',(error)=>errors.push(error.message));
  await page.goto(`${origin}/#/design/${id}`);
  await page.getByRole('button',{name:'Enquadrar',exact:true}).waitFor();
  await page.locator('.design-canvas-status').getByText(/CPU/).waitFor({timeout:60_000});
  assert.equal(await page.locator('.design-render-error').count(),0,'WASM renderer must initialize without an error');
  if(await page.getByRole('button',{name:'Minimizar agente',exact:true}).count())await page.getByRole('button',{name:'Minimizar agente',exact:true}).click();
  await createShape('Retângulo');
  await eventually(()=>Object.keys(document.nodes).length===1,'The shape was not committed');
  await page.getByLabel('Superior E',{exact:true}).fill('80');
  await page.getByLabel('Superior E',{exact:true}).press('Enter');
  const nodeId=Object.keys(document.nodes)[0];
  await eventually(()=>document.nodes[nodeId].style.corner_radii.tl===80,'Inspector radius was not committed');
  const beforeDrag=structuredClone(document.nodes[nodeId].frame);
  const selection=await page.locator('.design-selection-box').boundingBox();assert.ok(selection);
  await page.mouse.move(selection.x+selection.width*.5,selection.y+selection.height*.5);
  await page.mouse.down();await page.mouse.move(selection.x+selection.width*.5+45,selection.y+selection.height*.5+30,{steps:8});await page.mouse.up();
  await eventually(()=>document.nodes[nodeId].frame.x!==beforeDrag.x,'Canvas drag did not commit real geometry');
  const afterDrag=structuredClone(document.nodes[nodeId].frame);
  await page.getByRole('button',{name:'Desfazer',exact:true}).click();
  await eventually(()=>document.nodes[nodeId].frame.x===beforeDrag.x,'Undo did not restore geometry');
  await page.getByRole('button',{name:'Refazer',exact:true}).click();
  await eventually(()=>document.nodes[nodeId].frame.x===afterDrag.x,'Redo did not restore geometry');
  if(process.env.DESIGN_SMOKE_SNAPPING==='1'){
    const box=await page.locator('.design-selection-box').boundingBox();assert.ok(box);
    const scale=box.width/document.nodes[nodeId].frame.w;
    const delta=-document.nodes[nodeId].frame.x*scale+4;
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+delta,box.y+box.height/2,{steps:6});
    await page.locator('.design-snap-guide.x').waitFor();
    await page.mouse.up();
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.x)<.001,'Dragging near the board edge should snap to it');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.x-afterDrag.x)<.001,'Undo must restore the pre-snap position');
  }
  if(process.env.DESIGN_SMOKE_SHORTCUTS==='1'){
    await page.getByLabel('Canvas de design',{exact:true}).focus();
    await page.keyboard.press('ArrowRight');
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.x-afterDrag.x-1)<.001,'Arrow key should nudge the selection');
    await page.keyboard.press('Shift+ArrowDown');
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.y-afterDrag.y-10)<.001,'Shift arrow should move ten pixels');
    await eventually(()=>page.getByRole('button',{name:'Desfazer',exact:true}).isEnabled(),'Nudge should finish before invoking history');
    await page.keyboard.press('Control+z');
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.y-afterDrag.y)<.001,'Shortcut undo should revert the last nudge');
    await eventually(()=>page.getByRole('button',{name:'Desfazer',exact:true}).isEnabled(),'Undo should finish before the next history command');
    await page.keyboard.press('Control+z');
    await eventually(()=>Math.abs(document.nodes[nodeId].frame.x-afterDrag.x)<.001,'Shortcut undo should restore the earlier position');
    await page.getByLabel('Título do design',{exact:true}).focus();
    await page.keyboard.press('ArrowRight');await delay(200);
    assert.equal(document.nodes[nodeId].frame.x,afterDrag.x,'Text inputs must retain their keyboard behavior');
  }
  let vectorResult;
  if(process.env.DESIGN_SMOKE_VECTOR==='1'){
    const box=await page.locator('.design-selection-box').boundingBox();assert.ok(box);
    const frame=document.nodes[nodeId].frame,scale=box.width/frame.w;
    const origin={x:box.x-frame.x*scale,y:box.y-frame.y*scale};
    const point=(x,y)=>({x:origin.x+x*scale,y:origin.y+y*scale});
    const a=point(100,70),b=point(400,70),c=point(350,250);
    await page.getByRole('button',{name:'Caneta Bézier',exact:true}).click();
    await page.mouse.click(a.x,a.y);
    await page.mouse.move(b.x,b.y);await page.mouse.down();await page.mouse.move(b.x+20,b.y+12,{steps:4});await page.mouse.up();
    await page.mouse.click(c.x,c.y);
    await page.screenshot({path:path.join(output,'design-pen.png'),fullPage:true});
    await page.mouse.click(a.x,a.y);
    await eventually(()=>Object.values(document.nodes).some((n)=>n.kind==='path'),'Pen should commit a path');
    const pathNode=Object.values(document.nodes).find((n)=>n.kind==='path');
    assert.ok(pathNode.path.commands.some((cmd)=>cmd.op==='cubic'));assert.equal(pathNode.path.commands.at(-1).op,'close');
    await page.getByRole('button',{name:'Editar pontos',exact:true}).click();
    await page.screenshot({path:path.join(output,'design-points.png'),fullPage:true});
    const anchor=page.locator('circle[aria-label="Ponto 2"]'),anchorBox=await anchor.boundingBox();assert.ok(anchorBox);
    const before=JSON.stringify(document.nodes[pathNode.id].path);
    await page.mouse.move(anchorBox.x+anchorBox.width/2,anchorBox.y+anchorBox.height/2);await page.mouse.down();
    await page.mouse.move(anchorBox.x+anchorBox.width/2+16,anchorBox.y+anchorBox.height/2+8,{steps:4});await page.mouse.up();
    await eventually(()=>JSON.stringify(document.nodes[pathNode.id].path)!==before,'Dragging an anchor should commit an editable path');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>JSON.stringify(document.nodes[pathNode.id].path)===before,'Undo should restore the path');
    await anchor.focus();await page.keyboard.press('ArrowRight');
    await eventually(()=>JSON.stringify(document.nodes[pathNode.id].path)!==before,'Arrow keys should move a focused anchor');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>JSON.stringify(document.nodes[pathNode.id].path)===before,'Undo should restore the keyboard edit');
    await page.getByRole('button',{name:'Seleção',exact:true}).click();
    await createShape('Elipse');
    await eventually(()=>Object.values(document.nodes).some((n)=>n.kind==='ellipse'),'An ellipse should be inserted');
    const ellipse=Object.values(document.nodes).find((n)=>n.kind==='ellipse');
    await page.getByRole('button',{name:'Camadas',exact:true}).click();
    const rows=page.locator('.design-layer');
    await rows.filter({hasText:'Elipse'}).locator('button').first().click();
    await rows.filter({hasText:'Caminho Bézier'}).locator('button').first().click({modifiers:['Shift']});
    await page.getByLabel('Operações booleanas').selectOption('union');
    await eventually(()=>!document.nodes[ellipse.id]&&document.nodes[pathNode.id]?.kind==='path'&&document.nodes[pathNode.id].name.includes('união'),'Union should commit one editable result');
    const vectorFormats=[];
    if(testExport){
      for(const format of ['png','svg','pdf','pptx']){
        const directory=mkdtempSync(path.join(output,'vector-format-')),artifact=path.join(directory,`artifact.${format}`);
        try{
          const native=spawnSync(exportBinary,['--output',artifact],{input:JSON.stringify({document,format,artboard_ids:['artboard-1'],assets:{}}),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
          if(native.error)throw native.error;
          const result=JSON.parse(native.stdout);assert.equal(result.ok,true,JSON.stringify(result.error));
          const bytes=readFileSync(artifact);
          if(format==='png'){
            const pixels=await page.evaluate(async(base64)=>{const image=new Image();image.src=`data:image/png;base64,${base64}`;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return [Array.from(ctx.getImageData(5,5,1,1).data),Array.from(ctx.getImageData(250,100,1,1).data)];},bytes.toString('base64'));
            assert.notDeepEqual(pixels[0],pixels[1],'The exported PNG must contain the combined vector');
          }
          if(format==='svg')assert.match(bytes.toString('utf8'),/<path\b/);
          if(format==='pdf')assert.equal(bytes.subarray(0,4).toString(),'%PDF');
          if(format==='pptx')assert.equal(bytes.subarray(0,2).toString(),'PK');
          assert.equal(result.receipt.source_version,document.version);vectorFormats.push(format);
        }finally{if(existsSync(artifact))unlinkSync(artifact);rmdirSync(directory);}
      }
    }
    vectorResult={editable:true,formats:vectorFormats};
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!!document.nodes[ellipse.id],'Undo should restore both boolean operands');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!document.nodes[ellipse.id],'Undo should remove the ellipse');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!document.nodes[pathNode.id],'Undo should remove the drawn path');
    await rows.filter({hasText:'Retângulo'}).locator('button').first().click();
  }
  assert.equal(document.nodes[nodeId].user_edited,true,'History must preserve manual protection');
  const rendered=await page.getByLabel('Canvas de design',{exact:true}).evaluate((canvas)=>({width:canvas.width,height:canvas.height,png:canvas.toDataURL('image/png').length}));
  assert.ok(rendered.width>100&&rendered.height>100&&rendered.png>2000,'The actual Rust/WASM renderer must draw a bitmap');
  if(process.env.DESIGN_SMOKE_SKIP_AGENT!=='1'){
    if(await page.getByRole('button',{name:'Agente',exact:true}).count())await page.getByRole('button',{name:'Agente',exact:true}).click();
    await page.getByLabel('Mensagem para o agente',{exact:true}).fill('Arredonde o card e deixe a opacidade em 70%');
    await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
    await eventually(()=>agentCommits===2,'Both SSE batches must commit');
    await page.getByText('Duas etapas confirmadas no documento.',{exact:true}).waitFor();
    await eventually(async()=>Number(await page.getByLabel('Opacidade (%)',{exact:true}).inputValue())===70,'SSE document updates did not reach the inspector');
    assert.equal(document.nodes[nodeId].style.corner_radii.tl,64);
    await eventually(async()=> (await page.locator('.design-save-state').innerText()).trim().endsWith(String(document.version)),'The saved version indicator must follow the agent commits');
  }
  let exported;
  if(testExport){
    const sourceVersion=document.version;
    await page.getByRole('button',{name:'Exportar',exact:true}).click();
    const panel=page.locator('.design-export-panel');
    await panel.getByLabel('Formato',{exact:true}).selectOption('png');
    await panel.getByLabel('Escala',{exact:true}).selectOption('2');
    const downloadEvent=page.waitForEvent('download');
    await panel.getByRole('button',{name:'Baixar PNG',exact:true}).click();
    const download=await downloadEvent;
    assert.equal(await download.failure(),null);assert.ok(download.suggestedFilename().endsWith('.png'));
    const downloaded=path.join(output,'downloaded-design.png');await download.saveAs(downloaded);
    const bytes=readFileSync(downloaded);
    assert.deepEqual(bytes.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
    assert.equal(bytes.readUInt32BE(16),3200);assert.equal(bytes.readUInt32BE(20),1800);
    assert.equal(exportRequests.length,1);assert.equal(exportRequests[0].source_version,sourceVersion);
    assert.equal(exportResult.receipt.source_version,sourceVersion);assert.equal(document.version,sourceVersion,'Export must not mutate the design.');
    assert.equal(createHash('sha256').update(bytes).digest('hex'),exportResult.receipt.sha256);
    const frame=exportResult.snapshot.nodes[nodeId].frame;
    const image=await page.evaluate(async({base64,frame})=>{
      const image=new Image();image.src=`data:image/png;base64,${base64}`;await image.decode();
      const canvas=window.document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const context=canvas.getContext('2d');context.drawImage(image,0,0);
      const pixel=(x,y)=>Array.from(context.getImageData(Math.round(x),Math.round(y),1,1).data);
      return{width:image.naturalWidth,height:image.naturalHeight,background:pixel(5,5),center:pixel((frame.x+frame.w/2)*2,(frame.y+frame.h/2)*2),corner:pixel((frame.x+1)*2,(frame.y+1)*2)};
    },{base64:bytes.toString('base64'),frame});
    assert.equal(image.width,3200);assert.equal(image.height,1800);
    assert.notDeepEqual(image.center,image.background,'The exported PNG must contain the edited shape.');
    assert.deepEqual(image.corner,image.background,'Rounded corners must remain visible in the reopened PNG.');
    await panel.getByRole('status').getByText(`Exportado da versão ${sourceVersion}.`,{exact:true}).waitFor();
    assert.equal(await panel.getByRole('alert').count(),0);
    exported={format:'png',width:image.width,height:image.height,sourceVersion,sha256:exportResult.receipt.sha256,download:downloaded};
  }
  let textureResult;
  if(testTexture){
    await page.getByRole('button',{name:'Texturas',exact:true}).click();
    const panel=page.getByRole('region',{name:'Biblioteca de texturas'});
    await panel.getByRole('button',{name:/Poeira estelar/}).click();
    await panel.locator('label').filter({hasText:'Escala'}).locator('input').fill('150');
    await panel.locator('label').filter({hasText:'Opacidade'}).locator('input').fill('60');
    await panel.getByRole('button',{name:'Adicionar à prancheta'}).click();
    await eventually(()=>Object.values(document.nodes).some((node)=>node.metadata?.texture_id==='stardust'),'Texture layer was not committed');
    const texture=Object.values(document.nodes).find((node)=>node.metadata?.texture_id==='stardust');
    const asset=document.assets[texture.image.asset_id];
    assert.equal(texture.image.fit,'stretch');assert.equal(texture.style.opacity,.6);assert.equal(texture.metadata.texture_scale,1.5);
    assert.equal(asset.metadata.author,'Atle Mo');assert.equal(asset.metadata.license,'CC BY-SA 3.0');
    assert.equal(uploads.size,1);assert.equal(asset.width,1600);assert.equal(asset.height,900);
    await eventually(()=>resourceReads>0,'The canvas did not load the saved texture');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!document.nodes[texture.id]&&!document.assets[asset.id],'Undo must remove the texture and its asset');
    await page.getByRole('button',{name:'Refazer',exact:true}).click();
    await eventually(()=>!!document.nodes[texture.id]&&!!document.assets[asset.id],'Redo must restore the texture and its asset');
    if(testExport){
      const version=document.version;
      const exportPanel=page.locator('.design-export-panel');
      await exportPanel.getByLabel('Escala',{exact:true}).selectOption('1');
      const downloadEvent=page.waitForEvent('download',{timeout:120_000});
      await exportPanel.getByRole('button',{name:'Baixar PNG',exact:true}).click();
      const download=await downloadEvent;
      const texturedPath=path.join(output,'downloaded-texture.png');await download.saveAs(texturedPath);
      const before=readFileSync(exported.download),after=readFileSync(texturedPath);
      const changed=await page.evaluate(async({before,after})=>{
        async function pixels(data){
          const image=new Image();image.src=`data:image/png;base64,${data}`;await image.decode();
          const canvas=document.createElement('canvas');canvas.width=1600;canvas.height=900;
          const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,1600,900);return ctx.getImageData(0,0,1600,900);
        }
        const a=await pixels(before),b=await pixels(after);let changes=0;
        for(let y=5;y<a.height;y+=31)for(let x=5;x<a.width;x+=31){
          const i=(y*a.width+x)*4;if(a.data[i]!==b.data[i]||a.data[i+1]!==b.data[i+1]||a.data[i+2]!==b.data[i+2])changes++;
        }
        return changes;
      },{before:before.toString('base64'),after:after.toString('base64')});
      assert.ok(changed>20,`Texture must change exported pixels; got ${changed} samples`);
      assert.equal(exportResult.receipt.source_version,version);
      const formats=[];
      const resource=uploads.get(asset.uri.split('/').pop());
      for(const format of ['svg','pdf','pptx','outdeck']){
        const directory=mkdtempSync(path.join(output,'texture-format-')),artifact=path.join(directory,`artifact.${format}`);
        try{
          const request={document,format,assets:{[asset.id]:resource.toString('base64')}};
          const native=spawnSync(exportBinary,['--output',artifact],{input:JSON.stringify(request),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
          if(native.error)throw native.error;
          const result=JSON.parse(native.stdout);assert.equal(result.ok,true,JSON.stringify(result.error));
          const bytes=readFileSync(artifact);
          if(format==='svg')assert.match(bytes.toString('utf8'),/data:image\/png;base64,/);
          if(format==='pdf')assert.equal(bytes.subarray(0,4).toString(),'%PDF');
          if(format==='pptx')assert.equal(bytes.subarray(0,2).toString(),'PK');
          if(format==='outdeck')assert.equal(JSON.parse(bytes.toString('utf8')).nodes[texture.id].metadata.texture_id,'stardust');
          assert.equal(result.receipt.source_version,version);formats.push(format);
        }finally{if(existsSync(artifact))unlinkSync(artifact);rmdirSync(directory);}
      }
      textureResult={version,changedPixelSamples:changed,formats,download:texturedPath};
    }else textureResult={version:document.version};
    assert.equal(await page.locator('.design-render-error').count(),0,'The saved texture must render');
    await panel.getByLabel('Usar arquivo de textura').setInputFiles(path.join(web,'public/design-textures/tiny-grid.png'));
    await panel.getByRole('button',{name:'Adicionar à prancheta'}).click();
    await eventually(()=>Object.values(document.nodes).some((node)=>node.metadata?.texture_id?.startsWith('local-')),'Local texture was not committed');
    const local=Object.values(document.nodes).find((node)=>node.metadata?.texture_id?.startsWith('local-'));
    const localAsset=document.assets[local.image.asset_id];
    assert.equal(localAsset.metadata.source,'Arquivo local');assert.equal(localAsset.metadata.original_filename,'tiny-grid.png');
    assert.equal(localAsset.metadata.author,undefined,'Local uploads must not be assigned an invented author');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!document.nodes[local.id]&&!document.assets[localAsset.id],'Undo must remove the local texture');
    textureResult.localUpload=true;
    // A group cannot represent interleaved siblings without changing their visual stack.
    await createShape('Retângulo');
    await eventually(()=>Object.keys(document.nodes).length===3,'A third layer was not added');
    await page.getByRole('button',{name:'Camadas',exact:true}).click();
    const rows=page.locator('.design-layer');
    await rows.nth(0).locator('button').first().click();
    await rows.nth(2).locator('button').first().click({modifiers:['Shift']});
    const beforeGrouping=document.version;
    await page.getByTitle('Agrupar',{exact:true}).click();
    await page.getByRole('alert').getByText(/sem alterar a ordem visual/).waitFor();
    assert.equal(document.version,beforeGrouping,'Interleaved grouping must not change the document');
    await page.locator('.design-error button').click();
    await rows.nth(0).locator('button').first().click();
    await rows.nth(1).locator('button').first().click({modifiers:['Shift']});
    await page.getByTitle('Agrupar',{exact:true}).click();
    await eventually(()=>Object.values(document.nodes).some((node)=>node.kind==='group'),'Adjacent layers should group');
    await page.getByRole('button',{name:'Desagrupar',exact:true}).click();
    await eventually(()=>!Object.values(document.nodes).some((node)=>node.kind==='group'),'Adjacent layers should ungroup');
    textureResult.groupingGuard=true;
    const ordered=()=>Object.values(document.nodes).filter((node)=>!node.parent_id).sort((a,b)=>(a.z_index-b.z_index)||Buffer.compare(Buffer.from(a.id),Buffer.from(b.id)));
    if(process.env.DESIGN_SMOKE_SHORTCUTS==='1'){
      const original=structuredClone(document.nodes[nodeId].frame), top=ordered().at(-1).id;
      await rows.nth(0).locator('button').first().click();
      await rows.nth(2).locator('button').first().click({modifiers:['Shift']});
      await page.getByLabel('Alinhamento e distribuição').selectOption('right');
      await eventually(()=>Math.abs(document.nodes[nodeId].frame.x+document.nodes[nodeId].frame.w-document.nodes[top].frame.x-document.nodes[top].frame.w)<.001,'Selected rectangles should align to the right');
      await page.getByRole('button',{name:'Desfazer',exact:true}).click();
      await eventually(()=>Math.abs(document.nodes[nodeId].frame.x-original.x)<.001,'Undo should restore the alignment');
      textureResult.multiAlignment=true;
    }
    const bottom=ordered()[0].id;
    await rows.nth(2).locator('button').first().click();
    await page.getByRole('button',{name:'Trazer para frente',exact:true}).click();
    await eventually(()=>ordered().at(-1).id===bottom,'Layer should move to the front');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>ordered()[0].id===bottom,'Undo must restore the stacking order');
    textureResult.layerReorder=true;
    if(process.env.DESIGN_SMOKE_SKIP_LOCKED_HIT!=='1'){
      const topIds=ordered().slice(1).map((node)=>node.id);
      for(const topId of topIds){
        const target=document.nodes[topId];
        const row=rows.filter({hasText:target.name});
        // Identical rectangle names need the topmost matching row.
        await row.first().locator('button').nth(2).click();
        await eventually(()=>document.nodes[topId].locked===true,'Top layer should be locked');
      }
      await rows.nth(2).locator('button').first().click();
      const box=await page.locator('.design-selection-box').boundingBox();assert.ok(box);
      await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
      await eventually(async()=>await rows.nth(2).getAttribute('class').then((c)=>c?.includes('selected')),'Canvas must select through locked layers');
      textureResult.lockedHitTest=true;
    }
  }
  let textResult;
  if(testText){
    const previousIds=new Set(Object.keys(document.nodes));
    await page.getByTitle('Retângulo',{exact:true}).click();
    const canvasArea=await page.getByLabel('Canvas de design',{exact:true}).boundingBox();
    const start={x:canvasArea.x+canvasArea.width/2-60,y:canvasArea.y+canvasArea.height/2-60};
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.keyboard.down('Shift');
    await page.mouse.move(start.x+90,start.y+55,{steps:5});
    await page.locator('.design-shape-preview.rect').waitFor();
    await page.keyboard.up('Shift');await page.mouse.up();
    await eventually(()=>Object.keys(document.nodes).some(id=>!previousIds.has(id)),'Drawing on the canvas must create a shape');
    const square=Object.values(document.nodes).find(node=>!previousIds.has(node.id));
    assert.ok(Math.abs(square.frame.w-square.frame.h)<.01,'Shift must constrain the proportions while drawing');
    await page.getByRole('button',{name:'Desfazer',exact:true}).click();
    await eventually(()=>!document.nodes[square.id],'Undo must remove the drawn shape');
    await createShape('Texto');
    const editor=page.getByRole('textbox',{name:'Editar texto no canvas'});
    await editor.waitFor();
    await editor.fill('Olá\nsegunda linha');
    await editor.press('Control+Enter');
    await eventually(()=>Object.values(document.nodes).some(n=>n.kind==='text'&&n.text.runs.map(r=>r.text).join('')==='Olá\nsegunda linha'),'Multiline text was not saved');
    const textNode=Object.values(document.nodes).find(n=>n.kind==='text');
    await page.getByLabel('Categoria da fonte',{exact:true}).selectOption('handwriting');
    await page.getByLabel('Buscar fonte',{exact:true}).fill('Pacifico');
    await page.getByLabel('Família da fonte',{exact:true}).selectOption('pacifico');
    await eventually(()=>document.nodes[textNode.id].text.runs[0].font_id==='font:gf-pacifico-400-normal','A new curated family beyond the original catalog must register and apply');
    const fontPreview=page.getByLabel('Prévia da fonte Pacifico',{exact:true});
    await fontPreview.getByText('Olhar, espaço e expressão.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Estilo e peso da fonte',{exact:true}).locator('option').count(),1,'Do not simulate a nonexistent bold weight');
    await page.screenshot({path:path.join(output,'design-font-curation.png'),fullPage:true});
    await page.getByLabel('Categoria da fonte',{exact:true}).selectOption('sans');
    await page.getByLabel('Buscar fonte',{exact:true}).fill('Inter');
    await page.getByLabel('Família da fonte',{exact:true}).selectOption('inter');
    await eventually(()=>document.nodes[textNode.id].text.runs[0].font_id==='font:gf-inter-400-normal','The selected font was not registered and applied');
    await page.getByLabel('Estilo e peso da fonte',{exact:true}).selectOption('gf-inter-700-normal');
    await eventually(()=>document.nodes[textNode.id].text.runs[0].font_id==='font:gf-inter-700-normal','The selected font weight was not applied');
    const weighted=structuredClone(document.nodes[textNode.id]);
    apply([{op:'node.replace',node:{...weighted,text:{...weighted.text,runs:[{...weighted.text.runs[0],text:'Olá '},{text:'mundo 🌟',font_id:'font:manrope',font_size:36}]}}}]);
    await page.reload();
    await page.locator('.design-canvas-status').getByText(/CPU/).waitFor({timeout:60_000});
    await page.getByRole('button',{name:'Camadas',exact:true}).click();
    await page.locator('.design-layer').filter({hasText:'Texto'}).locator('button').first().click();
    const floating=page.getByRole('toolbar',{name:'Ações da seleção'});
    await floating.waitFor();
    const toolbarBox=await floating.boundingBox(),canvasBox=await page.locator('.design-canvas-shell').boundingBox();
    assert.ok(toolbarBox.x>=canvasBox.x&&toolbarBox.x+toolbarBox.width<=canvasBox.x+canvasBox.width,'The contextual toolbar must stay inside the canvas');
    await floating.getByRole('button',{name:'Editar texto',exact:true}).click();
    await editor.fill('Olá novo mundo 🌟');
    await editor.press('Control+Enter');
    await eventually(()=>document.nodes[textNode.id].text.runs.map(r=>r.text).join('')==='Olá novo mundo 🌟','Existing text was not saved');
    assert.equal(document.nodes[textNode.id].text.runs.at(-1).font_id,'font:manrope','Unchanged text must keep its own font');
    const selection=await page.locator('.design-selection-box').boundingBox();
    await page.mouse.dblclick(selection.x+selection.width/2,selection.y+selection.height/2);
    await editor.waitFor();await editor.fill('Esta alteração será cancelada');await editor.press('Escape');
    await editor.waitFor({state:'detached'});
    assert.equal(document.nodes[textNode.id].text.runs.map(r=>r.text).join(''),'Olá novo mundo 🌟','Escape must cancel text edits');
    if(testNative){
      await floating.getByRole('button',{name:'Editar texto',exact:true}).click();await editor.waitFor();
      await editor.evaluate(root=>{const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),start=walker.nextNode();const range=document.createRange();range.setStart(start,0);range.setEnd(start,3);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);});
      await page.getByRole('button',{name:'Sublinhar seleção',exact:true}).click();
      await page.getByRole('button',{name:'Concluir',exact:true}).click();
      await eventually(()=>document.nodes[textNode.id].metadata?.['outdeck.textSpans']?.runs[0].underline===true,'Selected decoration was not saved');
      assert.equal(document.nodes[textNode.id].text.runs.map(run=>run.text).join(''),'Olá novo mundo 🌟');
      assert.equal(document.nodes[textNode.id].metadata['outdeck.textSpans'].runs.at(-1).underline,false,'Unselected text must retain its style');
      await page.getByLabel('Tamanho da caixa de texto',{exact:true}).selectOption('auto_width');
      await eventually(()=>document.nodes[textNode.id].metadata?.['outdeck.textSizing']?.mode==='auto_width','Text box semantics were not saved');
      assert.equal(document.nodes[textNode.id].text.wrap,false);
      const versionBeforeLostAck=document.version;lostAcks=2;
      await page.getByLabel('Tamanho do texto (px)',{exact:true}).fill('39');await page.getByLabel('Tamanho do texto (px)',{exact:true}).press('Enter');
      await page.getByRole('button',{name:'Confirmar salvamento',exact:true}).waitFor();
      assert.equal(document.version,versionBeforeLostAck+1,'Lost acknowledgement must not duplicate the mutation');
      const backups=await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('outdeck.backup.v1:')).map(key=>JSON.parse(localStorage.getItem(key))));assert.equal(backups.length,1);assert.match(backups[0].checksum,/^[a-f0-9]{64}$/);
      await page.getByRole('button',{name:'Confirmar salvamento',exact:true}).click();
      await page.getByRole('button',{name:'Confirmar salvamento',exact:true}).waitFor({state:'detached'});
      assert.equal(document.version,versionBeforeLostAck+1,'Receipt replay must retain the version');
      await page.getByText('Componentes',{exact:true}).click();
      await page.getByRole('button',{name:'Definir como componente',exact:true}).click();
      await eventually(()=>!!document.nodes[textNode.id].metadata?.component_definition,'Master component was not created');
      await page.locator('.design-component-item').first().click();
      await eventually(()=>Object.values(document.nodes).some(node=>node.metadata?.component_master_id===textNode.id),'Component instance was not created');
      const instance=Object.values(document.nodes).find(node=>node.metadata?.component_master_id===textNode.id),instanceFrame=structuredClone(instance.frame);
      await page.getByText('Componentes',{exact:true}).click();
      await page.getByRole('button',{name:'Desvincular e preservar aparência',exact:true}).click();
      await eventually(()=>!document.nodes[instance.id].metadata?.component_master_id,'Component was not detached');assert.deepEqual(document.nodes[instance.id].frame,instanceFrame);
      await page.getByRole('button',{name:'Slide 1: Apresentação 1',exact:true}).click();
      await page.getByLabel('Formato de destino',{exact:true}).selectOption('story');
      const original=JSON.stringify(document.nodes);
      await page.getByRole('button',{name:'Duplicar em outro formato',exact:true}).click();
      await eventually(()=>document.artboards.length===2,'Magic Resize did not create the copy');
      assert.equal(document.artboards[1].frame.w,1080);assert.equal(document.artboards[1].frame.h,1920);
      await page.getByRole('button',{name:'Desfazer',exact:true}).click();
      await eventually(()=>document.artboards.length===1,'One undo must remove the copied page');assert.equal(JSON.stringify(document.nodes),original);
      await page.getByRole('button',{name:'Imagens',exact:true}).last().click();
      await page.locator('input[type="file"][accept="image/png,image/jpeg,image/webp"]:not([multiple])').setInputFiles(path.join(web,'public/design-textures/tiny-grid.png'));
      await eventually(()=>Object.values(document.nodes).some(node=>node.kind==='image'),'Image was not inserted');
      const image=Object.values(document.nodes).find(node=>node.kind==='image'),sourceId=image.image.asset_id,sourceKey=document.assets[sourceId].uri.split('/').pop().replace(/\.png$/,''),sourceBytes=uploads.get(sourceKey),versionBeforePreview=document.version;
      await page.getByRole('button',{name:'Ajustar imagem',exact:true}).click();
      let modal=page.getByRole('dialog',{name:'Ajustes de imagem'});
      await modal.getByRole('button',{name:'Aplicar ajustes',exact:true}).waitFor();
      await modal.getByRole('slider',{name:'Exposição (EV)',exact:true}).press('End');
      await eventually(async()=>await modal.getByRole('button',{name:'Aplicar ajustes',exact:true}).isEnabled(),'Image preview did not finish');
      assert.equal(document.version,versionBeforePreview,'Preview must not mutate the design');
      await modal.getByRole('button',{name:'Cancelar',exact:true}).click();assert.equal(document.nodes[image.id].image.asset_id,sourceId);
      await page.getByRole('button',{name:'Ajustar imagem',exact:true}).click();modal=page.getByRole('dialog',{name:'Ajustes de imagem'});
      await modal.getByRole('slider',{name:'Exposição (EV)',exact:true}).press('End');
      await eventually(async()=>await modal.getByRole('button',{name:'Aplicar ajustes',exact:true}).isEnabled(),'Image preview did not finish');
      await modal.getByRole('button',{name:'Aplicar ajustes',exact:true}).click();
      await eventually(()=>document.nodes[image.id].image.asset_id!==sourceId,'Adjusted image was not applied');
      assert.equal(document.nodes[image.id].metadata['outdeck.imageAdjustments'].source_asset_id,sourceId);
      assert.deepEqual(readFileSync(path.join(nativeStorage,'assets',sourceKey+'.png')),sourceBytes,'The original bytes must remain unchanged');
      await page.getByRole('button',{name:'Desfazer',exact:true}).click();await eventually(()=>document.nodes[image.id].image.asset_id===sourceId,'Undo must restore original pixels');
    }
    textResult={manualDrawing:true,multiline:true,catalog:true,weight:true,preservedRuns:true,cancel:true,floatingToolbar:true,...(testNative?{selectedDecoration:true,textSizing:true,magicResize:true,lostAcknowledgement:true,components:true}: {})};
  }
  await page.screenshot({path:path.join(output,'design-smoke.png'),fullPage:true});
  assert.deepEqual(errors,[],'No uncaught errors in the browser');
  console.log(JSON.stringify({status:'passed',renderer:'rust-wasm-cpu',nativeCore:true,inspector:true,drag:true,history:true,agentSSECommits:agentCommits,version:document.version,...(exported?{export:exported}:{}),...(textureResult?{texture:textureResult}:{}),...(vectorResult?{vector:vectorResult}:{}),...(textResult?{text:textResult}:{}),screenshot:path.join(output,'design-smoke.png')}));
}catch(error){
  if(page){
    await page.screenshot({path:path.join(output,'design-smoke-failure.png'),fullPage:true}).catch(()=>{});
    writeFileSync(path.join(output,'design-smoke-failure.txt'),await page.locator('body').innerText().catch(()=>''),'utf8');
  }
  throw error;
}finally{
  await browser?.close();vite.kill();await new Promise((resolve)=>api.close(resolve));if(nativeStorage){assert.equal(path.dirname(nativeStorage),output);rmSync(nativeStorage,{recursive:true});}
}
