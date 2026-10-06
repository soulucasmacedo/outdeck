// Render three representative canvases per family without another model/media API call.
const fs=require('node:fs'),crypto=require('node:crypto');
const context=require('./execution.json'),workflow=require('./workflow.json')[0],families=require('./families.json');
const originalBrief=context['Normalizar Briefing'][0].json;
const originalSpec=context['Refinar canvas - Contraste e integridade'][0].json.slides;
const importedSpec=context['Aplicar assets Pexels'][0].json.slides;
const imported=new Map();
for(let i=0;i<originalSpec.length;i++)for(const e of originalSpec[i].elements){
  if(!['image','texture'].includes(e.type))continue;
  const asset=importedSpec[i].elements.find(a=>a.id===e.id);
  if(asset?.storage_key)imported.set(String(e.pexels_photo_id??e.cloudinary_asset_id??e.storage_key),asset);
}
const slides=[],reports=[];
let brief;
const run=(name,input)=>new Function('$input','$items','$',workflow.nodes.find(n=>n.name===name).parameters.jsCode)(
 {first:()=>({json:input}),all:()=>[{json:input}]},name=>context[name]??[],name=>({first:()=>({json:name==='Normalizar Briefing'?brief:context[name]?.[0]?.json??brief})}))[0].json;
for(const [id,F] of Object.entries(families)){
  brief={...originalBrief,design_family:id,reference_family:F,theme_config:{...originalBrief.theme_config,font_display:F.display,font_header:F.body,font_body:F.body}};
  context['Planejador de Narrativa']=[{json:run('Validar copy revisada',context.review_response??context.model_response)}];
  const composed=run('Compor slides - Regras editoriais OutDeck',context['Juntar SVGs'][0].json);
  const refined=run('Refinar canvas - Contraste e integridade',composed);
  const selected=[0,1,4];
  for(const index of selected){
    const s=refined.slides[index];
    s.elements=s.elements.filter(e=>{
      if(!['image','texture'].includes(e.type))return true;
      const asset=imported.get(String(e.pexels_photo_id??e.cloudinary_asset_id??e.storage_key));
      if(!asset)return false;
      Object.assign(e,Object.fromEntries(['storage_key','asset_source','alt_text','photographer','photographer_url','source_url'].filter(k=>asset[k]).map(k=>[k,asset[k]])));
      delete e.pexels_photo_id;delete e.cloudinary_asset_id;
      return true;
    });
    s.elements.find(e=>e.id==='deck-label').text=F.name+' / AMOSTRA DE COMPOSIÇÃO';
    s.slide_index=slides.length;
    reports.push({slide:s.slide_index,family:id,source_slide:index,layout:refined.design_audit.layouts[index].layout});
    slides.push(s);
  }
}
const payload={job_id:crypto.randomUUID(),presentation_title:'OutDeck — sete referências de composição',theme_config:originalBrief.theme_config,slides};
fs.mkdirSync(__dirname+'/review/payloads',{recursive:true});
fs.writeFileSync(__dirname+'/review/payloads/gallery.json',JSON.stringify(payload));
fs.writeFileSync(__dirname+'/review/gallery-index.json',JSON.stringify({job_id:payload.job_id,slides:reports},null,2));
console.log(JSON.stringify({job:payload.job_id,slides:slides.length,families:Object.keys(families)}));
