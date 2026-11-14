import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Database, Folder, Layers3, LayoutDashboard, LoaderCircle, LogOut, MessageSquareText, PanelLeftClose, PanelLeftOpen, PenTool, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { api, ApiError, currentUserLabel, getApiToken, refreshSession, signInWithGoogle, signOut } from './api';
import Files, { PrivateImage } from './Files';
import Wizard from './Wizard';
import Studio from './studio/Studio';
import BrandMark from './BrandMark';
import DesignWorkspace from './design/DesignWorkspace';
import ReferenceLibrary from './references/ReferenceLibrary';
import Home from './home/Home';
import type { HomeDesign } from './home/Home';
import { rgb, uid } from './design/types';
import type { WizardInitial } from './Wizard';
import { activeStatuses, bytesLabel, dateLabel, generationErrorMessage, progress, statusLabels } from './studio';
import type { Job, JobDetail, Overview, Page, Presentation, PresentationDetail, Project, StudioConfig } from './types';

type View='overview'|'presentations'|'projects'|'jobs'|'references';
type Route={view:View;id?:string};
const names:Record<View,string>={overview:'Visão geral',presentations:'Apresentações',projects:'Projetos',jobs:'Gerações',references:'Banco de ideias'};
const navIcons={overview:LayoutDashboard,presentations:Layers3,projects:Folder,jobs:Activity,references:Sparkles};
function readRoute():Route {const [view,id]=location.hash.replace(/^#\/?/,'').split('/');return Object.prototype.hasOwnProperty.call(names,view)?{view:view as View,id}: {view:'overview'};}
function readDesign(){const match=/^#\/design(?:\/([0-9a-f-]{36}))?$/i.exec(location.hash);return match ? {id:match[1]} : null;}
/** The agent prompt is the front door; the classic dashboard lives at #/overview. */
function readHome(){return /^(?:#\/?|#\/inicio)?$/.test(location.hash);}
function readStudio(){return /^#\/studio\/([0-9a-f-]{36})$/i.exec(location.hash)?.[1]??null;}
function navigate(view:View,id?:string){location.hash=`/${view}${id?`/${id}`:''}`;}
function emptyPage<T>():Page<T>{return {items:[],meta:{limit:24,offset:0,total:0}};}
function Status({value}:{value:string}) {return <span className={`status-pill ${value.toLowerCase()}`}><i/>{statusLabels[value]||value}</span>;}
function Empty({title,body,action}:{title:string;body:string;action?:()=>void}) {return <div className="empty"><Layers3 size={30}/><h3>{title}</h3><p>{body}</p>{action&&<button className="button primary" onClick={action}><Plus size={16}/>Nova apresentação</button>}</div>;}
function Pagination({page,onPage}:{page:Page<unknown>;onPage:(page:number)=>void}) {const {offset,limit,total}=page.meta;return total>limit?<div className="pagination"><span>{offset+1}–{Math.min(offset+limit,total)} de {total}</span><div><button className="button outline" disabled={!offset} onClick={()=>onPage(Math.max(0,offset/limit-1))}><ChevronLeft size={16}/>Anterior</button><button className="button outline" disabled={offset+limit>=total} onClick={()=>onPage(offset/limit+1)}>Próxima<ChevronRight size={16}/></button></div></div>:null;}
type DeleteTarget={type:'job';item:Job}|{type:'presentation';item:Presentation};

export default function App(){
  const [authorized,setAuthorized]=useState(Boolean(getApiToken()));
  const [signingIn,setSigningIn]=useState(false);
  const [route,setRoute]=useState<Route>(readRoute);
  const [designRoute,setDesignRoute]=useState(readDesign);
  const [studioId,setStudioId]=useState<string|null>(readStudio);
  const [homeRoute,setHomeRoute]=useState(readHome);
  const [config,setConfig]=useState<StudioConfig|null>(null);
  const [isReferenceAdmin,setReferenceAdmin]=useState(false);
  useEffect(()=>{const c=new AbortController();setReferenceAdmin(false);if(authorized&&config?.designReferencesEnabled)void api<{role:string}>('/me',{signal:c.signal}).then(me=>{if(!c.signal.aborted)setReferenceAdmin(me.role==='admin');}).catch(()=>{});return()=>c.abort();},[authorized,config?.designReferencesEnabled]);
  const [overview,setOverview]=useState<Overview|null>(null);
  const [projects,setProjects]=useState<Page<Project>>(emptyPage);
  const [library,setLibrary]=useState<Page<Presentation>>(emptyPage);
  const [jobs,setJobs]=useState<Page<Job>>(emptyPage);
  const [project,setProject]=useState<Project|null>(null);
  const [presentation,setPresentation]=useState<PresentationDetail|null>(null);
  const [job,setJob]=useState<JobDetail|null>(null);
  const [searchInput,setSearchInput]=useState('');
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState('');
  const [page,setPage]=useState(0);
  const [refresh,setRefresh]=useState(0);
  const [loading,setLoading]=useState(true);
  const [connection,setConnection]=useState<'online'|'offline'|'checking'>('checking');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [wizard,setWizard]=useState<WizardInitial|null>(null);
  const [deleteTarget,setDeleteTarget]=useState<DeleteTarget|null>(null);
  const [deleting,setDeleting]=useState(false);
  const [starting,setStarting]=useState(false);
  const [navCollapsed,setNavCollapsed]=useState(()=>{try{return localStorage.getItem('outdeck-sidebar-collapsed')==='1';}catch{return false;}});
  const [overviewProject,setOverviewProject]=useState('');
  const loadedKey=useRef('');
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{try{localStorage.setItem('outdeck-sidebar-collapsed',navCollapsed?'1':'0');}catch{/* Navigation remains usable without browser storage. */}},[navCollapsed]);

  useEffect(()=>{const handler=()=>{setHomeRoute(readHome());setDesignRoute(readDesign());setStudioId(readStudio());setRoute(readRoute());setSearchInput('');setSearch('');setFilter('');setPage(0);setError('');};window.addEventListener('hashchange',handler);return()=>window.removeEventListener('hashchange',handler);},[]);
  useEffect(()=>{const timeout=window.setTimeout(()=>{setSearch(searchInput);setPage(0);},300);return()=>window.clearTimeout(timeout);},[searchInput]);
  useEffect(()=>{
    if(!authorized||homeRoute)return;
    const abort=new AbortController();const options={signal:abort.signal};
    const key=`${route.view}/${route.id||''}/${search}/${filter}/${page}/${overviewProject}`;
    const routeChanged=!loadedKey.current.startsWith(`${route.view}/${route.id||''}/`);
    if(routeChanged)setLoading(true);
    const qs=new URLSearchParams({limit:'24',offset:String(page*24)});if(search)qs.set('search',search);if(filter)qs.set('status',filter);
    if(route.view==='overview'){qs.set('limit','2');qs.set('offset','0');if(overviewProject)qs.set('projectId',overviewProject);}
    async function load(){
      try{
        const base=Promise.all([api<Overview>('/overview',options),api<StudioConfig>('/studio/config',options)]);
        const projectList=api<Page<Project>>(`/projects?${route.view==='projects'&&!route.id?qs:'limit=100'}`,options);
        let libData:Page<Presentation>|null=null,jobData:Page<Job>|null=null,detailData:PresentationDetail|null=null,jobDetail:JobDetail|null=null,projectData:Project|null=null;
        const detailTask=async()=>{
          if(route.view==='presentations'&&route.id)detailData=await api<PresentationDetail>(`/presentations/${route.id}`,options);
          else if(route.view==='jobs'&&route.id)jobDetail=await api<JobDetail>(`/jobs/${route.id}`,options);
          else if(route.view==='jobs')jobData=await api<Page<Job>>(`/jobs?${qs}`,options);
          else if(route.view==='projects'&&route.id){qs.set('projectId',route.id);[projectData,libData]=await Promise.all([api<Project>(`/projects/${route.id}`,options),api<Page<Presentation>>(`/presentations?${qs}`,options)]);}
          else if(route.view==='presentations'||route.view==='overview')libData=await api<Page<Presentation>>(`/presentations?${qs}`,options);
        };
        const [[overviewData,configData],projectResult]=await Promise.all([base,projectList,detailTask()]);
        if(abort.signal.aborted)return;
        setOverview(overviewData);setConfig(configData);setProjects(projectResult);
        if(libData)setLibrary(libData);if(jobData)setJobs(jobData);
        const currentPage=route.view==='projects'&&!route.id?projectResult:route.view==='jobs'&&!route.id?jobData:libData;
        if(currentPage&&page>0&&currentPage.meta.offset>=currentPage.meta.total)setPage(Math.max(0,Math.ceil(currentPage.meta.total/currentPage.meta.limit)-1));
        setPresentation(detailData);setJob(jobDetail);setProject(projectData);
        setConnection('online');setError('');setLoading(false);
        if(routeChanged)heading.current?.focus();loadedKey.current=key;
      }catch(err){
        if(abort.signal.aborted)return;setLoading(false);
        if(err instanceof ApiError&&err.status===401){signOut();setAuthorized(false);setError('Sua sessão expirou ou seu acesso não está ativo. Entre novamente.');setConnection('online');return;}
        setError(err instanceof Error?err.message:'Não foi possível carregar os dados.');
        setConnection(err instanceof ApiError&&err.status===404?'online':'offline');
      }
    }
    void load();return()=>abort.abort();
  },[authorized,homeRoute,route.view,route.id,search,filter,page,refresh,overviewProject]);
  const active=Boolean(overview?.totals.activeJobs||(job&&activeStatuses.has(job.job.status))||presentation?.presentation.activeJobId);
  useEffect(()=>{if(!authorized||!active)return;const timer=window.setInterval(()=>{if(!document.hidden)setRefresh(value=>value+1);},5000);const visible=()=>{if(!document.hidden)setRefresh(value=>value+1);};document.addEventListener('visibilitychange',visible);return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',visible);};},[authorized,active]);

  useEffect(()=>{refreshSession().then(valid=>{if(!valid)setAuthorized(false);});},[]);
  async function login(){setSigningIn(true);setError('');try{await signInWithGoogle();setAuthorized(true);setConnection('checking');setLoading(true);}catch(err){setError(err instanceof Error?err.message:'Não foi possível entrar.');}finally{setSigningIn(false);}}
  async function startWithAgent(projectId?:string){setStarting(true);setError('');try{if(config?.designStudioEnabled){location.hash='/';return;}let target=projectId||projects.items[0]?.id;if(!target){const list=await api<Page<Project>>('/projects?limit=1');target=list.items[0]?.id;}if(!target){const created=await api<Project>('/projects',{method:'POST',body:JSON.stringify({name:'Meus decks',description:'Decks criados conversando com o agente.'})});target=created.id;}const presentation=await api<Presentation>(`/projects/${target}/presentations`,{method:'POST',body:JSON.stringify({title:'Nova apresentação'})});location.hash=`/studio/${presentation.id}`;}catch(err){setError(err instanceof Error?err.message:'Não foi possível iniciar a criação.');}finally{setStarting(false);}}
  const loadDesigns=useCallback((signal:AbortSignal)=>api<{items:HomeDesign[]}>('/designs',{signal}).then(value=>value.items),[]);
  const createDesign=useCallback(async(title:string,size:[number,number]=[1600,900])=>{
    const value=await api<{document:{id:string}}>('/designs',{method:'POST',body:JSON.stringify({title})});
    const artboard={id:uid('artboard'),name:'Página 1',frame:{x:0,y:0,w:size[0],h:size[1]},background:{type:'solid',color:rgb('#F4F0E6')}};
    await api(`/designs/${value.document.id}/ops`,{method:'POST',body:JSON.stringify({operation_id:crypto.randomUUID(),base_version:0,operations:[{op:'artboard.add',artboard}],summary:'Criar primeira prancheta'})});
    return value.document.id;
  },[]);
  function logout(){signOut();setAuthorized(false);setConfig(null);setOverview(null);setProjects(emptyPage());setLibrary(emptyPage());setJobs(emptyPage());setPresentation(null);setJob(null);setError('');loadedKey.current='';}
  function start(projectId?:string){if(!config)return;setWizard({projectId});}
  async function importDesign(id:string){setStarting(true);setError('');try{const value=await api<{document:{id:string}}>(`/designs/import-presentation/${id}`,{method:'POST'});location.hash=`/design/${value.document.id}`;}catch(err){setError(err instanceof Error?err.message:'N?o foi poss?vel importar.');}finally{setStarting(false);}}
  async function newVersion(id:string){setStarting(true);setError('');try{const detail=await api<PresentationDetail>(`/presentations/${id}`);if(detail.presentation.activeJobId){navigate('jobs',detail.presentation.activeJobId);return;}setWizard({presentation:detail.presentation,projectId:detail.presentation.projectId,brief:{...detail.brief,title:detail.presentation.title,themeConfig:detail.brief.themeConfig||detail.presentation.themeConfig}});}catch(err){setError(err instanceof Error?err.message:'Falha ao abrir briefing.');}finally{setStarting(false);}}
  async function remove(){
    if(!deleteTarget||deleting)return;setDeleting(true);setError('');
    try{const result=await api<{deletedBytes:number;cleanupPending?:boolean}>(`/${deleteTarget.type==='job'?'jobs':'presentations'}/${deleteTarget.item.id}`,{method:'DELETE'});setNotice(result.cleanupPending?'Registro excluído. A limpeza de alguns arquivos ficou pendente.':`Exclusão concluída · ${bytesLabel(result.deletedBytes)} de arquivos removidos.`);if((deleteTarget.type==='job'&&route.view==='jobs'&&route.id===deleteTarget.item.id)||(deleteTarget.type==='presentation'&&route.view==='presentations'&&route.id===deleteTarget.item.id))navigate(deleteTarget.type==='job'?'jobs':'presentations');setDeleteTarget(null);setRefresh(value=>value+1);}
    catch(err){setError(err instanceof Error?err.message:'Falha ao excluir.');}finally{setDeleting(false);}
  }
  const currentPresentation=route.view==='presentations'&&presentation?.presentation.id===route.id?presentation:null;
  const currentJob=route.view==='jobs'&&job?.job.id===route.id?job:null;
  const currentProject=route.view==='projects'&&project?.id===route.id?project:null;
  const title=currentPresentation?.presentation.title||currentJob?.job.presentationTitle||currentProject?.name||(route.view==='overview'?'Suas ideias, em movimento.':names[route.view]);
  const userLabel=currentUserLabel()||'Minha conta';
  const userInitials=userLabel.split('@')[0].split(/\s+/).filter(Boolean).map(part=>part[0]).join('').slice(0,2).toUpperCase()||'OD';
  const today=new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
  const cards=(items:Presentation[])=>items.length?<div className="project-grid presentation-grid">{items.map(item=><article className="presentation-card" key={item.id}><button className="presentation-cover" onClick={()=>navigate('presentations',item.id)} aria-label={`Abrir ${item.title}`}><PrivateImage path={item.thumbnailUrl} alt={`Capa de ${item.title}`}/></button><div className="card-body"><div className="card-top"><span className="tag">{item.slideCount?`${item.slideCount} slides`:'Sem versão gerada'}</span><Status value={item.status}/></div><button className="card-title" onClick={()=>navigate('presentations',item.id)}>{item.title}</button><p>{item.projectName} · {dateLabel(item.updatedAt)}</p><div className="card-meta"><span>{config?.families.find(f=>f.id===(item.themeConfig.resolved_design_family||item.themeConfig.design_family))?.name||(item.themeConfig.design_family==='auto'?'Composição automática':'Versão anterior')}</span>{item.revisionNumber&&<span>v{item.revisionNumber}</span>}</div><div className="card-actions"><button onClick={()=>navigate('presentations',item.id)}>Abrir apresentação<ArrowRight size={15}/></button><button disabled={item.status==='generating'} onClick={()=>setDeleteTarget({type:'presentation',item})} aria-label={`Excluir ${item.title}`} title="Excluir apresentação e arquivos"><Trash2 size={15}/></button></div></div></article>)}</div>:<Empty title="Nenhuma apresentação encontrada" body={search||filter?'Ajuste a busca ou os filtros.':'Crie seu primeiro deck e acompanhe as versões por aqui.'} action={()=>start(currentProject?.id)}/>;
  const rows=(items:Job[])=>items.length?<div className="generation-list">{items.map(item=><div className="generation-row" key={item.id}><button className="generation-open" onClick={()=>navigate('jobs',item.id)}><span className="job-icon"><Layers3 size={17}/></span><span className="generation-title"><strong>{item.presentationTitle}</strong><small>{item.projectName} · {dateLabel(item.createdAt)}</small></span><Status value={item.status}/><span className="generation-progress"><span className="progress"><span style={{width:`${progress(item.progressPercentage)}%`}}/></span><small>{progress(item.progressPercentage)}%</small></span><ChevronRight size={18}/></button><button className="icon-button danger" disabled={activeStatuses.has(item.status)} onClick={()=>setDeleteTarget({type:'job',item})} aria-label={`Excluir geração de ${item.presentationTitle}`} title={activeStatuses.has(item.status)?'Aguarde a geração terminar':'Excluir esta geração e seus arquivos'}><Trash2 size={16}/></button></div>)}</div>:<Empty title="Nenhuma geração encontrada" body="As tentativas de criação aparecem aqui com seu status e arquivos."/>;

  if(!authorized)return <div className="login-shell">
    <section className="login-story" aria-label="OutDeck Studio">
      <div className="login-brand"><BrandMark/><span>outdeck<span>STUDIO</span></span></div>
      <div className="login-story-copy"><span className="eyebrow">IDEIAS QUE GANHAM DIREÇÃO</span><h2>O próximo grande<br/>slide começa<br/><em>com você.</em></h2><p>Uma conversa para dar forma à ideia.<br/>Um espaço para fazer acontecer.</p></div>
      <div className="login-deck-art" aria-hidden="true"><div className="login-art-back"/><div className="login-art-sheet"><span>OUTDECK / NOVAS PERSPECTIVAS</span><div className="login-art-lines"><i/><i/><i/></div><strong>Do primeiro insight.<br/>Ao próximo passo.</strong><span className="login-art-bottom">IDEIAS COM INTENÇÃO <ArrowUpRight size={24}/></span></div><span className="login-art-tag"><Sparkles size={15}/>Feito para criar.</span></div>
      <footer>MENOS RUÍDO. MAIS CLAREZA.</footer>
    </section>
    <section className="login-card"><div className="login-card-top"><BrandMark/><span>SEU WORKSPACE DE CRIAÇÃO</span></div><div className="login-form-content"><span className="eyebrow">BEM-VINDO AO OUTDECK</span><h1>Boas ideias.<br/>Novas possibilidades.</h1><p>Entre para criar, organizar e refinar suas apresentações — do briefing ao último slide.</p><div className="login-actions">{error&&<p className="error" role="alert">{error}</p>}<button className="button primary google-signin" type="button" onClick={login} disabled={signingIn} aria-busy={signingIn}>{signingIn?<LoaderCircle className="spin" size={18}/>:<span className="google-signin-mark" aria-hidden="true">G</span>}{signingIn?'Aguardando o Google…':'Entrar com Google'}{!signingIn&&<ArrowRight size={18}/>}</button><p className="login-note"><ShieldCheck size={14}/>Acesso para contas convidadas da equipe.</p></div></div><div className="login-foot">UM ESPAÇO PARA IDEIAS COM INTENÇÃO.</div></section>
  </div>;
  if(designRoute)return <DesignWorkspace id={designRoute.id}/>;
  if(homeRoute)return <Home userLabel={currentUserLabel()||''} loadDesigns={loadDesigns} createDesign={createDesign} onLogout={logout}/>;
  if(studioId)return <Studio presentationId={studioId}/>;

  return <div className={`app-shell${navCollapsed?' nav-collapsed':''}`}>
    <aside className="sidebar" aria-label="Workspace">
      <div className="sidebar-brand-row"><button className="logo" onClick={()=>navigate('overview')} aria-label="OutDeck · Visão geral"><BrandMark/><span className="logo-word">outdeck<small>STUDIO</small></span></button><button className="sidebar-toggle" onClick={()=>setNavCollapsed(value=>!value)} aria-label={navCollapsed?'Expandir navegação':'Recolher navegação'} title={navCollapsed?'Expandir navegação':'Recolher navegação'}>{navCollapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button></div>
      <div className="sidebar-workspace"><span className="nav-caption">SEU WORKSPACE</span><span className="workspace-live">Equipe</span></div>
      <nav aria-label="Navegação principal"><a className="nav-link" href="#/"><Sparkles size={20}/><span>Início</span></a>{config?.designStudioEnabled&&<a className="nav-link" href="#/design"><PenTool size={20}/><span>Design Studio</span></a>}{(Object.keys(names) as View[]).filter(view=>view!=='references'||(config?.designReferencesEnabled&&isReferenceAdmin)).map(view=>{const Icon=navIcons[view];return <button key={view} className={route.view===view?'active':''} onClick={()=>navigate(view)} title={names[view]} aria-label={names[view]} aria-current={route.view===view?'page':undefined}><Icon size={21}/><span className="nav-label">{names[view]}</span>{view==='jobs'&&Boolean(overview?.totals.activeJobs)&&<span className="nav-count">{overview?.totals.activeJobs}</span>}</button>;})}</nav>
      <button className="sidebar-create" onClick={()=>void startWithAgent()} disabled={!config||starting} title="Criar com o agente"><span className="sidebar-create-icon"><Plus size={20}/></span><span><strong>Uma nova ideia?</strong><small>Crie com o agente</small></span><ArrowUpRight size={17}/></button>
      <div className="sidebar-bottom"><div className="sidebar-caption"><Sparkles size={15}/><span>Ideias com intenção.</span></div><div className="sidebar-profile"><span className="profile-avatar">{userInitials}</span><div className="profile-copy"><strong title={userLabel}>{userLabel}</strong><small>Workspace da equipe</small></div><button className="sidebar-logout" onClick={logout} aria-label="Sair do estúdio" title="Sair do estúdio"><LogOut size={18}/></button></div></div>
    </aside>
    <main className="main"><header className="topbar"><div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{names[route.view]}</strong></div><div className="top-actions"><span className="workspace-badge"><Sparkles size={14}/>Estúdio com IA</span><span className={`api-status ${connection}`}><i/>{connection==='online'?'Dados atualizados':connection==='checking'?'Sincronizando…':'Sem conexão'}</span><button className="icon-button" title="Atualizar dados" aria-label="Atualizar dados" onClick={()=>setRefresh(value=>value+1)}><RefreshCw size={20}/></button><button className="icon-button mobile-logout" title="Sair" aria-label="Sair do estúdio" onClick={logout}><LogOut size={18}/></button></div></header>
    <div className="content">{error&&<div className="error notice-banner" role="alert"><span>{error}</span><button className="icon-button" aria-label="Fechar aviso" onClick={()=>setError('')}><X size={16}/></button></div>}{notice&&<div className="success notice-banner" role="status"><span>{notice}</span><button className="icon-button" aria-label="Fechar aviso" onClick={()=>setNotice('')}><X size={16}/></button></div>}
    <div className="page-title"><div>{route.id&&<button className="back" onClick={()=>navigate(route.view)}><ArrowLeft size={16}/>{route.view==='projects'?'Todos os projetos':route.view==='jobs'?'Todas as gerações':'Todas as apresentações'}</button>}<span className="eyebrow">{route.view==='overview'?today.toLocaleUpperCase('pt-BR'):route.view==='presentations'?'SUA BIBLIOTECA':route.view==='projects'?'CONTEXTO E ORGANIZAÇÃO':'DA NARRATIVA À ENTREGA'}</span><h1 ref={heading} tabIndex={-1}>{title}</h1><p>{currentProject?.description||(currentPresentation?`${currentPresentation.presentation.projectName} · Atualizada em ${dateLabel(currentPresentation.presentation.updatedAt)}`:currentJob?`${currentJob.job.projectName} · Iniciada em ${dateLabel(currentJob.job.createdAt)}`:(route.view==='overview'?'Crie com o agente, organize seus projetos e continue de onde parou.':'Crie, acompanhe e refine suas apresentações em um só lugar.'))}</p></div><div className="page-actions">{currentPresentation?<><a className="button primary" href={`#/studio/${currentPresentation.presentation.id}`}><PenTool size={17}/>Abrir no estúdio</a><button className="button outline" disabled={starting||Boolean(currentPresentation.presentation.activeJobId)} onClick={()=>void newVersion(currentPresentation.presentation.id)}><Sparkles size={17}/>Nova versão</button><button className="icon-button danger" disabled={Boolean(currentPresentation.presentation.activeJobId)} onClick={()=>setDeleteTarget({type:'presentation',item:currentPresentation.presentation})} aria-label="Excluir apresentação"><Trash2 size={18}/></button></>:currentJob?<><button className="button outline" onClick={()=>navigate('presentations',currentJob.job.presentationId)}>Ver apresentação<ArrowRight size={16}/></button>{!activeStatuses.has(currentJob.job.status)&&<button className="icon-button danger" onClick={()=>setDeleteTarget({type:'job',item:currentJob.job})} aria-label="Excluir geração"><Trash2 size={18}/></button>}</>:route.view==='references'?null:<div className="creation-entry"><button className="button primary" disabled={!config||starting} aria-describedby="creation-help" onClick={()=>void startWithAgent(currentProject?.id)}><MessageSquareText size={17}/>Criar com o agente</button><button className="button outline" disabled={!config} aria-describedby="creation-help" onClick={()=>start(currentProject?.id)}><Plus size={17}/>Nova apresentação</button><span id="creation-help" className="sr-only">Converse com o agente ou preencha um briefing guiado para começar.</span></div>}</div></div>
    {loading?<div className="loading-state" role="status"><LoaderCircle className="spin" size={26}/>Carregando seu estúdio…</div>:<>
    {route.view==='references'&&<ReferenceLibrary/>}
    {route.view==='overview'&&<>
      <section className="stats workspace-stats" aria-label="Resumo do workspace">{[
        {label:'Apresentações',value:overview?.totals.presentations,detail:'ideias na sua biblioteca',icon:Layers3},
        {label:'Projetos',value:overview?.totals.projects,detail:'contexto para cada história',icon:Folder},
        {label:'Em andamento',value:overview?.totals.activeJobs,detail:'gerações e exportações',icon:Sparkles},
        {label:'Arquivos gerados',value:bytesLabel(overview?.totals.storageBytes),detail:'PPTX, PDF e prévias',icon:Database},
      ].map(({label,value,detail,icon:Icon})=><div className="stat" key={label}><div className="stat-heading"><span>{label}</span><Icon size={20}/></div><strong>{value??'—'}</strong><small>{detail}</small></div>)}</section>
      <div className="overview-library-toolbar"><label className="workspace-project-picker"><Layers3 size={20}/><span><small>APRESENTAÇÕES RECENTES</small><select aria-label="Filtrar apresentações recentes por projeto" value={overviewProject} onChange={event=>setOverviewProject(event.target.value)}><option value="">Todos os projetos</option>{projects.items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></span></label><label className="search-box quiet"><Search size={19}/><input aria-label="Buscar apresentações recentes" placeholder="Buscar por título ou projeto" value={searchInput} onChange={event=>setSearchInput(event.target.value)}/></label></div>
      <div className="overview-grid"><section className="overview-recent"><div className="section-heading"><div><span className="eyebrow">SUAS ÚLTIMAS IDEIAS</span><h2>Continue de onde parou.</h2></div><button className="text-button" onClick={()=>navigate('presentations')}>Ver biblioteca<ArrowUpRight size={17}/></button></div>{cards(library.items)}</section>
      <aside className="overview-aside"><section className="next-step-card"><span className="next-step-icon"><Sparkles size={22}/></span><span className="eyebrow">SEU PRÓXIMO MOVIMENTO</span><h2>Uma conversa.<br/>Uma nova perspectiva.</h2><p>Conte o que precisa comunicar. O agente ajuda a construir a narrativa e dar forma aos seus slides.</p><button className="button primary" disabled={!config||starting} onClick={()=>void startWithAgent()}>Começar uma conversa<ArrowUpRight size={16}/></button></section><section className="project-shortcuts"><div><span className="eyebrow">CONEXÕES QUE IMPORTAM</span><h3>Seus projetos</h3></div>{projects.items.slice(0,3).map(item=><button className="project-shortcut" key={item.id} onClick={()=>navigate('projects',item.id)}><span className="shortcut-icon"><Folder size={17}/></span><span><strong>{item.name}</strong><small>{item.presentationCount} apresentações</small></span><ArrowUpRight size={16}/></button>)}{!projects.items.length&&<p>Seus projetos aparecerão aqui quando você começar.</p>}<button className="text-button" onClick={()=>navigate('projects')}>Todos os projetos<ArrowRight size={15}/></button></section></aside></div>
      <section className="activity-panel"><div className="section-heading"><div><span className="eyebrow">DO RASCUNHO À ENTREGA</span><h2>O que está acontecendo.</h2></div><button className="text-button" onClick={()=>navigate('jobs')}>Ver atividade<ArrowUpRight size={17}/></button></div><div className="table-card">{rows(overview?.recentJobs||[])}</div></section>
    </>}
    {((route.view==='presentations'&&!route.id)||(route.view==='projects'&&route.id&&currentProject))&&<><div className="library-toolbar"><label className="search-box"><Search size={18}/><input aria-label="Buscar apresentações" placeholder="Buscar apresentações ou projetos" value={searchInput} onChange={event=>setSearchInput(event.target.value)}/></label><select aria-label="Filtrar apresentações por status" value={filter} onChange={event=>{setFilter(event.target.value);setPage(0);}}><option value="">Todos os status</option>{['draft','generating','ready','failed'].map(value=><option key={value} value={value}>{statusLabels[value]}</option>)}</select><span>{library.meta.total} apresentações</span></div>{cards(library.items)}<Pagination page={library} onPage={setPage}/></>}
    {route.view==='projects'&&!route.id&&<><div className="library-toolbar"><label className="search-box"><Search size={18}/><input aria-label="Buscar projetos" placeholder="Buscar projetos" value={searchInput} onChange={event=>setSearchInput(event.target.value)}/></label><span>{projects.meta.total} projetos</span></div><div className="project-grid">{projects.items.map(item=><button className="folder-card" key={item.id} onClick={()=>navigate('projects',item.id)}><span className="folder-icon"><Folder size={23}/></span><div className="folder-copy"><span className="eyebrow">PROJETO</span><h3>{item.name}</h3><p>{item.description||'Briefings, apresentações e versões.'}</p></div><footer><span>{item.presentationCount} apresentações</span><ArrowRight size={17}/></footer></button>)}<button className="new-card" disabled={!config} onClick={()=>start()}><span className="new-card-icon"><Plus size={22}/></span><strong>Novo projeto</strong><span>Crie o projeto e sua primeira apresentação</span></button></div><Pagination page={projects} onPage={setPage}/></>}
    {currentPresentation&&<><div className="presentation-summary"><Status value={currentPresentation.presentation.status}/><span>{currentPresentation.presentation.slideCount} slides</span><span>{config?.families.find(f=>f.id===(currentPresentation.presentation.themeConfig.resolved_design_family||currentPresentation.presentation.themeConfig.design_family))?.name||(currentPresentation.presentation.themeConfig.design_family==='auto'?'Composição automática':'Estilo anterior')}</span><span><Database size={14}/>{bytesLabel(currentPresentation.presentation.storageBytes)}</span></div>{currentPresentation.presentation.activeJobId&&<div className="active-notice"><LoaderCircle className="spin" size={18}/><span>Uma nova versão está em produção. A última entrega continua disponível.</span><button className="text-button" onClick={()=>navigate('jobs',currentPresentation.presentation.activeJobId!)}>Acompanhar<ArrowRight size={16}/></button></div>}
      {config?.designStudioEnabled&&<button className="button outline" disabled={starting} onClick={()=>void importDesign(currentPresentation.presentation.id)}><PenTool size={16}/>Criar c?pia no Design Studio</button>}<Files key={currentPresentation.presentation.currentRevisionId||currentPresentation.presentation.id} files={currentPresentation.files} title={currentPresentation.presentation.title} onError={setError}/><div className="section-heading"><div><span className="eyebrow">VERSÕES E TENTATIVAS</span><h2>Histórico da apresentação</h2></div></div><div className="table-card">{rows(currentPresentation.jobs)}</div><details className="brief-details"><summary>Consultar último briefing</summary><dl><dt>Objetivo</dt><dd>{currentPresentation.brief.objective||'Não registrado'}</dd><dt>Público</dt><dd>{currentPresentation.brief.audience||'Não registrado'}</dd><dt>Material de referência</dt><dd className="source-copy">{currentPresentation.brief.sourceMaterial||'Não registrado'}</dd></dl></details></>}
    {route.view==='jobs'&&!route.id&&<><div className="library-toolbar"><label className="search-box"><Search size={18}/><input aria-label="Buscar gerações" placeholder="Buscar por apresentação ou projeto" value={searchInput} onChange={event=>setSearchInput(event.target.value)}/></label><select aria-label="Filtrar gerações por status" value={filter} onChange={event=>{setFilter(event.target.value);setPage(0);}}><option value="">Todos os status</option>{Object.keys(statusLabels).filter(value=>value===value.toUpperCase()).map(value=><option key={value} value={value}>{statusLabels[value]}</option>)}</select><span>{jobs.meta.total} gerações</span></div><div className="table-card">{rows(jobs.items)}</div><Pagination page={jobs} onPage={setPage}/></>}
    {currentJob&&<><div className="detail-grid"><section className="detail-card"><div className="detail-top"><span className="eyebrow">STATUS DA GERAÇÃO</span><Status value={currentJob.job.status}/></div><h2>{statusLabels[currentJob.job.status]}</h2><p>{activeStatuses.has(currentJob.job.status)?'Acompanhe as etapas; os dados são atualizados automaticamente.':currentJob.job.status==='COMPLETED'?'Sua apresentação está pronta para revisão.':'Esta tentativa foi encerrada. Você pode revisar o briefing e gerar uma nova versão.'}</p><div className="progress"><div style={{width:`${progress(currentJob.job.progressPercentage)}%`}}/></div><small>{progress(currentJob.job.progressPercentage)}% · Última atualização {dateLabel(currentJob.job.updatedAt)}</small>{currentJob.job.errorMessage&&<div className="error" role="status">{generationErrorMessage(currentJob.job.errorMessage)}</div>}{!activeStatuses.has(currentJob.job.status)&&currentJob.job.status!=='COMPLETED'&&<button className="button primary retry-button" disabled={starting} onClick={()=>void newVersion(currentJob.job.presentationId)}><RefreshCw size={16}/>Revisar e tentar novamente</button>}</section><section className="detail-card"><span className="eyebrow">LINHA DO TEMPO</span><h2>Atividade</h2><div className="timeline">{currentJob.events.map(event=><div key={event.id}><i/><div><strong>{generationErrorMessage(event.message||statusLabels[event.status]||'Atualização da geração')}</strong><span>{dateLabel(event.createdAt)}</span></div></div>)}</div></section></div><Files key={currentJob.job.id} files={currentJob.files} title={currentJob.job.presentationTitle} onError={setError}/></>}
    {route.id&&!currentPresentation&&!currentJob&&!currentProject&&!error&&<Empty title="Item indisponível" body="Volte para a biblioteca e selecione outro item."/>}
    </>}
    </div></main>
    {wizard&&config&&<Wizard config={config} projects={projects.items} initial={wizard} onClose={()=>setWizard(null)} onCreated={id=>{setWizard(null);setRefresh(value=>value+1);navigate('jobs',id);}}/>}
    {deleteTarget&&<div className="modal-scrim"><div className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-title"><span className="eyebrow">GERENCIAR ARMAZENAMENTO</span><h2 id="delete-title">{deleteTarget.type==='job'?'Excluir esta geração?':'Excluir esta apresentação?'}</h2><p><strong>{deleteTarget.type==='job'?deleteTarget.item.presentationTitle:deleteTarget.item.title}</strong></p><p>{deleteTarget.type==='job'?'Os arquivos desta tentativa serão apagados da VPS. As outras versões da apresentação serão preservadas.':'Todas as versões, gerações e arquivos desta apresentação serão apagados da VPS.'} Esta ação não pode ser desfeita.</p><div className="confirm-actions"><button className="button outline" disabled={deleting} onClick={()=>setDeleteTarget(null)}>Cancelar</button><button className="button danger-button" disabled={deleting} onClick={()=>void remove()}>{deleting?<LoaderCircle className="spin" size={17}/>:<Trash2 size={17}/>}Excluir e apagar arquivos</button></div></div></div>}
  </div>;
}
