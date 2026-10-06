const fs=require('node:fs');
const token=process.env.OUTDECK_API_TOKEN;
if(!token)throw new Error('Missing API token in test container');
const request=async(method,url,body)=>{
  const response=await fetch('http://127.0.0.1:8084'+url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok)throw new Error('API '+response.status+': '+JSON.stringify(result).slice(0,400));return result;
};
const prompt=`Título: Blefaroplastia: um olhar sobre a decisão.
Objetivo: preparar uma conversa informada com profissional qualificado; educação geral, não indicação individual.
Público: adultos que desejam compreender limites, avaliação e perguntas para consulta.
Estilo: campaign_cream. Direção editorial elegante, fotografia natural, títulos completos, corpo legível e grades inspiradas na referência de campanha; sem antes/depois e sem imagens de maquiagem.
Mensagem central: o ponto de partida é esclarecer a queixa, avaliar a saúde ocular e entender riscos, possibilidades e limites individuais. Não há garantia de resultado.
Conteúdo fornecido para oito slides:
1. Abertura: Antes de mudar o olhar, compreenda sua decisão. O material não substitui avaliação individual.
2. Queixa e expectativas: separar o que incomoda, o que se espera discutir e o que precisa de esclarecimento. Fotografias ilustram o tema e não demonstram resultados.
3. Avaliação: relatar condições de saúde e medicamentos ao profissional; discutir motivos e eventual inadequação do procedimento. Não recomendar técnica para um caso específico.
4. Superior e inferior: o NHS descreve a abordagem superior na prega palpebral; a inferior pode envolver incisão abaixo dos cílios ou internamente, conforme avaliação. Não existe plano universal.
5. Riscos e limites: ASPS inclui ressecamento ocular, dificuldade de fechar os olhos, sangramento, infecção, cicatrização desfavorável, alterações visuais e possibilidade de revisão. Não quantificar risco nem prometer autoestima.
6. Recuperação e acompanhamento: a retomada de atividades e o acompanhamento precisam ser discutidos com a equipe e seguem orientação individual. Não inventar prazo fixo nem receitar cuidados ou medicamentos.
7. Perguntas práticas: o que pode ou não ser abordado? Quais riscos importam no meu caso? Como funciona acompanhamento? Quem procurar em caso de intercorrência?
8. Fechamento: levar as dúvidas para consulta, discutir expectativas e decidir sem pressão, depois de compreender riscos e limites.
O único processo a mostrar é: organizar dúvidas → conversar em consulta → compreender alternativas e riscos → decidir com informação. Não transformar uma lista de riscos em cronograma.
Não há estatísticas, resultados, taxas, depoimentos, preços ou dados comparativos fornecidos. Não gerar gráficos quantitativos nem alegações de eficácia.
Fontes para as notas: https://www.nhs.uk/tests-and-treatments/cosmetic-procedures/cosmetic-surgery/eyelid-surgery/ e https://www.plasticsurgery.org/cosmetic-procedures/eyelid-surgery/safety
CTA: preparar perguntas e agendar avaliação com profissional qualificado.`;
(async()=>{
  const presentationId='566637cf-d94a-4778-918d-4f6201455500';
  const result=await request('POST','/api/v1/presentations/'+presentationId+'/generate',{prompt,slideCount:8,language:'pt-BR',tone:'Editorial, acolhedor e informativo',themeConfig:{design_family:process.argv[2]??'campaign_cream'}});
  fs.writeFileSync('/tmp/reference-v4-last-job.json',JSON.stringify(result));
  console.log(JSON.stringify({jobId:result.jobId,presentationId,workflow:'reference-v4'}));
  let previous='';
  for(let i=0;i<110;i++){
    await new Promise(r=>setTimeout(r,8000));
    const data=await request('GET','/api/v1/jobs/'+result.jobId);
    const job=data.job;
    const key=[job.status,job.progressPercentage,job.currentStep].join('|');
    if(key!==previous){console.log(JSON.stringify({status:job.status,progress:job.progressPercentage,step:job.currentStep}));previous=key;}
    if(['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(job.status)){
      console.log(JSON.stringify({status:job.status,error:job.errorMessage??null,files:(data.files??[]).map(f=>({type:f.fileType,size:f.sizeBytes}))}));
      fs.writeFileSync('/tmp/reference-v4-test-result.json',JSON.stringify(data));
      if(job.status!=='COMPLETED')process.exitCode=1;return;
    }
  }
  throw new Error('Test exceeded bounded polling window');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
