import fs from 'node:fs';
import {newBrief,promptFromBrief} from './artifacts/studio.mjs';
const brief=newBrief({
 title:'Um piloto para criar com clareza',
 objective:'Apresentar a proposta de um piloto para organizar a produção de conteúdo de um estúdio criativo.',
 audience:'Gestores e profissionais de uma equipe criativa que conhecem o processo em níveis diferentes.',
 keyMessage:'Começar com uma campanha e revisar o processo antes de ampliar a automação.',
 sourceMaterial:'Proposta de um piloto, sem resultados já alcançados. Fluxo proposto: briefing → organização das informações → rascunho → revisão humana → aprovação. O escopo inicial será uma campanha. Não há dados históricos, percentuais, preços, prazos, depoimentos ou cases fornecidos. Critérios a definir: clareza do briefing, quantidade de revisões e qualidade avaliada pela equipe. Os responsáveis e a campanha de teste serão escolhidos após a aprovação.',
 callToAction:'Aprovar o piloto e definir a campanha de teste e os responsáveis pela revisão.',
 tone:'Claro e confiante',
 visualDirection:'Apresentação de estúdio de marca, fotografia editorial natural, títulos expressivos e painéis com bastante respiro.',
 slideCount:8,
 themeConfig:{design_family:'auto',style_selection:'agent',brand_palette:{background:'F4EDE2',ink:'382824',primary:'6B2A40',secondary:'A96D58'}},
 questionnaire:{presentationType:'proposal',audienceKnowledge:'mixed',deliveryContext:'hybrid',contentStatus:'proposal',duration:'De 5 a 10 minutos',audienceQuestions:'Qual o escopo? Quem revisa? Como avaliar a qualidade?',mustInclude:'Escopo de uma campanha, responsáveis a definir e revisão humana.',avoid:'Não prometer percentuais de economia nem apresentar benefícios como resultados comprovados.',successCriteria:'Aprovação de um piloto com critérios de revisão definidos pela equipe.',brandName:'Estúdio Aurora',imageDirection:'Bastidores de criação e trabalho em equipe. Evitar imagens de executivos em poses genéricas.'},
});
fs.writeFileSync(new URL('./artifacts/live-fixture.json',import.meta.url),JSON.stringify({...brief,prompt:promptFromBrief(brief)},null,2));
console.log(JSON.stringify({fixture:'prepared',slideCount:brief.slideCount,questionnaireFields:Object.keys(brief.questionnaire).length}));
