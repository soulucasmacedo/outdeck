import {useState} from 'react';
import './native-tools.css';
import {DESIGN_FORMATS,nodeConstraints,LAYOUT_KEY,stackLayout,type Artboard,type DesignDocument,type Node,type StackLayout} from '@outdeck/design-model';
export type RunDesignTool=(tool:Record<string,unknown>)=>Promise<void>;
const apply=(run:RunDesignTool,tool:Record<string,unknown>)=>void run(tool).catch(()=>undefined);
export function FormatTools({board,run}:{board:Artboard;run:RunDesignTool}){
 const [format,setFormat]=useState<string>('story'),[targets,setTargets]=useState<Array<{width:number;height:number;label:string}>>([]),[width,setWidth]=useState('1080'),[height,setHeight]=useState('1920'),[mode,setMode]=useState('constraints');
 const valid=Number(width)>0&&Number(height)>0&&Number(width)<=100000&&Number(height)<=100000;
 const add=()=>{const selected=DESIGN_FORMATS.find(item=>item.id===format);if(selected&&!targets.some(t=>t.width===selected.w&&t.height===selected.h))setTargets(previous=>[...previous,{width:selected.w,height:selected.h,label:selected.name}]);};
 return <section className="design-native-section"><h3>Magic Resize</h3><p>Crie versões em outros formatos. As âncoras de cada objeto orientam a adaptação.</p>
  <label className="design-field"><span>Formato de destino</span><select value={format} onChange={event=>{setFormat(event.target.value);const selected=DESIGN_FORMATS.find(item=>item.id===event.target.value);if(selected){setWidth(String(selected.w));setHeight(String(selected.h));}}}>{DESIGN_FORMATS.map(item=><option key={item.id} value={item.id}>{item.name} · {item.w} × {item.h}</option>)}</select></label>
  <button className="design-secondary" onClick={add}>Adicionar formato à lista</button>
  <div className="design-format-targets">{targets.map((target,index)=><button key={`${target.width}-${target.height}`} onClick={()=>setTargets(items=>items.filter((_,i)=>i!==index))} title="Remover formato">{target.label} ×</button>)}</div>
  <div className="design-fields-grid"><label className="design-field"><span>Largura de destino (px)</span><input type="number" min="1" max="100000" value={width} onChange={e=>setWidth(e.target.value)}/></label><label className="design-field"><span>Altura de destino (px)</span><input type="number" min="1" max="100000" value={height} onChange={e=>setHeight(e.target.value)}/></label></div>
  <label className="design-field"><span>Adaptação dos objetos</span><select value={mode} onChange={e=>setMode(e.target.value)}><option value="constraints">Âncoras por objeto</option><option value="contain">Preservar proporção e centralizar</option><option value="canvas">Alterar somente a área da página</option></select></label>
  <div className="design-native-actions"><button disabled={!valid&&!targets.length} onClick={()=>apply(run,{name:'magic_resize',artboard_id:board.id,variants:targets.length?targets:[{width:Number(width),height:Number(height)}],duplicate:true,mode})}>Duplicar em {targets.length>1?'outros formatos':'outro formato'}</button><button disabled={!valid} onClick={()=>apply(run,{name:'magic_resize',artboard_id:board.id,variants:[{width:Number(width),height:Number(height)}],duplicate:false,mode})}>Redimensionar esta página</button></div>
 </section>;
}
export function ConstraintTools({node,run}:{node:Node;run:RunDesignTool}){
 const constraints=nodeConstraints(node),labels={start:'Manter no início',end:'Manter no fim',center:'Manter no centro',scale:'Escalar proporcionalmente',stretch:'Esticar entre as bordas'};
 return <section className="design-native-section"><h3>Âncoras no redimensionamento</h3><p>As posições são relativas ao grupo pai ou à página.</p>{(['h','v'] as const).map(axis=><label key={axis} className="design-field"><span>{axis==='h'?'Âncora horizontal':'Âncora vertical'}</span><select value={constraints[axis]} onChange={e=>apply(run,{name:'set_constraints',node_ids:[node.id],constraints:{...constraints,[axis]:e.target.value}})}>{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}</section>;
}
export function LayoutTools({node,run}:{node:Node;run:RunDesignTool}){
 if(node.kind!=='group')return null;
 const current=stackLayout(node.metadata?.[LAYOUT_KEY]);
 const update=(patch:Partial<StackLayout>)=>apply(run,{name:'set_auto_layout',group_id:node.id,layout:{direction:current?.direction??'horizontal',gap:current?.gap??24,cross_gap:current?.cross_gap??24,padding:current?.padding??[24,24,24,24],main_align:current?.main_align??'start',cross_align:current?.cross_align??'start',wrap:current?.wrap??false,sizing:current?.sizing??'fixed',order:current?.order??[],...patch}});
 return <section className="design-native-section"><h3>Auto Layout</h3><p>Organize o grupo por fluxo. Alterações nos filhos reorganizam o conjunto em uma única operação.</p>{!current?<button onClick={()=>update({})}>Ativar Auto Layout</button>:<>
  <label className="design-field"><span>Direção do fluxo</span><select value={current.direction} onChange={e=>update({direction:e.target.value as StackLayout['direction']})}><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option></select></label>
  <div className="design-fields-grid">{([['gap','Espaço entre objetos'],['cross_gap','Espaço entre linhas']] as const).map(([key,label])=><label className="design-field" key={key}><span>{label} (px)</span><input key={`${node.id}:${current[key]}`} type="number" min="0" defaultValue={current[key]} onBlur={e=>{const value=e.currentTarget.valueAsNumber;if(Number.isFinite(value)&&value>=0&&value!==current[key])update({[key]:value});}}/></label>)}</div>
  <label className="design-field"><span>Margem interna (px)</span><input type="number" min="0" key={`${node.id}:${current.padding.join(',')}`} defaultValue={current.padding[0]} onBlur={e=>{const p=e.currentTarget.valueAsNumber;if(Number.isFinite(p)&&p>=0)update({padding:[p,p,p,p]});}}/></label>
  <label className="design-field"><span>Alinhamento principal</span><select value={current.main_align} onChange={e=>update({main_align:e.target.value as StackLayout['main_align']})}><option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option><option value="space-between">Distribuir espaço</option></select></label>
  <label className="design-field"><span>Alinhamento cruzado</span><select value={current.cross_align} onChange={e=>update({cross_align:e.target.value as StackLayout['cross_align']})}><option value="start">Início</option><option value="center">Centro</option><option value="end">Fim</option><option value="stretch">Esticar</option></select></label>
  <label className="design-field"><span>Tamanho do grupo</span><select value={current.sizing} onChange={e=>update({sizing:e.target.value as StackLayout['sizing']})}><option value="fixed">Fixo</option><option value="hug">Envolver o conteúdo</option></select></label>
  <label className="design-check"><input type="checkbox" checked={current.wrap} onChange={e=>update({wrap:e.target.checked})}/>Quebrar em linhas</label>
  <button onClick={()=>apply(run,{name:'set_auto_layout',group_id:node.id,layout:null})}>Remover Auto Layout</button>
 </>}</section>;
}
export function ComponentTools({document,node,board,run}:{document:DesignDocument;node?:Node;board?:Artboard;run:RunDesignTool}){
 const [label,setLabel]=useState(node?.name??'Meu componente');
 const masters=Object.values(document.nodes).filter(n=>n.metadata?.component_definition);
 return <details className="design-native-section"><summary>Componentes</summary>{node&&!node.metadata?.component_master_id&&<><label className="design-field"><span>Nome do componente</span><input value={label} onChange={e=>setLabel(e.target.value)} maxLength={80}/></label><button disabled={!label.trim()} onClick={()=>apply(run,{name:'make_component',node_id:node.id,label})}>Definir como componente</button></>}
  {node?.metadata?.component_master_id&&<><p>Esta instância mantém um vínculo com o componente de origem.</p><button onClick={()=>apply(run,{name:'refresh_component',source_id:node.metadata!.component_master_id})}>Atualizar a partir da origem</button><button onClick={()=>apply(run,{name:'detach_component',node_id:node.id})}>Desvincular e preservar aparência</button></>}
  {node?.metadata?.component_definition&&<button onClick={()=>apply(run,{name:'refresh_component',source_id:node.id})}>Atualizar instâncias</button>}
  {masters.length>0&&board&&<><p>Inserir uma cópia editável:</p>{masters.map(master=><button className="design-component-item" key={master.id} onClick={()=>apply(run,{name:'place_component',source_id:master.id,artboard_id:board.id,x:80,y:80})}>{(master.metadata?.component_definition as any)?.name??master.name}</button>)}</>}
  {!node&&!masters.length&&<p>Selecione um objeto ou grupo para criar um componente reutilizável.</p>}
 </details>;
}
