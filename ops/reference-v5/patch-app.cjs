const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const edit=(file,fn)=>{const p=path.join(root,file);fs.writeFileSync(p,fn(fs.readFileSync(p,'utf8')));};
const replace=(s,a,b)=>{if(!s.includes(a))throw new Error('Missing anchor '+a.slice(0,90));return s.replace(a,b);};
fs.copyFileSync(path.join(__dirname,'families.json'),path.join(root,'api/src/services/reference-families.json'));
edit('api/src/services/studio.ts',s=>s.replace("export const DEFAULT_FAMILY = 'campaign_cream';","export const DEFAULT_FAMILY = 'auto';\nexport const DEFAULT_PALETTE = {background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'};\nexport const referencePipelineVersion = () => /pptx-generate-reference-v5\\/?$/.test(process.env.N8N_WEBHOOK_URL || '') ? 'reference-v5' : 'reference-v4';").replace('/pptx-generate-reference-v4\\/?$/','/pptx-generate-reference-v[45]\\/?$/').replace('designFamily: row.design_family','designFamily: row.result_metadata?.manifest?.theme_config?.design_family || row.design_family'));
edit('api/src/routes/presentations.ts',s=>{
  s=s.replace('DEFAULT_FAMILY, expireStaleJobs','DEFAULT_FAMILY, DEFAULT_PALETTE, referencePipelineVersion, expireStaleJobs').replace("{pipeline:'reference-v4'}","{pipeline:referencePipelineVersion()}");
  const start=s.indexOf('      if (reference) {'),end=s.indexOf('\n\n      const activeResult',start);if(start<0||end<0)throw new Error('family block');
  return s.slice(0,start)+`      if (reference) {
        const theme=inputPayload.themeConfig;
        const family = theme.style_selection==='agent' ? 'auto' : theme.design_family || DEFAULT_FAMILY;
        if (family!=='auto' && !Object.hasOwn(referenceFamilies,family)) {
          await client.query('ROLLBACK'); return reply.code(400).send({message:'Família de composição desconhecida.'});
        }
        if(referencePipelineVersion()==='reference-v4' && family==='auto') {
          await client.query('ROLLBACK'); return reply.code(503).send({message:'A seleção automática aguarda a ativação do novo fluxo.'});
        }
        const supplied=theme.brand_palette || {};
        const palette={background:supplied.background ?? theme.background_color ?? DEFAULT_PALETTE.background,
          ink:supplied.ink ?? theme.brand_ink_color ?? DEFAULT_PALETTE.ink,
          primary:supplied.primary ?? theme.accent_color ?? theme.primary_color ?? DEFAULT_PALETTE.primary,
          secondary:supplied.secondary ?? theme.secondary_color ?? DEFAULT_PALETTE.secondary};
        if(Object.values(palette).some(value=>typeof value!=='string'||!/^#?[0-9a-f]{6}$/i.test(value))) {
          await client.query('ROLLBACK'); return reply.code(400).send({message:'Informe quatro cores válidas em hexadecimal com seis dígitos.'});
        }
        for(const key of Object.keys(palette) as (keyof typeof palette)[]) palette[key]=palette[key].replace(/^#/,'').toUpperCase();
        inputPayload.themeConfig={...theme,design_family:family,style_selection:family==='auto'?'agent':'explicit',preserve_brand_palette:true,
          brand_palette:palette,background_color:palette.background,brand_ink_color:palette.ink,primary_color:palette.primary,accent_color:palette.primary,secondary_color:palette.secondary};
        delete inputPayload.themeConfig.resolved_design_family;
        delete inputPayload.themeConfig.design_direction;
      }`+s.slice(end);
});
edit('api/src/routes/studio.ts',s=>s.replace('DEFAULT_FAMILY, PRESENTATION_SELECT','DEFAULT_FAMILY, DEFAULT_PALETTE, referencePipelineVersion, PRESENTATION_SELECT').replace("pipeline: isReferencePipeline() ? 'reference-v4' : 'legacy', defaultFamily: DEFAULT_FAMILY,","pipeline: isReferencePipeline() ? referencePipelineVersion() : 'legacy', defaultFamily: DEFAULT_FAMILY, selectionMode:'agent', defaultPalette:DEFAULT_PALETTE,").replace("  brand_mono:'Preto e branco, hierarquia de marca e fotografia monocromática.',","  brand_mono:'Hierarquia de marca, fotografia monocromática e alternância de contraste.',").replace("  portfolio_coral:'Coral, composição assimétrica e fotografia com cantos suaves.',","  portfolio_coral:'Composição assimétrica e fotografia com cantos suaves.',").replace("  power_lime:'Preto e lima, títulos condensados e fotografia de alto contraste.',","  power_lime:'Títulos condensados, acentos fortes e fotografia de alto contraste.',").replace("  resume_olive:'Creme e oliva, grandes títulos e colunas editoriais.',","  resume_olive:'Grandes títulos e colunas editoriais.',").replace("  fashion_grid:'Creme, grades com divisores e detalhes serifados.',","  fashion_grid:'Grades com divisores e detalhes serifados.',").replace("  campaign_cream:'Bege, marrom e marsala com fotografia e ritmo editorial.',","  campaign_cream:'Fotografia ampla e ritmo editorial de campanha.',").replace("  pitch_orange:'Branco e laranja, fotografia arquitetônica e cantos cortados.',","  pitch_orange:'Fotografia arquitetônica e cantos cortados.',\n  brutal_editorial:'Títulos condensados enormes, painéis retos e fotografia assimétrica.',\n  creator_portfolio:'Portfólio fotográfico, fundos alternados e etapas em cápsulas.',\n  rounded_brand:'Base escura, grandes cartões arredondados e fotografia com respiro.',"));
edit('api/src/routes/internal/processor.ts',s=>{
  s="import { referenceFamilies } from '../../services/studio.js';\n"+s;
  s=replace(s,'      // Update presentation state to ready',`      const resolvedFamily=manifest?.theme_config?.design_family;
      const themeMetadata=typeof resolvedFamily==='string' && Object.hasOwn(referenceFamilies,resolvedFamily)
        ? {resolved_design_family:resolvedFamily,design_direction:{family:resolvedFamily,reason:String(manifest?.design_direction?.reason || '').slice(0,600),selected_by:manifest?.design_direction?.selected_by==='agent'?'agent':'api'}} : {};
      // Preserve the user's requested palette and automatic selection for the next version.
      // Update presentation state to ready`);
  s=replace(s,"SET status = 'ready',\n             active_job_id = NULL,","SET status = 'ready',\n             active_job_id = NULL,\n             theme_config = COALESCE(theme_config,'{}'::jsonb) || $2::jsonb,");
  return replace(s,'        [presentationId]\n      );\n\n      // Insert completion','        [presentationId,JSON.stringify(themeMetadata)]\n      );\n\n      // Insert completion');
});
edit('pptx-studio/apps/web/src/types.ts',s=>s.replace('export type ThemeConfig = {','export type BrandPalette = {background:string;ink:string;primary:string;secondary:string};\nexport type ThemeConfig = {brand_palette?:BrandPalette;style_selection?:\'agent\'|\'explicit\';resolved_design_family?:string;design_direction?:{family:string;reason:string;selected_by:string};').replace('export type StudioConfig = {','export type StudioConfig = {selectionMode?:\'agent\';defaultPalette?:BrandPalette;'));
edit('pptx-studio/apps/web/src/studio.ts',s=>s.replace("family='campaign_cream'","family='auto'").replace("themeConfig:{...data.themeConfig,design_family:data.themeConfig?.design_family || family}","themeConfig:{...data.themeConfig,design_family:family,style_selection:'agent',preserve_brand_palette:true,brand_palette:data.themeConfig?.brand_palette || {background:String(data.themeConfig?.background_color || 'F4EDE2'),ink:String(data.themeConfig?.brand_ink_color || '382824'),primary:String(data.themeConfig?.accent_color || '7A3444'),secondary:String(data.themeConfig?.secondary_color || 'A96D58')}}"));
edit('pptx-studio/apps/web/src/Wizard.tsx',s=>{
  s=s.replace('AssetReference, Brief, Family, Presentation','AssetReference, BrandPalette, Brief, Presentation');
  const a=s.indexOf('export function FamilySample'),b=s.indexOf('function Field',a);if(a<0||b<0)throw new Error('FamilySample');
  s=s.slice(0,a)+`function PalettePreview({palette}:{palette:BrandPalette}) {
  const contrast=(hex:string)=>{const values=hex.replace('#','').match(/.{2}/g)?.map(x=>parseInt(x,16)/255)||[0,0,0];return values.reduce((sum,c,i)=>sum+(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)*[0.2126,0.7152,0.0722][i],0);};
  const inkL=contrast(palette.ink),bgL=contrast(palette.background),ratio=(Math.max(inkL,bgL)+.05)/(Math.min(inkL,bgL)+.05);
  const ink=ratio>=4.5?palette.ink:bgL>.179?'000000':'FFFFFF';
  return <div className="palette-preview" style={{background:'#'+palette.background,color:'#'+ink}}><span>SUA PALETA, NOVAS POSSIBILIDADES</span><strong>Ideias que<br/>ganham forma.</strong><div className="palette-swatches">{Object.values(palette).map((color,i)=><i key={i} style={{background:'#'+color}}/>)}</div><small>O OutDeck escolhe a composição a partir do seu briefing.</small></div>;
}
`+s.slice(b);
  s=s.replace("  const family=config.families.find(f=>f.id===brief.themeConfig.design_family)||config.families[0];","  const palette=brief.themeConfig.brand_palette!;\n  function updateColor(key:keyof BrandPalette,color:string){update('themeConfig',{...brief.themeConfig,design_family:'auto',style_selection:'agent',brand_palette:{...palette,[key]:color.replace('#','').toUpperCase()}});}");
  s=s.replace('Defina a mensagem, escolha uma referência e acompanhe a criação.','Defina a mensagem e as cores. O OutDeck escolhe a composição para sua história.');
  const start=s.indexOf('{step===2&&'),end=s.indexOf('        <AssetPicker',start);if(start<0||end<0)throw new Error('Design panel');
  s=s.slice(0,start)+`{step===2&&<section className="wizard-panel"><div className="panel-heading"><h3>Suas cores. Uma composição surpreendente.</h3><p>O agente escolhe entre dez linguagens visuais conforme o assunto, o público e as imagens. Sua paleta será aplicada ao deck inteiro.</p></div><div className="palette-studio"><PalettePreview palette={palette}/><div className="palette-fields">{([{key:'background',label:'Fundo',hint:'Superfícies claras e cartões.'},{key:'ink',label:'Texto e base escura',hint:'Leitura, contraste e painéis escuros.'},{key:'primary',label:'Destaque',hint:'Títulos, blocos de impacto e chamadas.'},{key:'secondary',label:'Apoio',hint:'Variação dos blocos e detalhes.'}] as const).map(({key,label,hint})=><div className="palette-field" key={key}><label htmlFor={'color-'+key}>{label}</label><div><input id={'color-'+key} type="color" value={'#'+palette[key]} onChange={event=>updateColor(key,event.target.value)}/><input aria-label={label+' em hexadecimal'} key={palette[key]} defaultValue={'#'+palette[key]} pattern="#?[0-9a-fA-F]{6}" maxLength={7} required onBlur={event=>{if(/^#?[0-9a-f]{6}$/i.test(event.target.value))updateColor(key,event.target.value);}}/></div><small>{hint}</small></div>)}</div></div><p className="palette-hint">O refinamento ajusta a cor do texto quando necessário para manter a leitura. As composições não trocam a sua paleta pelas cores das referências.</p><div className="form-grid"><Field label="Quantidade de slides"><input type="number" required min={config.limits.minSlides} max={config.limits.maxSlides} value={brief.slideCount} onChange={event=>update('slideCount',Number(event.target.value))}/></Field><Field label="Preferências de composição (opcional)"><input value={brief.visualDirection} onChange={event=>update('visualDirection',event.target.value)} maxLength={2000} placeholder="Ex.: Retratos, títulos fortes e cartões arredondados"/></Field></div>
`+s.slice(end);
  return s.replace('<FamilySample family={family}/><strong>{family.name}</strong><p>{family.fonts.join(\' + \')}</p>','<PalettePreview palette={palette}/><strong>Composição escolhida pelo OutDeck</strong><p>Direção visual definida a partir do briefing, com suas quatro cores.</p>');
});
edit('pptx-studio/apps/web/src/App.tsx',s=>s.replace('f.id===item.themeConfig.design_family','f.id===(item.themeConfig.resolved_design_family||item.themeConfig.design_family)').replace("?.name||'Versão anterior'","?.name||(item.themeConfig.design_family==='auto'?'Composição automática':'Versão anterior')").replace('f.id===currentPresentation.presentation.themeConfig.design_family','f.id===(currentPresentation.presentation.themeConfig.resolved_design_family||currentPresentation.presentation.themeConfig.design_family)').replace("?.name||'Estilo anterior'","?.name||(currentPresentation.presentation.themeConfig.design_family==='auto'?'Composição automática':'Estilo anterior')"));
edit('pptx-studio/apps/web/src/studio.css',s=>s+`\n/* Palette-first creation: layout selection belongs to the agent. */
.palette-studio{display:grid;grid-template-columns:1fr 1.15fr;gap:24px;margin:22px 0}
.palette-preview{border:1px solid rgba(56,40,36,.15);border-radius:20px;padding:28px;min-height:270px;display:flex;flex-direction:column;gap:20px}
.palette-preview>span{font-size:10px;letter-spacing:.12em;font-weight:700}.palette-preview strong{font-size:36px;line-height:1.08;letter-spacing:-.03em}.palette-preview small{font-size:12px;line-height:1.5;max-width:28ch}
.palette-swatches{display:flex;gap:8px}.palette-swatches i{height:25px;width:38px;border-radius:6px;border:1px solid rgba(0,0,0,.15)}
.palette-fields{display:grid;grid-template-columns:1fr 1fr;gap:18px}.palette-field>label{display:block;font-size:13px;font-weight:650;margin-bottom:8px}.palette-field>div{display:flex;gap:8px;align-items:center}.palette-field input[type=color]{width:46px;height:44px;flex:none;padding:3px;cursor:pointer}.palette-field input:not([type=color]){min-width:0;width:100%;font-family:monospace;text-transform:uppercase}.palette-field small,.palette-hint{font-size:12px;line-height:1.5;color:var(--muted,#766d66)}.palette-field small{display:block;margin-top:7px}.palette-hint{margin:0 0 22px}
@media(max-width:720px){.palette-studio{grid-template-columns:1fr}.palette-preview{min-height:220px}.palette-fields{gap:16px 12px}}
@media(max-width:420px){.palette-fields{grid-template-columns:1fr}}
`);
console.log('API + frontend updated: four palette roles, automatic direction, ten families.');
