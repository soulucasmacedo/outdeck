const fs=require('node:fs');
const base='http://127.0.0.1:8084/api/v1',headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'};
const file='/tmp/outdeck-reference-v5-live-generation.json';
async function call(route,method='GET',data){const res=await fetch(base+route,{method,headers,...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(30000)});const json=await res.json();if(!res.ok)throw new Error(route+' HTTP '+res.status+' '+JSON.stringify(json));return json;}
(async()=>{
 const config=await call('/studio/config');if(config.pipeline!=='reference-v5'||config.families.length!==10||config.defaultFamily!=='auto')throw new Error('Live configuration mismatch');
 let state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{};
 if(process.argv.includes('--fresh')&&state.presentationId){
  const captured=JSON.parse(fs.readFileSync('/tmp/outdeck-v5-live-artifacts/validation.json','utf8'));
  const cleaned=JSON.parse(fs.readFileSync('/tmp/outdeck-v5-cleanup-summary.json','utf8'));
  const old=await fetch(base+'/presentations/'+state.presentationId,{headers});
  if(old.status!==404||captured.presentationId!==state.presentationId||!cleaned.ownedPresentationDeleted)throw new Error('Fresh fixture requires confirmed cleanup of the previous owned presentation');
  fs.writeFileSync('/tmp/outdeck-reference-v5-live-generation.previous.json',JSON.stringify(state));state={};
 }
 if(!state.jobId||process.argv.includes('--retry')||process.argv.includes('--next')){
  if(state.jobId){const current=await call('/jobs/'+state.jobId);const expected=process.argv.includes('--next')?'COMPLETED':'FAILED';if(current.job.status!==expected)throw new Error('New run requires an owned '+expected+' generation');state.previous_jobs=[...(state.previous_jobs??[]),state.jobId];}
  const project=state.projectId?{id:state.projectId}:await call('/projects','POST',{name:'Validação própria — três referências v5',description:'Fixture de validação do fluxo v5. Não representa resultados de clientes.'});state.projectId=project.id;fs.writeFileSync(file,JSON.stringify(state));
  const p=state.presentationId?{id:state.presentationId,title:'Estratégia com clareza e personalidade'}:await call('/projects/'+project.id+'/presentations','POST',{title:'Estratégia com clareza e personalidade',themeConfig:{design_family:'auto',style_selection:'agent'}});state.presentationId=p.id;fs.writeFileSync(file,JSON.stringify(state));
  const palette={background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'};
  const brief={title:p.title,objective:'Apresentar uma proposta de projeto para organizar a identidade visual e a comunicação de um estúdio criativo.',audience:'Equipe de um estúdio criativo que está definindo a comunicação da própria marca.',keyMessage:'Uma direção coerente conecta a narrativa, a fotografia e a identidade visual.',sourceMaterial:'Proposta de projeto, sem resultados já alcançados. Escopo: reunir o briefing, organizar a narrativa, selecionar fotografias e compor uma apresentação; manter revisão humana antes da entrega. Sequência proposta: briefing → narrativa → fotografia → composição → revisão → entrega. A equipe ainda precisa definir o material disponível e os responsáveis. Os critérios de revisão serão clareza da mensagem, legibilidade e relação das imagens com o conteúdo. Não foram fornecidas estatísticas, prazos, cases, depoimentos ou nomes de clientes.',callToAction:'Definir o briefing, reunir os materiais disponíveis e combinar os responsáveis pela revisão.',tone:'Claro e confiante',visualDirection:'Base escura, cartões grandes com cantos arredondados, tipografia condensada expressiva, fotografia natural e bastante respiro. Composição de estúdio de marca.',slideCount:8,themeConfig:{design_family:'auto',style_selection:'agent',brand_palette:palette},assets:[]};
  const job=await call('/presentations/'+p.id+'/generate','POST',brief);state.jobId=job.jobId;state.palette=palette;fs.writeFileSync(file,JSON.stringify(state));
 }
 const detail=await call('/jobs/'+state.jobId);const pres=await call('/presentations/'+state.presentationId);
 state.status=detail.job.status;state.error=detail.job.errorMessage;state.family=pres.presentation.themeConfig.resolved_design_family;state.theme=pres.presentation.themeConfig;state.files=pres.files;fs.writeFileSync(file,JSON.stringify(state,null,2));
 console.log(JSON.stringify({pipeline:config.pipeline,families:config.families.length,defaultFamily:config.defaultFamily,job:state.jobId,status:state.status,chosenFamily:state.family,error:state.error,files:state.files.length}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
