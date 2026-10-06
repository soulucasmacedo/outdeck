const raw=$input.first().json??{};
let body=raw.body??raw;
if(typeof body==='string'){try{body=JSON.parse(body);}catch{body={errors:[{message:'Resposta não estruturada do provedor.'}]};}}
const status=Number(raw.statusCode??200);
const errors=Array.isArray(body.errors)?body.errors:[];
const codes=errors.map(error=>Number(error.code));
const attempt=$runIndex+1;
// Do not send provider failures to the copy editor: there is no copy to repair.
if(codes.includes(3036))throw new Error('[AI_QUOTA_3036] A cota gratuita diária do Cloudflare foi esgotada. A cota é renovada às 21h, horário de Brasília. Seu briefing foi preservado.');
if(status===401||status===403)throw new Error('[AI_ACCESS] O Cloudflare recusou o acesso ao modelo. Confira a autorização e as permissões da integração. Seu briefing foi preservado.');
if(status===429||status>=500||codes.includes(3040)){
 if(attempt>=3)throw new Error('[AI_BUSY] O Cloudflare permaneceu indisponível após três tentativas espaçadas. Seu briefing foi preservado para tentar novamente.');
 const retryAfter=Number(raw.headers?.['retry-after']);
 const delay=Math.min(60,Math.max(attempt===1?15:45,Number.isFinite(retryAfter)?retryAfter:0));
 return [{json:{body,statusCode:status,_outdeck_ai:{retry:true,attempt,delay_seconds:delay,provider_codes:codes}}}];
}
if(status<200||status>=300||body.success===false)throw new Error('[AI_RESPONSE] O Cloudflare não concluiu a solicitação (HTTP '+status+', código '+(codes.join(', ')||'não informado')+'). Seu briefing foi preservado.');
return [{json:{body,statusCode:status,_outdeck_ai:{retry:false,attempt}}}];
