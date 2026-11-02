// A real isolated backend and real providers; at most one turn per account.
// Credentials stay in memory. Durable IDs prevent retries from spending twice.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
const root=process.cwd(), output=resolve(root,'tmp/design-live-acceptance');mkdirSync(output,{recursive:true});
const ssh='C:/Windows/System32/OpenSSH/ssh.exe';
const token=execFileSync(ssh,['-o','BatchMode=yes','vps',`docker exec outdeck-design-api-stage node -e 'process.stdout.write(process.env.OUTDECK_API_TOKEN)'`],{encoding:'utf8',windowsHide:true}).trim();
assert.ok(token.length>30,'Isolated service token missing');
const origin='http://127.0.0.1:18097';
const tunnel=spawn(ssh,['-N','-L','127.0.0.1:18097:127.0.0.1:8097','-o','ExitOnForwardFailure=yes','-o','BatchMode=yes','vps'],{windowsHide:true,stdio:'ignore'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const round=process.env.DESIGN_ACCEPTANCE_ROUND??'initial';assert.match(round,/^[a-z0-9_-]+$/);
const ledgerPath=join(output,`ledger-${round}.json`);
const ledger=existsSync(ledgerPath)?JSON.parse(readFileSync(ledgerPath,'utf8')):{};
const providerTurnsThisRun={generation:0,chat:0};
const save=()=>writeFileSync(ledgerPath,JSON.stringify(ledger,null,2));
async function request(path,body,authorize=true){
 const response=await fetch(`${origin}/api/v1${path}`,{method:body?'POST':'GET',headers:{...(authorize?{authorization:`Bearer ${token}`} : {}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(180000)});
 return response;
}
async function json(path,body){const response=await request(path,body);const value=await response.json();assert.ok(response.ok,`${path}: ${response.status} ${value.error??''}`);return value;}
async function modelTurn(kind,message){
 if(!ledger[kind]){const state=await json('/designs',{title:`Design acceptance - ${kind}`});ledger[kind]={document_id:state.document.id,message_id:randomUUID(),message};save();}
 const record=ledger[kind];
 if(record.finished)return record;
 record.attempted=true;save();
 providerTurnsThisRun[kind]++;
 const response=await request(`/designs/${record.document_id}/agent/messages`,{message_id:record.message_id,message:record.message});
 assert.ok(response.ok,`Agent ${kind} HTTP ${response.status}`);
 const stream=await response.text();
 writeFileSync(join(output,`${kind}-events.txt`),stream);
 const events=stream.split(/\r?\n\r?\n/).flatMap(frame=>{const event=/^event: (.+)$/m.exec(frame)?.[1],data=/^data: (.+)$/m.exec(frame)?.[1];return event&&data?[{event,data:JSON.parse(data)}]:[];});
 record.errors=events.filter(e=>e.event==='error').map(e=>({code:e.data.code,message:e.data.message}));
 record.status=events.findLast(e=>e.event==='done')?.data.status;
 record.commits=events.filter(e=>e.event==='activity'&&e.data.receipt?.changed).map(e=>e.data.receipt.version);
 record.reply=events.findLast(e=>e.event==='message')?.data.text;
 record.finished=true;save();return record;
}
let browser;
try{
 for(let i=0;i<30;i++){try{const r=await fetch(`${origin}/health`,{signal:AbortSignal.timeout(1000)});if(r.ok)break;}catch{}await delay(300);}
 assert.equal((await request('/designs',undefined,false)).status,401,'Real API must reject missing credentials');
 const generation=await modelTurn('generation','Quero um deck de 8 slides apresentando o OutDeck para clientes. Objetivo: mostrar como transformar uma ideia em apresentação, post e arte no mesmo editor. Tom descontraído, moderno e alegre. Use títulos curtos, uma frase por slide e formas vetoriais. Não use fotos nem faça buscas. As pranchetas iniciais são apenas o ponto de partida: atualize os textos e o visual com ferramentas para contar essa história.');
 const conversation=await modelTurn('chat','Explique a principal vantagem do OutDeck para um cliente, em uma frase.');
 if(generation.errors.length||conversation.errors.length)throw Error(`Provider acceptance failed: ${[...generation.errors,...conversation.errors].map(e=>e.code).join(', ')}`);
 let state=await json(`/designs/${generation.document_id}`);
 assert.equal(state.document.artboards.length,8,'One request must result in eight pages');
 assert.ok(state.document.version>8,'The provider must refine the initial placeholder pages through real tools');
 const modulePath=process.env.DESIGN_PLAYWRIGHT_MODULE??resolve(root,'tmp/design-browser-tools/node_modules/playwright-core/index.mjs');
 const {chromium}=await import(pathToFileURL(modulePath).href);
 browser=await chromium.launch({headless:true,executablePath:process.env.DESIGN_BROWSER_EXECUTABLE??'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const context=await browser.newContext({viewport:{width:1600,height:1000}});
 const fake=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'acceptance'})).toString('base64url')}.synthetic`;
 const record={id:'acceptance',nome:'Homologacao OutDeck',email:'admin@design-stage.local',collectionName:'users_copylot'};
 await context.addInitScript(({fake,record})=>localStorage.setItem('pocketbase_auth',JSON.stringify({token:fake,model:record})),{fake,record});
 await context.route('**/api/collections/**/auth-refresh',route=>route.fulfill({json:{token:fake,record}}));
 await context.route(`${origin}/api/**`,route=>route.continue({headers:{...route.request().headers(),authorization:`Bearer ${token}`}}));
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${origin}/#/design/${generation.document_id}`);
 await page.getByLabel('Canvas de design',{exact:true}).waitFor();
 if(await page.getByRole('button',{name:'Minimizar agente',exact:true}).count())await page.getByRole('button',{name:'Minimizar agente',exact:true}).click();
 await page.locator('.design-canvas-status').getByText(/WebGPU|CPU/).waitFor();
 await page.screenshot({path:join(output,'real-deck.png'),fullPage:true});
 assert.equal(await page.locator('.design-render-error').count(),0,'The real deck must render');
 const doc=state.document,board=doc.artboards[0];
 const flatten=(parent=null)=>Object.values(doc.nodes).filter(n=>n.artboard_id===board.id&&(n.parent_id??null)===parent).sort((a,b)=>(b.z_index??0)-(a.z_index??0)||a.id.localeCompare(b.id)).flatMap(n=>[n,...flatten(n.id)]);
 const layers=flatten(),card=layers.find(n=>n.kind==='rect'&&!n.locked&&n.visible!==false);
 assert.ok(card,'Real deck should contain editable vector shapes');
 await page.locator('.design-layer').nth(layers.findIndex(n=>n.id===card.id)).locator('button').first().click();
 if(!ledger.ui_edited){
  await page.getByRole('button',{name:'Agente',exact:true}).click();
  await page.getByLabel('Mensagem para o agente',{exact:true}).fill('Arredonde o objeto selecionado com raio de 64 pixels');
  await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText(/Cantos arredondados com raio de 64/).waitFor();
  ledger.ui_edited=true;save();
  await page.getByRole('button',{name:'Minimizar agente',exact:true}).click();
 }
 assert.equal(Number(await page.getByLabel('Superior E',{exact:true}).inputValue()),64);
 state=await json(`/designs/${doc.id}`);
 await page.getByRole('button',{name:'Exportar',exact:true}).click();
 await page.getByLabel('Formato',{exact:true}).selectOption('png');
 const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Baixar PNG',exact:true}).click();
 const download=await downloading;assert.equal(await download.failure(),null);await download.saveAs(join(output,'real-deck.png-export.png'));
 const png=readFileSync(join(output,'real-deck.png-export.png'));assert.deepEqual(png.subarray(0,8),Buffer.from([137,80,78,71,13,10,26,10]));
 const exports=[];
 for(const format of ['pdf','pptx','outdeck']){
   const response=await request(`/designs/${doc.id}/export`,{format,source_version:state.document.version});
   assert.ok(response.ok,`Real ${format} export HTTP ${response.status}`);
   const bytes=Buffer.from(await response.arrayBuffer()),receipt=JSON.parse(Buffer.from(response.headers.get('x-outdeck-export-receipt'),'base64url'));
   assert.equal(receipt.source_version,state.document.version);assert.equal(receipt.sha256,createHash('sha256').update(bytes).digest('hex'));
   writeFileSync(join(output,`real-deck.${format}`),bytes);exports.push({format,bytes:bytes.length,fidelity:receipt.fidelity});
 }
 await page.screenshot({path:join(output,'real-editor.png'),fullPage:true});assert.deepEqual(errors,[]);
 const result={status:'passed',document_id:doc.id,slides:8,version:state.document.version,provider_turns_this_run:providerTurnsThisRun,cached_proposal_replay:ledger.cached_replay_id??null,deterministic_edit:true,renderer:await page.locator('.design-canvas-status').innerText(),exports,production:'untouched'};
 writeFileSync(join(output,'report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}catch(error){console.error(JSON.stringify({status:'failed',message:error.message,ledger:ledgerPath}));process.exitCode=1;}
finally{await browser?.close();tunnel.kill();}
