import type { Brief, BriefingAnswers, BrandPalette, StudioConfig } from './types';

export const briefingSteps=['Objetivo','Público','Mensagem','Conteúdo','Visual','Revisão'];
export type Choice={value:string;label:string;hint:string};
export const purposeChoices:Choice[]=[
  {value:'proposal',label:'Propor um projeto',hint:'Apresentar uma solução, um plano ou um projeto-piloto.'},
  {value:'pitch',label:'Convencer e vender',hint:'Defender uma ideia, oferta ou oportunidade.'},
  {value:'training',label:'Ensinar ou treinar',hint:'Explicar um assunto com etapas e exemplos.'},
  {value:'report',label:'Apresentar resultados',hint:'Organizar dados fornecidos e explicar o que eles mostram.'},
  {value:'portfolio',label:'Mostrar um portfólio',hint:'Apresentar trabalhos, experiências ou uma marca.'},
  {value:'other',label:'Outro objetivo',hint:'Descrever uma intenção diferente com suas palavras.'},
];
export const knowledgeChoices:Choice[]=[
  {value:'beginner',label:'Está conhecendo o assunto',hint:'Explicar conceitos e evitar jargões.'},
  {value:'mixed',label:'Tem conhecimentos variados',hint:'Dar contexto e aprofundar os pontos principais.'},
  {value:'experienced',label:'Já domina o assunto',hint:'Ir direto às decisões, detalhes e evidências.'},
];
export const deliveryChoices:Choice[]=[
  {value:'live',label:'Vou apresentar ao vivo',hint:'Apoio visual para a sua fala, com notas de apresentação.'},
  {value:'self_read',label:'Será lida sem apresentador',hint:'Explicações suficientes para entender o PDF sozinho.'},
  {value:'hybrid',label:'As duas situações',hint:'Equilibrar leitura independente e apresentação oral.'},
];
export const contentChoices:Choice[]=[
  {value:'proposal',label:'Ideias ou proposta',hint:'Planos e benefícios devem ser tratados como hipóteses.'},
  {value:'factual',label:'Informações já comprovadas',hint:'Usar apenas os fatos, dados e fontes que você fornecer.'},
  {value:'mixed',label:'Fatos e propostas',hint:'Distinguir o que já aconteceu do que está sendo proposto.'},
];
export const purposeExamples:Record<string,{objective:string;message:string;action:string}>={
  proposal:{objective:'Apresentar um projeto-piloto e conseguir aprovação para a próxima etapa.',message:'Começar com um piloto permite avaliar a proposta antes de ampliar o investimento.',action:'Aprovar o piloto e definir responsáveis e critérios de sucesso.'},
  pitch:{objective:'Apresentar uma solução e ajudar o público a avaliar se ela atende à sua necessidade.',message:'Nossa solução responde a uma necessidade específica do público.',action:'Agendar uma conversa para avaliar a proposta.'},
  training:{objective:'Ensinar os conceitos principais e mostrar como aplicá-los na prática.',message:'Ao compreender o processo, o público consegue aplicar o aprendizado com segurança.',action:'Aplicar o aprendizado no exercício ou na atividade proposta.'},
  report:{objective:'Apresentar os resultados fornecidos e orientar as decisões para a próxima etapa.',message:'Os dados ajudam a entender o cenário e escolher os próximos passos.',action:'Definir as próximas ações a partir dos resultados apresentados.'},
  portfolio:{objective:'Apresentar trabalhos e explicar nossa forma de pensar e executar projetos.',message:'Cada trabalho conecta estratégia, processo e uma entrega coerente.',action:'Entrar em contato para conversar sobre um projeto.'},
  other:{objective:'Explicar o assunto e ajudar o público a tomar uma decisão informada.',message:'Qual é a principal ideia que o público precisa guardar?',action:'Qual será o próximo passo depois da apresentação?'},
};
export function answersFromBrief(data:Partial<Brief>={}):BriefingAnswers {
  const answers:Partial<BriefingAnswers>=data.questionnaire??{};
  const text=(key:keyof BriefingAnswers)=>typeof answers[key]==='string'?answers[key] as string:'';
  const choice=(key:keyof BriefingAnswers,options:Choice[])=>options.some(o=>o.value===text(key))?text(key):'';
  return {presentationType:choice('presentationType',purposeChoices),audienceKnowledge:choice('audienceKnowledge',knowledgeChoices),deliveryContext:choice('deliveryContext',deliveryChoices),contentStatus:choice('contentStatus',contentChoices),duration:text('duration'),audienceQuestions:text('audienceQuestions'),mustInclude:text('mustInclude'),avoid:text('avoid'),successCriteria:text('successCriteria'),brandName:text('brandName'),imageDirection:text('imageDirection')};
}
export function choiceLabel(options:Choice[],value:string){return options.find(o=>o.value===value)?.label||'Não informado';}
export function questionnairePrompt(answers?:BriefingAnswers){
  if(!answers)return '';
  const rows=[
    ['Tipo de apresentação',choiceLabel(purposeChoices,answers.presentationType)],
    ['Familiaridade do público',choiceLabel(knowledgeChoices,answers.audienceKnowledge)],
    ['Situação de uso',choiceLabel(deliveryChoices,answers.deliveryContext)],
    ['Tempo disponível',answers.duration],['Dúvidas e objeções do público',answers.audienceQuestions],
    ['Pontos obrigatórios',answers.mustInclude],['Evitar na apresentação',answers.avoid],
    ['Como avaliar o sucesso',answers.successCriteria],
    ['Natureza do conteúdo',choiceLabel(contentChoices,answers.contentStatus)],
    ['Marca ou organização',answers.brandName],['Direção das imagens',answers.imageDirection],
  ];
  const guidance=answers.deliveryContext==='live'?'Priorizar leitura rápida nos slides e desenvolver explicações nas notas do apresentador.':answers.deliveryContext==='self_read'?'O PDF precisa ser compreensível sem uma fala de apoio. Desenvolver o contexto no conteúdo dos slides.':'Equilibrar leitura independente com explicações nas notas do apresentador.';
  return ['Contexto do briefing guiado:',...rows.filter(([,value])=>value.trim()).map(([label,value])=>`${label}: ${value.trim()}`),guidance,'Não inventar estatísticas, clientes, depoimentos, datas ou resultados. Não usar uma imagem ilustrativa como prova de um caso real. Links fornecidos são referências, não fontes verificadas automaticamente.'].join('\n');
}
export type BriefIssue={step:number;field:string;message:string};
export function validateBrief(brief:Brief,config:StudioConfig,projectId:string,projectName:string,paletteDraft:Record<keyof BrandPalette,string>,projectSaved=false):BriefIssue[]{
  const issues:BriefIssue[]=[];
  const required=(step:number,field:string,value:string,message:string)=>{if(!value.trim())issues.push({step,field,message});};
  const limited=(step:number,field:string,value:string,max:number)=>{if(value.length>max)issues.push({step,field,message:`Use até ${max.toLocaleString('pt-BR')} caracteres neste campo.`});};
  const a=brief.questionnaire??answersFromBrief();
  for(const [step,field,options] of [[0,'presentationType',purposeChoices],[1,'audienceKnowledge',knowledgeChoices],[1,'deliveryContext',deliveryChoices],[3,'contentStatus',contentChoices]] as const){if(!options.some(o=>o.value===a[field]))issues.push({step,field,message:'Escolha a opção que melhor descreve sua apresentação.'});}
  if(projectId==='new'&&!projectSaved)required(0,'projectName',projectName,'Dê um nome ao projeto para organizar esta apresentação.');
  required(0,'title',brief.title,'Escreva um título ou um nome provisório.');
  required(0,'objective',brief.objective,'Descreva o resultado que você quer alcançar.');
  required(1,'audience',brief.audience,'Diga quem vai receber a apresentação.');
  required(2,'keyMessage',brief.keyMessage,'Escreva a ideia principal que o público deve guardar.');
  required(2,'callToAction',brief.callToAction,'Indique o que o público deve fazer ou compreender ao final.');
  for(const [step,field,max] of [[0,'title',255],[0,'objective',2000],[1,'audience',500],[2,'keyMessage',2000],[2,'callToAction',1000],[2,'tone',200],[3,'sourceMaterial',20000],[4,'visualDirection',2000]] as const)limited(step,field,brief[field],max);
  limited(0,'projectName',projectName,200);
  for(const [step,field,max] of [[1,'duration',100],[1,'audienceQuestions',1500],[2,'mustInclude',3000],[2,'avoid',1500],[2,'successCriteria',1500],[4,'brandName',200],[4,'imageDirection',1500]] as const)limited(step,field,a[field],max);
  const min=Math.max(3,config.limits.minSlides),max=Math.min(20,config.limits.maxSlides);
  if(!Number.isInteger(brief.slideCount)||brief.slideCount<min||brief.slideCount>max)issues.push({step:4,field:'slideCount',message:`Escolha um número inteiro entre ${min} e ${max} slides.`});
  for(const key of ['background','ink','primary','secondary'] as const){if(!/^#?[0-9a-f]{6}$/i.test(paletteDraft[key]))issues.push({step:4,field:'color-'+key,message:'Use uma cor hexadecimal com seis dígitos. Ex.: #7A3444.'});}
  if(brief.assets.length>Math.min(8,config.limits.maxAssets))issues.push({step:4,field:'assets',message:`Anexe até ${Math.min(8,config.limits.maxAssets)} imagens.`});
  return issues;
}
