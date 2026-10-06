import { useEffect, useState } from 'react';
import { ArrowDownToLine, ChevronLeft, ChevronRight, Eye, ImageOff, LoaderCircle } from 'lucide-react';
import { downloadBlob } from './api';
import { bytesLabel } from './studio';
import type { GeneratedFile } from './types';

export function usePrivateFile(path?:string|null) {
  const [state,setState]=useState<{path?:string;url?:string;error?:string}>({});
  useEffect(()=>{
    if(!path) return;
    const abort=new AbortController();let objectUrl:string|undefined;
    downloadBlob(path,abort.signal).then(blob=>{if(abort.signal.aborted)return;objectUrl=URL.createObjectURL(blob);setState({path,url:objectUrl});}).catch(error=>{if(!abort.signal.aborted)setState({path,error:error instanceof Error?error.message:'Falha ao abrir arquivo.'});});
    return()=>{abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[path]);
  return state.path===path?state:{};
}
export function PrivateImage({path,alt,className=''}:{path?:string|null;alt:string;className?:string}) {
  const {url,error}=usePrivateFile(path);
  return url?<img className={className} src={url} alt={alt} loading="lazy"/>:<div className={`image-placeholder ${className}`} aria-label={error?'Prévia indisponível':alt}>{path&&!error?<LoaderCircle className="spin" size={24}/>:<ImageOff size={24}/>}<span>{error?'Prévia indisponível':path?'Carregando prévia…':'Ainda sem prévia'}</span></div>;
}
export default function Files({files,title,onError}:{files:GeneratedFile[];title:string;onError:(error:string)=>void}) {
  const [busy,setBusy]=useState<string|null>(null);
  const [index,setIndex]=useState(0);
  const [pdfOpen,setPdfOpen]=useState(false);
  const previews=files.filter(file=>file.fileType==='slide_thumbnail').sort((a,b)=>(a.slideIndex??0)-(b.slideIndex??0));
  const docs=files.filter(file=>file.fileType==='pptx'||file.fileType==='pdf');
  const pdf=docs.find(file=>file.fileType==='pdf');
  const pdfState=usePrivateFile(pdfOpen?pdf?.downloadUrl:null);
  const current=Math.min(index,Math.max(0,previews.length-1));
  async function save(file:GeneratedFile) {
    setBusy(file.id);
    try{const blob=await downloadBlob(file.downloadUrl);const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`${title.replace(/[<>:"/\\|?*]/g,'-')}.${file.fileType}`;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(error){onError(error instanceof Error?error.message:'Não foi possível baixar o arquivo.');}finally{setBusy(null);}
  }
  return <section className="exports"><div className="section-heading compact"><div><span className="eyebrow">ENTREGAS</span><h2>Prévia e arquivos</h2></div>{previews.length>0&&<span className="tag">{previews.length} slides</span>}</div>
    {docs.length>0?<div className="export-buttons">{docs.map(file=><button className="export-button" key={file.id} disabled={busy!==null} onClick={()=>void save(file)}><span className="file-icon">{file.fileType.toUpperCase()}</span><span><strong>{file.fileType==='pptx'?'Apresentação editável':'Documento PDF'}</strong><small>{bytesLabel(file.sizeBytes)}</small></span>{busy===file.id?<LoaderCircle className="spin" size={18}/>:<ArrowDownToLine size={18}/>}</button>)}{pdf&&<button className="button outline" onClick={()=>setPdfOpen(true)}><Eye size={17}/>Abrir PDF</button>}</div>:<div className="empty-inline">Os arquivos aparecerão aqui quando a geração terminar.</div>}
    {previews.length>0&&<div className="slide-viewer"><PrivateImage path={previews[current].downloadUrl} alt={`Slide ${(previews[current].slideIndex??current)+1}: ${title}`} className="main-preview"/><div className="viewer-controls"><button className="icon-button" aria-label="Slide anterior" disabled={current===0} onClick={()=>setIndex(current-1)}><ChevronLeft size={20}/></button><span>Slide {current+1} de {previews.length}</span><button className="icon-button" aria-label="Próximo slide" disabled={current===previews.length-1} onClick={()=>setIndex(current+1)}><ChevronRight size={20}/></button></div><div className="thumbnail-strip">{previews.map((file,i)=><button className={current===i?'selected':''} key={file.id} aria-label={`Abrir slide ${(file.slideIndex??i)+1}`} onClick={()=>setIndex(i)}><PrivateImage path={file.downloadUrl} alt={`Slide ${(file.slideIndex??i)+1}`}/><span>{(file.slideIndex??i)+1}</span></button>)}</div></div>}
    {pdfOpen&&<div className="modal-scrim"><div className="pdf-modal" role="dialog" aria-modal="true" aria-label="Prévia do PDF"><header><h2>{title}</h2><button className="button outline" onClick={()=>setPdfOpen(false)}>Fechar</button></header>{pdfState.error?<div className="error">{pdfState.error}</div>:pdfState.url?<iframe src={pdfState.url} title={`PDF: ${title}`}/>:<div className="empty"><LoaderCircle className="spin"/>Carregando PDF…</div>}</div></div>}
  </section>;
}
