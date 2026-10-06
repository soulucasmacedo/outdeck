import type { Brief, JobStatus } from './types';
import { answersFromBrief, questionnairePrompt } from './briefing';
export const activeStatuses=new Set<JobStatus>(['QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING']);
export const statusLabels:Record<string,string>={QUEUED:'Na fila',DISPATCHED:'Iniciada',GENERATING_OUTLINE:'Criando roteiro',EXPANDING_SLIDES:'Compondo slides',WAITING_FOR_ASSETS:'Buscando imagens',RENDERING_PPTX:'Renderizando',GENERATING_PREVIEWS:'Gerando prévias',PERSISTING_RESULTS:'Salvando arquivos',COMPLETED:'Concluída',RETRYING:'Nova tentativa',FAILED:'Falhou',CANCELLED:'Cancelada',TIMED_OUT:'Tempo esgotado',draft:'Rascunho',generating:'Em produção',ready:'Pronta',failed:'Falhou'};
export function dateLabel(value?:string|null) {if(!value)return '—';const date=new Date(value);return Number.isNaN(date.valueOf())?'—':new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(date);}
export function bytesLabel(bytes=0) {return bytes>=1024*1024*1024?`${(bytes/1024**3).toFixed(1)} GB`:bytes>=1024*1024?`${(bytes/1024**2).toFixed(1)} MB`:`${Math.round(bytes/1024)} KB`;}
export function progress(value:number){return Math.max(0,Math.min(100,Number(value)||0));}
export function generationErrorMessage(value:string){
  if(/try spacing your requests|too many requests|\b429\b|daily free allocation|out of capacity/i.test(value))return 'O serviço de IA está limitando as solicitações. Seu briefing está salvo. Aguarde ou confira a cota do provedor antes de tentar novamente.';
  return value;
}
export function newBrief(data:Partial<Brief>={},family='auto'):Brief {
  const sourcePalette=data.themeConfig?.brand_palette || {background:String(data.themeConfig?.background_color || 'F4EDE2'),ink:String(data.themeConfig?.brand_ink_color || '382824'),primary:String(data.themeConfig?.accent_color || '7A3444'),secondary:String(data.themeConfig?.secondary_color || 'A96D58')};
  const palette=Object.fromEntries(Object.entries(sourcePalette).map(([key,value])=>[key,String(value).replace(/^#/,'').toUpperCase()])) as typeof sourcePalette;
  return {title:data.title || '',objective:data.objective || '',audience:data.audience || '',keyMessage:data.keyMessage || '',sourceMaterial:data.sourceMaterial || '',callToAction:data.callToAction || '',tone:data.tone || 'Claro e confiante',visualDirection:data.visualDirection || '',slideCount:data.slideCount ?? 8,assets:data.assets || [],questionnaire:answersFromBrief(data),themeConfig:{...data.themeConfig,design_family:family,style_selection:'agent',preserve_brand_palette:true,brand_palette:palette},prompt:data.prompt};
}
export function promptFromBrief(brief:Brief) {
  return [`Título: ${brief.title.trim()}`,`Objetivo: ${brief.objective.trim()}`,`Público: ${brief.audience.trim()}`,`Mensagem central: ${brief.keyMessage.trim()}`,`Tom: ${brief.tone.trim()}`,`Material e fontes fornecidas:\n${brief.sourceMaterial.trim() || 'Sem fontes adicionais. Não inventar estatísticas, depoimentos ou resultados.'}`,`Ação desejada: ${brief.callToAction.trim()}`,`Preferências visuais: ${brief.visualDirection.trim()}`,questionnairePrompt(brief.questionnaire)].filter(Boolean).join('\n\n');
}
