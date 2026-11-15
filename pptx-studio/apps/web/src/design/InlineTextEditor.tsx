import {useEffect,useRef,useState} from 'react';
import {richTextRuns,replaceRichText,formatRichRange,type Asset,type DesignDocument,type Font,type Node,type Operation,type RichRun} from '@outdeck/design-model';
import {api,downloadBlob} from '../api';
import {colorHex} from './types';
type TextNode=Extract<Node,{kind:'text'}>;
type Matrix=[number,number,number,number,number,number];
type Family={id:string;family:string;variants:Array<{id:string;weight:number;style:string}>};
export type RichTextCommit={runs:RichRun[];operations:Operation[]};
type SelectionRange={start:number;end:number};

function offsets(root:HTMLElement):SelectionRange|undefined{
 const selection=globalThis.getSelection();if(!selection?.rangeCount||!root.contains(selection.anchorNode)||!root.contains(selection.focusNode))return;
 const range=selection.getRangeAt(0),before=range.cloneRange();before.selectNodeContents(root);before.setEnd(range.startContainer,range.startOffset);const start=before.toString().length;return{start,end:start+range.toString().length};
}
function restore(root:HTMLElement,selection:SelectionRange){
 const walker=globalThis.document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node=walker.nextNode(),offset=0,start:{node:globalThis.Node;offset:number}|undefined,end:typeof start;
 while(node){const length=node.textContent?.length??0;if(!start&&selection.start<=offset+length)start={node,offset:Math.max(0,selection.start-offset)};if(selection.end<=offset+length){end={node,offset:Math.max(0,selection.end-offset)};break;}offset+=length;node=walker.nextNode();}
 if(!start)return;end??=start;const range=globalThis.document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);const current=globalThis.getSelection();current?.removeAllRanges();current?.addRange(range);
}

