import type {DesignDocument,Operation,Paint} from '@outdeck/design-model';
import {DesignError} from './design-core.js';
import {scenePaint} from './design-scene.js';
const seeds=['Bosque','Oceano','Citrino','Coral','Lavanda','Terracota','Rosa','Aurora','Areia','Jade','Safira','Ameixa','Cobre','Oliva','Gelo','Marfim','Tropical','Vinho','Cobalto','Pêssego','Sálvia','Mostarda','Petróleo','Cereja','Lilás','Caramelo','Turquesa','Âmbar','Orquídea','Grafite'];
const moods=['editorial','noturna','pastel','monocromática','complementar','duotone','terrosa','neon','clássica','vibrante'];
const hue=[140,205,68,12,266,20,335,290,40,160,225,300,27,85,190,45,120,345,235,28,110,48,195,355,280,32,175,37,310,215];
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
const luminance=(hex:string)=>rgb(hex).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
export function contrastRatio(a:string,b:string){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
function hsl(h:number,s:number,l:number){h=((h%360)+360)%360/360;s/=100;l/=100;const a=s*Math.min(l,1-l),f=(n:number)=>{const k=(n+h*12)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));};return '#'+[f(0),f(8),f(4)].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('').toUpperCase();}
function mix(a:string,b:string,t:number){const x=rgb(a),y=rgb(b);return '#'+x.map((v,i)=>Math.round((v*(1-t)+y[i]*t)*255).toString(16).padStart(2,'0')).join('').toUpperCase();}
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export const designPalettes=seeds.flatMap((name,i)=>moods.map((mood,j)=>{
 const h=hue[i],dark=[1,5,7].includes(j),paper=dark?hsl(h,j===5?55:15,j===7?5:j===5?9:11):hsl(h,j===2?48:j===3?40:18,j===8?95:j===3?96:97),ink=dark?'#FAFAF4':'#141922';
 const accent=hsl(h+(j===4||j===5?180:j===7?65:j===9?30:0),j===6?38:j===3?40:j===5?55:j===8?54:j===2?62:j===9?90:80,j===5?80:dark?68:j===8?33:j===2?77:j===9?52:48);
 let card=dark?mix(paper,accent,.15):mix(paper,accent,j===2?.17:.1),alternate=hsl(h+(j===4||j===3?0:j===9?140:45),j===6?25:45,dark?28:88),muted=mix(ink,paper,.42);
 for(let k=0;k<20&&contrastRatio(muted,paper)<4.5;k++)muted=mix(muted,ink,.15);
 for(let k=0;k<20&&contrastRatio(ink,alternate)<4.5;k++)alternate=mix(alternate,paper,.2);
 for(let k=0;k<20&&contrastRatio(ink,card)<4.5;k++)card=mix(card,paper,.2);
 return {id:`palette-${String(i*10+j+1).padStart(3,'0')}`,name:`${name} ${mood}`,tags:[normalize(name),normalize(mood),dark?'escura dark':'clara light',j===2?'suave pastel':'contraste'],colors:{paper,ink,accent,muted,card,alternate},contrast:Number(contrastRatio(ink,paper).toFixed(2))};
}));
export function searchDesignPalettes(query='',limit=8){const tokens=normalize(query).split(/\s+/).filter(Boolean);return designPalettes.filter(p=>tokens.every(t=>normalize(p.name+' '+p.tags.join(' ')).includes(t))).slice(0,Math.max(1,Math.min(limit,20)));}
export function designPalette(id:string){const palette=designPalettes.find(p=>p.id===id);if(!palette)throw new DesignError(404,'DESIGN_PALETTE','Escolha uma paleta retornada pelo catálogo.');return palette;}
function solidHex(paint?:Paint|null){if(paint?.type!=='solid')return '';return '#'+paint.color.slice(0,3).map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('').toUpperCase();}
export function applyDesignPalette(document:DesignDocument,id:string,boards:string[],selection:string[]=[]):Operation[]{
 const palette=designPalette(id),operations:Operation[]=[];
 for(const board of document.artboards.filter(b=>boards.includes(b.id))){
  const previous=(board.metadata?.art_direction as any)?.palette??(board.metadata as any)?.design_palette??{};
  const roleFor=(paint?:Paint|null)=>Object.keys(previous).find(key=>String(previous[key]).toUpperCase()===solidHex(paint));
  if(!selection.length)operations.push({op:'artboard.replace',artboard:{...board,background:scenePaint(palette.colors.paper),metadata:{...board.metadata,art_direction:{...((board.metadata?.art_direction as any)??{}),palette:palette.colors},design_palette:palette.colors,palette_id:id}}});
  for(const node of Object.values(document.nodes).filter(n=>n.artboard_id===board.id&&(!selection.length||selection.includes(n.id)))){
   const fills=node.style?.fills?.map(p=>{const role=roleFor(p);return role&&role in palette.colors?scenePaint(palette.colors[role as keyof typeof palette.colors]):p;});
   const patch:any={};if(fills&&JSON.stringify(fills)!==JSON.stringify(node.style?.fills))patch.style={...node.style,fills};
   if(node.kind==='text'){const runs=node.text.runs.map(run=>{const role=roleFor(run.fill);return role&&role in palette.colors?{...run,fill:scenePaint(palette.colors[role as keyof typeof palette.colors])}:run;});if(JSON.stringify(runs)!==JSON.stringify(node.text.runs))patch.text={...node.text,runs};}
   if(Object.keys(patch).length)operations.push({op:'node.update',id:node.id,patch});
  }
 }
 return operations;
}
