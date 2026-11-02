import { DESIGN_SCHEMA, type DesignDocument, type Node, type NodeBase, type Paint, type Color, type Json, type NodeStyle, type PathData } from './types.js';

export type MigrationWarning={code:string;message:string;node_id?:string;artboard_id?:string};
export type MigrationResult={document:DesignDocument;warnings:MigrationWarning[]};
const PX_PER_EMU=96/914400;
const json=(value:unknown):Json=>JSON.parse(JSON.stringify(value??null)) as Json;
const slug=(value:string)=>value.replace(/[^a-z0-9_.:-]+/gi,'-').slice(0,110)||'unnamed';
const rgba=(value:unknown,alpha=1):Color=>{const s=String(value??'000000').replace(/^#/,'');if(!/^[0-9a-f]{6}$/i.test(s))throw new Error(`Invalid legacy color: ${s}`);return [parseInt(s.slice(0,2),16)/255,parseInt(s.slice(2,4),16)/255,parseInt(s.slice(4,6),16)/255,alpha];};
const solid=(value:unknown,alpha=1):Paint=>({type:'solid',color:rgba(value,alpha)});
const finite=(value:unknown,fallback=0)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
const catalog:Record<string,[string,string?]>={Manrope:['Manrope-Regular.ttf','Manrope-Bold.ttf'],Poppins:['Poppins-Regular.ttf','Poppins-Bold.ttf'],Montserrat:['Montserrat-Regular.ttf','Montserrat-Bold.ttf'],'Barlow Condensed':['BarlowCondensed-Regular.ttf','BarlowCondensed-Bold.ttf'],'DM Serif Display':['DMSerifDisplay-Regular.ttf'],Anton:['Anton-Regular.ttf']};

/** Pure format migration, not a second operation engine. Rust validates the returned document. */
export function migrateDeckV2(input:unknown,options:{id?:string;title?:string}={}):MigrationResult{
  const source=(input as any)?.deck??input as any;
  if(!source||source.schema!=='outdeck.deck/2'||!Array.isArray(source.slides))throw new Error('Expected an outdeck.deck/2 document');
  const warnings:MigrationWarning[]=[];
  const document:DesignDocument={schema:DESIGN_SCHEMA,id:options.id??slug(String(source.id??'imported-design')),title:options.title??String(source.title??'Imported design'),version:0,artboards:[],nodes:{},assets:{},fonts:{},datasets:{},metadata:{migration:{source_schema:'outdeck.deck/2',source_version:source.version??null,source_document:json(source),unit_conversion:'logical_px = EMU * 96 / 914400'}}};
  const registerFont=(family:string,bold=false)=>{
    const files=catalog[family],file=files?.[bold?1:0]??files?.[0];
    const key=`font:${slug(family)}:${bold?700:400}`;if(document.fonts[key])return key;
    const asset=`asset:${key}`;
    document.assets[asset]={id:asset,kind:'font',uri:file?`catalog/${file}`:`legacy-font/${encodeURIComponent(family)}`,media_type:'font/ttf',metadata:{legacy_family:family}};
    document.fonts[key]={id:key,family,asset_id:asset,weight:bold?700:400,style:'normal'};
    if(!file)warnings.push({code:'FONT_UNRESOLVED',message:`Font ${family} was preserved but needs a host asset resolver.`});
    return key;
  };
  registerFont('Manrope');
  const size={w:finite(source.size?.w)*PX_PER_EMU,h:finite(source.size?.h)*PX_PER_EMU};
  if(size.w<=0||size.h<=0)throw new Error('Legacy document has invalid dimensions');
  const used=new Set<string>();const unique=(suggested:string)=>{let v=slug(suggested),n=2;while(used.has(v))v=`${slug(suggested)}-${n++}`;used.add(v);return v;};
  source.slides.forEach((slide:any,index:number)=>{
    const board=unique(String(slide.id??`artboard-${index+1}`));
    document.artboards.push({id:board,name:String(slide.title??slide.name??`Artboard ${index+1}`),frame:{x:index*(size.w+48),y:0,...size},background:solid(slide.background_color??source.theme?.background_color??'FFFFFF'),clip_content:true,locked:Boolean(slide.locked),metadata:{legacy_slide:json(slide),legacy_index:index}});
    for(const element of slide.elements??[]){
      const id=unique(String(element.id??`${board}-node`));
      const frame={x:finite(element.frame?.x)*PX_PER_EMU,y:finite(element.frame?.y)*PX_PER_EMU,w:finite(element.frame?.w,1)*PX_PER_EMU,h:finite(element.frame?.h,1)*PX_PER_EMU};
      const opacity=finite(element.style?.opacity,1);
      const radius=finite(element.corner_radius,element.shape==='round_rect'?0.15:0)*Math.min(frame.w,frame.h);
      const style:NodeStyle={opacity,blend_mode:'normal',fills:[],corner_radii:{tl:radius,tr:radius,br:radius,bl:radius},effects:[]};
      if(element.style?.shadow){const sh=element.style.shadow;const angle=finite(sh.angle)*Math.PI/180;style.effects!.push({type:'shadow',color:rgba(sh.color,finite(sh.opacity,0.3)),blur:finite(sh.blur)*96/72,offset_x:Math.cos(angle)*finite(sh.offset)*96/72,offset_y:Math.sin(angle)*finite(sh.offset)*96/72});}
      const base:NodeBase={id,artboard_id:board,parent_id:null,name:String(element.name??element.id??''),frame,rotation:finite(element.style?.rotation),z_index:Math.round(finite(element.style?.z_index))*2+1,visible:true,locked:Boolean(element.locked),user_edited:Boolean(element.user_edited),style,metadata:{legacy_element:json(element)}};
      const legacy=(reason:string):Node=>{warnings.push({code:'LEGACY_NODE_PRESERVED',message:reason,node_id:id,artboard_id:board});return {...base,kind:'legacy',legacy:{source_type:String(element.type??'unknown'),payload:json(element),warning:reason}};};
      let node:Node;
      if(element.type==='text'){
        const role=element.font_role??'body';const family=String(element.font_face??source.theme?.[role==='display'?'font_display':role==='heading'?'font_header':'font_body']??'Manrope');
        const margin=finite(element.margin)*96/72;
        if(element.fill_color||element.border_color){
          const bgid=unique(`${id}:background`);const bgstyle:NodeStyle={opacity,fills:element.fill_color?[solid(element.fill_color,1-finite(element.fill_transparency)/100)]:[],corner_radii:{tl:radius,tr:radius,br:radius,bl:radius},effects:style.effects};
          if(element.border_color&&element.border_width)bgstyle.stroke={paint:solid(element.border_color),width:finite(element.border_width)*96/72};
          document.nodes[bgid]={...base,id:bgid,name:`${base.name} background`,style:bgstyle,z_index:(base.z_index??1)-1,kind:'rect'};
        }
        if(element.italic)warnings.push({code:'LEGACY_ITALIC_PRESERVED',message:'Italic intent remains in legacy metadata; an italic font asset is required for fidelity.',node_id:id,artboard_id:board});
        node={...base,frame:{x:frame.x+margin,y:frame.y+margin,w:Math.max(0.01,frame.w-2*margin),h:Math.max(0.01,frame.h-2*margin)},style:{opacity,fills:[],effects:[]},kind:'text',text:{runs:[{text:String(element.text??''),font_id:registerFont(family,Boolean(element.bold)),font_size:finite(element.font_size,18)*96/72,fill:solid(element.color??'000000'),letter_spacing:0}],align:element.align??'left',vertical_align:element.valign??'top',line_height:1,wrap:true,overflow:'clip'}};
      }else if(element.type==='shape'){
        style.fills=element.shape==='line'?[]:[solid(element.fill_color??'000000',1-finite(element.fill_transparency)/100)];
        if(element.stroke_color||element.shape==='line')style.stroke={paint:solid(element.stroke_color??element.fill_color??'000000'),width:finite(element.stroke_width,element.shape==='line'?1:0)*96/72};
        if(element.shape==='ellipse')node={...base,kind:'ellipse'};
        else if(element.shape==='rect'||element.shape==='round_rect'){if(element.shape==='rect')style.corner_radii={tl:0,tr:0,br:0,bl:0};node={...base,kind:'rect'};}
        else if(element.shape==='line'||element.shape==='cut_rect'){
          const path:PathData=element.shape==='line'?{commands:[{op:'move',x:0,y:0},{op:'line',x:frame.w,y:frame.h}]}:{commands:[{op:'move',x:0,y:0},{op:'line',x:frame.w-radius,y:0},{op:'line',x:frame.w,y:radius},{op:'line',x:frame.w,y:frame.h},{op:'line',x:0,y:frame.h},{op:'close'}]};node={...base,kind:'path',path};
        }else node=legacy('Unknown legacy shape is preserved for explicit conversion.');
      }else if(element.type==='image'&&element.storage_key){
        const asset=`asset:${id}`;document.assets[asset]={id:asset,kind:'image',uri:String(element.storage_key),media_type:/\.jpe?g$/i.test(element.storage_key)?'image/jpeg':/\.webp$/i.test(element.storage_key)?'image/webp':'image/png',metadata:{legacy_element:json(element)}};
        node={...base,kind:'image',image:{asset_id:asset,fit:element.fit==='contain'?'contain':'cover',treatment:element.treatment==='grayscale'?'grayscale':'original'}};
      }else node=legacy(`${String(element.type)} retained losslessly; this feature requires a declared legacy adapter or conversion.`);
      document.nodes[id]=node;
    }
  });
  if(warnings.length)document.metadata!.migration_warnings=json(warnings);
  return {document,warnings};
}