export default function InlineTextEditor({document:design,node,matrix,scale,onCommit,onCancel}:{document:DesignDocument;node:TextNode;matrix:Matrix;scale:number;onCommit:(edit:RichTextCommit)=>Promise<void>;onCancel:()=>void}){
 const editor=useRef<HTMLDivElement>(null),wrapper=useRef<HTMLDivElement>(null),runs=useRef(richTextRuns(node)),selection=useRef<SelectionRange>({start:0,end:0});
 const fonts=useRef<Record<string,Font>>({...design.fonts}),assets=useRef<Record<string,Asset>>({...design.assets}),operations=useRef(new Map<string,Operation>()),aliases=useRef(new Map<string,string>()),fontPromises=useRef(new Map<string,Promise<void>>()),faces=useRef<FontFace[]>([]);
 const cancelled=useRef(false),savingRef=useRef(false),composing=useRef(false),mounted=useRef(true);
 const [saving,setSaving]=useState(false),[formatting,setFormatting]=useState(false),[error,setError]=useState(''),[families,setFamilies]=useState<Family[]>([]),[query,setQuery]=useState('');
 const currentRange=()=>offsets(editor.current!)??selection.current;
 function render(value:RichRun[],range?:SelectionRange){
  if(!editor.current)return;const children=value.map(run=>{const span=globalThis.document.createElement('span'),font=fonts.current[run.font_id];span.textContent=run.text;span.dataset.fontId=run.font_id;span.style.fontFamily=aliases.current.get(run.font_id)??'sans-serif';span.style.fontWeight=String(font?.weight??400);span.style.fontStyle=font?.style??'normal';span.style.fontSize=`${run.font_size}px`;span.style.letterSpacing=`${run.letter_spacing??0}px`;span.style.color=colorHex(run.fill?.type==='solid'?run.fill.color:undefined);span.style.textDecorationLine=[run.decoration.underline?'underline':'',run.decoration.strikethrough?'line-through':''].filter(Boolean).join(' ')||'none';return span;});
  editor.current.replaceChildren(...children);if(range)restore(editor.current,range);
 }
 async function loadFont(id:string){
  if(fontPromises.current.has(id))return fontPromises.current.get(id)!;
  const promise=(async()=>{const font=fonts.current[id],asset=font&&assets.current[font.asset_id];if(!asset)throw new Error('Fonte sem bytes registrados.');const blob=asset.uri.startsWith('catalog/')?await fetch(`/fonts/${encodeURIComponent(asset.uri.slice(8))}`).then(response=>{if(!response.ok)throw new Error('Fonte indisponível.');return response.blob();}):await downloadBlob(asset.uri);const alias=`outdeck-inline-${crypto.randomUUID()}`,face=new FontFace(alias,await blob.arrayBuffer(),{weight:String(font.weight??400),style:font.style??'normal'});await face.load();if(!mounted.current)return;globalThis.document.fonts.add(face);faces.current.push(face);aliases.current.set(id,`"${alias}", sans-serif`);editor.current?.querySelectorAll<HTMLElement>('[data-font-id]').forEach(span=>{if(span.dataset.fontId===id)span.style.fontFamily=aliases.current.get(id)!;});})();
  fontPromises.current.set(id,promise);return promise;
 }
 useEffect(()=>{
  mounted.current=true;render(runs.current);const length=runs.current.reduce((n,r)=>n+r.text.length,0);selection.current={start:length,end:length};editor.current?.focus();restore(editor.current!,selection.current);
  void Promise.all([...new Set(runs.current.map(r=>r.font_id))].map(loadFont)).catch(err=>{if(mounted.current)setError(err.message);});
  const remember=()=>{const value=editor.current&&offsets(editor.current);if(value)selection.current=value;};globalThis.document.addEventListener('selectionchange',remember);
  const controller=new AbortController();void api<{families:Family[]}>('/design/fonts?limit=50',{signal:controller.signal}).then(value=>setFamilies(value.families)).catch(err=>{if(!controller.signal.aborted)setError(err.message);});
  return()=>{mounted.current=false;controller.abort();globalThis.document.removeEventListener('selectionchange',remember);for(const face of faces.current)globalThis.document.fonts.delete(face);};
 },[]);
 function input(){if(!editor.current)return;const blocks=!!editor.current.querySelector('div,p,br'),value=blocks?editor.current.innerText:editor.current.textContent??'';runs.current=replaceRichText(runs.current,value);const range=blocks?{start:value.length,end:value.length}:offsets(editor.current);if(range)selection.current=range;if(blocks&&!composing.current)render(runs.current,range);}
 function insert(text:string){const root=editor.current;if(!root)return;root.focus();restore(root,selection.current);const selectionObject=globalThis.getSelection();if(!selectionObject?.rangeCount)return;const range=selectionObject.getRangeAt(0);range.deleteContents();const content=globalThis.document.createTextNode(text);range.insertNode(content);range.setStartAfter(content);range.collapse(true);selectionObject.removeAllRanges();selectionObject.addRange(range);input();}
 function applyFormat(patch:(run:RichRun)=>RichRun,range=currentRange()){runs.current=formatRichRange(runs.current,range.start,range.end,patch);render(runs.current,range);selection.current=range;editor.current?.focus();}
 function decoration(key:'underline'|'strikethrough'){
  const range=currentRange(),selected:RichRun[]=[];formatRichRange(runs.current,range.start,range.end,run=>{selected.push(run);return run;});const value=!selected.every(run=>run.decoration[key]);applyFormat(run=>({...run,decoration:{...run.decoration,[key]:value}}),range);
 }
 async function register(variant:string):Promise<string>{
  const id=`font:${variant}`;if(fonts.current[id])return id;
  const result=await api<{font_id:string;operations:Operation[]}>(`/design/fonts/${encodeURIComponent(variant)}/registration`);if(!mounted.current)throw new Error('A edição foi encerrada.');
  for(const operation of result.operations){if(operation.op==='asset.put'){assets.current[operation.asset.id]=operation.asset;operations.current.set(operation.asset.id,operation);}else if(operation.op==='font.put'){fonts.current[operation.font.id]=operation.font;operations.current.set(operation.font.id,operation);}}return result.font_id;
 }
 async function face(kind:'bold'|'italic'|'variant',variantId?:string){
  if(formatting||savingRef.current)return;const range=currentRange(),selected:RichRun[]=[];formatRichRange(runs.current,range.start,range.end,run=>{selected.push(run);return run;});
  const disable=kind==='bold'?selected.every(run=>(fonts.current[run.font_id]?.weight??400)>=600):kind==='italic'?selected.every(run=>fonts.current[run.font_id]?.style==='italic'):false;
  setFormatting(true);setError('');
  try{
   const mapping=new Map<RichRun,string>();
   for(const run of selected){const font=fonts.current[run.font_id];if(!font)throw new Error('Fonte atual indisponível.');if(kind==='variant'){mapping.set(run,await register(variantId!));continue;}
    const weight=kind==='bold'?(disable?run.decoration.bold_restore_weight??400:700):font.weight??400,style=kind==='italic'?(disable?'normal':'italic'):font.style??'normal';
    const existing=Object.values(fonts.current).find(f=>f.family===font.family&&(f.weight??400)===weight&&(f.style??'normal')===style);if(existing){mapping.set(run,existing.id);continue;}
    const variant=families.find(f=>f.family===font.family)?.variants.find(v=>v.weight===weight&&v.style===style);if(!variant)throw new Error(`A família ${font.family} não tem a face ${weight} ${style} disponível.`);mapping.set(run,await register(variant.id));
   }
   await Promise.all([...new Set(mapping.values())].map(loadFont));if(!mounted.current)return;
   let index=0;applyFormat(run=>{const previous=selected[index++],dec={...run.decoration};if(kind==='bold'&&!disable)dec.bold_restore_weight=fonts.current[run.font_id]?.weight??400;else if(kind==='bold'||kind==='variant')delete dec.bold_restore_weight;return{...run,font_id:mapping.get(previous)!,decoration:dec};},range);
  }catch(err){if(mounted.current)setError(err instanceof Error?err.message:'Não foi possível carregar a face.');}
  finally{if(mounted.current)setFormatting(false);}
 }
 async function finish(){if(cancelled.current||savingRef.current||formatting||composing.current)return;savingRef.current=true;setSaving(true);setError('');try{await Promise.all([...new Set(runs.current.map(r=>r.font_id))].map(loadFont));await onCommit({runs:runs.current,operations:[...operations.current.values()]});}catch(err){if(mounted.current){setError(err instanceof Error?err.message:'Não foi possível salvar o texto.');editor.current?.focus();}}finally{savingRef.current=false;if(mounted.current)setSaving(false);}}
 return <div className="design-inline-editor" ref={wrapper}>
  <div className="design-inline-rich-toolbar" role="toolbar" aria-label="Formatação do texto" onPointerDown={event=>{selection.current=currentRange();if((event.target as Element).closest('button'))event.preventDefault();}}>
   <button disabled={saving||formatting} aria-label="Negrito na seleção" title="Negrito · Ctrl+B" onClick={()=>void face('bold')}><b>B</b></button><button disabled={saving||formatting} aria-label="Itálico na seleção" title="Itálico · Ctrl+I" onClick={()=>void face('italic')}><i>I</i></button><button disabled={saving} aria-label="Sublinhar seleção" title="Sublinhar · Ctrl+U" onClick={()=>decoration('underline')}><u>U</u></button><button disabled={saving} aria-label="Tachar seleção" title="Tachado" onClick={()=>decoration('strikethrough')}><s>S</s></button>
   <input type="search" aria-label="Buscar fonte do trecho" placeholder="Buscar fonte…" value={query} onChange={e=>setQuery(e.target.value)} disabled={saving}/>
   <select aria-label="Fonte do trecho selecionado" disabled={saving||formatting||!families.length} defaultValue="" onChange={event=>{void face('variant',event.target.value);event.currentTarget.value='';}}><option value="" disabled>Aplicar fonte ao trecho…</option>{families.filter(f=>f.family.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(f=><optgroup key={f.id} label={f.family}>{f.variants.map(v=><option key={v.id} value={v.id}>{f.family} · {v.weight}{v.style==='italic'?' Itálico':''}</option>)}</optgroup>)}</select>
   <button disabled={saving||formatting} onClick={()=>void finish()}>{saving?'Salvando…':'Concluir'}</button><button disabled={saving} onClick={()=>{cancelled.current=true;onCancel();}}>Cancelar</button>
  </div>
  <div ref={editor} className="design-inline-text design-inline-rich-text" role="textbox" aria-label="Editar texto no canvas" aria-multiline="true" contentEditable={!saving} suppressContentEditableWarning spellCheck
   onInput={input} onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;input();}}
   onBeforeInput={event=>{const native=event.nativeEvent as InputEvent;if(!native.isComposing&&(native.inputType==='insertParagraph'||native.inputType==='insertLineBreak')){event.preventDefault();insert('\n');}}}
   onPaste={event=>{event.preventDefault();insert(event.clipboardData.getData('text/plain'));}} onDrop={event=>{event.preventDefault();insert(event.dataTransfer.getData('text/plain'));}}
   onBlur={event=>{if(event.relatedTarget instanceof Element&&wrapper.current?.contains(event.relatedTarget))return;void finish();}}
   onKeyDown={event=>{event.stopPropagation();if(event.nativeEvent.isComposing)return;const mod=event.ctrlKey||event.metaKey,key=event.key.toLowerCase();if(event.key==='Escape'){event.preventDefault();cancelled.current=true;onCancel();}else if(event.key==='Enter'){event.preventDefault();if(mod)void finish();else insert('\n');}else if(mod&&['b','i','u'].includes(key)){event.preventDefault();if(key==='u')decoration('underline');else void face(key==='b'?'bold':'italic');}}}
   style={{width:node.frame.w,height:node.frame.h,transformOrigin:'0 0',transform:`matrix(${matrix.join(',')})`,lineHeight:node.text.line_height??1.2,textAlign:node.text.align??'left',whiteSpace:node.text.wrap===false?'pre':'pre-wrap',minWidth:24/scale,minHeight:24/scale}}/>
  {error&&<div className="design-text-error" role="alert">{error}</div>}
 </div>;
}
