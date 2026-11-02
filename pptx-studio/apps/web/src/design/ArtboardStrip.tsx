import type {Artboard,DesignDocument,Node} from '@outdeck/design-model';
import {colorHex} from './types';
const fill=(node:Node)=>node.style?.fills?.[0]?.type==='solid'?colorHex(node.style.fills[0].color):'#dce2d4';
/** Navigation thumbnails are schematic; the active page uses the actual Rust renderer. */
function Thumbnail({document,board}:{document:DesignDocument;board:Artboard}){
 const children=(parent:string|null=null):React.ReactNode=>Object.values(document.nodes).filter(n=>n.artboard_id===board.id&&(n.parent_id??null)===parent&&n.visible!==false).sort((a,b)=>(a.z_index??0)-(b.z_index??0)).map(n=>{
  const {x,y,w,h}=n.frame;
  return <g key={n.id} opacity={n.style?.opacity??1} transform={`translate(${x} ${y}) rotate(${n.rotation??0} ${w/2} ${h/2})`}>
   {n.kind==='group'?children(n.id):n.kind==='text'?<text y={n.text.runs[0]?.font_size??24} fontSize={n.text.runs[0]?.font_size??24} fill={n.text.runs[0]?.fill?.type==='solid'?colorHex(n.text.runs[0].fill.color):'#203229'}>{n.text.runs.map(r=>r.text).join('').slice(0,70)}</text>:n.kind==='ellipse'?<ellipse cx={w/2} cy={h/2} rx={w/2} ry={h/2} fill={fill(n)}/>:<rect width={w} height={h} rx={n.style?.corner_radii?.tl??0} fill={n.kind==='image'?'#b9c5b1':fill(n)}/>}
  </g>;
 });
 return <svg viewBox={`0 0 ${board.frame.w} ${board.frame.h}`} aria-hidden="true"><rect width={board.frame.w} height={board.frame.h} fill={board.background?.type==='solid'?colorHex(board.background.color):'#fff'}/>{children()}</svg>;
}
export default function ArtboardStrip({document,active,onSelect}:{document:DesignDocument;active?:string;onSelect:(id:string)=>void}){
 return <nav className="design-artboard-strip" aria-label="Páginas do design">{document.artboards.map((board,index)=><button key={board.id} aria-label={`Slide ${index+1}: ${board.name}`} aria-current={active===board.id?'page':undefined} onClick={()=>onSelect(board.id)}><span className="design-artboard-number">{String(index+1).padStart(2,'0')}</span><span className="design-artboard-preview"><Thumbnail document={document} board={board}/></span><span className="design-artboard-name">{board.name}</span></button>)}</nav>;
}
