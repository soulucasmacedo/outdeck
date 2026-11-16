import type {FastifyPluginAsync} from 'fastify';
import {searchDesignFonts,designFontVariant,loadGoogleFontBytes,registerDesignFont,googleFontFamilies,designFontCategories} from '../services/design-fonts.js';
import {DesignError} from '../services/design-core.js';
import {searchDesignPalettes} from '../services/design-palettes.js';
export const designLibraryRoutes:FastifyPluginAsync=async app=>{
 app.addHook('preHandler',async(request,reply)=>{if(process.env.DESIGN_STUDIO_ENABLED!=='1')return reply.code(503).send({error:'DESIGN_STUDIO_DISABLED'});if(!request.principal)return reply.code(401).send({error:'Unauthorized'});});
 app.setErrorHandler((error,request,reply)=>{if(error instanceof DesignError)return reply.code(error.status).send({error:error.code,message:error.message});request.log.error({err:error},'Design library failed');return reply.code(500).send({error:'DESIGN_LIBRARY_FAILED',message:'Não foi possível abrir o recurso de design.'});});
 app.get('/design/fonts',async request=>{const query=request.query as {query?:string;category?:string;limit?:string};return {families:searchDesignFonts(String(query.query??'').slice(0,100),String(query.category??''),query.limit==='all'?googleFontFamilies.length:Number(query.limit)||20),total_families:googleFontFamilies.length,curated_families:catalogCuratedCount(),categories:designFontCategories.map(category=>({...category,count:googleFontFamilies.filter(font=>font.category===category.id).length}))};});
 app.get('/design/fonts/:id/registration',async request=>registerDesignFont((request.params as {id:string}).id));
 app.get('/design/palettes',async request=>({palettes:searchDesignPalettes(String((request.query as any).query??'').slice(0,100),20),total:300}));
 app.get('/design/fonts/:id/file',async(request,reply)=>{const id=(request.params as {id:string}).id;return reply.type('font/ttf').header('Cache-Control','private, max-age=86400').header('X-Content-Type-Options','nosniff').send(await loadGoogleFontBytes(id));});
 app.get('/design/fonts/:id/license',async(request,reply)=>reply.type('text/plain; charset=utf-8').send(designFontVariant((request.params as {id:string}).id).license_text));
};
const catalogCuratedCount=()=>googleFontFamilies.filter(font=>font.curated).length;
