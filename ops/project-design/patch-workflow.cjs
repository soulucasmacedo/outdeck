// Applies a reviewed code package to a fresh private export; does not publish.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const [input,packageFile,output]=process.argv.slice(2);
if(!input||!packageFile||!output)throw new Error('Uso: node patch-workflow.cjs <export-atual> <pacote-de-código> <private/workflow-patched.json>');
const target=path.resolve(output);
if(!target.split(/[\\/]/).includes('private'))throw new Error('O export completo deve ficar em uma pasta private.');
if(path.resolve(input)===target)throw new Error('Preserve o export original; use outro arquivo para a versão modificada.');
const exported=JSON.parse(fs.readFileSync(input,'utf8')),workflow=Array.isArray(exported)?exported[0]:exported;
if(Array.isArray(exported)&&exported.length!==1)throw new Error('Exporte somente o workflow alvo.');
const codePackage=JSON.parse(fs.readFileSync(packageFile,'utf8'));
if(workflow.id!==codePackage.workflow_id||workflow.id!=='outdeckrefv5a1005')throw new Error('Workflow de origem divergente.');
const nodes=new Map(workflow.nodes.map(node=>[node.name,node]));
if(nodes.size!==workflow.nodes.length)throw new Error('O export tem nomes de nós duplicados.');
for(const name of ['Conferir resposta Workers AI - Copy','Conferir resposta Workers AI - Revisão','Resposta Workers AI aprovada - Copy','Resposta Workers AI aprovada - Revisão']) {
  if(!nodes.has(name))throw new Error('Export anterior à recuperação do Workers AI; exporte o workflow atual.');
}
const allowed=new Set(['Normalizar Briefing','Preparar contrato de copy','Validar copy inicial','Preparar revisão de copy','Validar copy revisada','Resolver direção visual','Compor slides - Regras editoriais OutDeck','Refinar canvas - Contraste e integridade','Conferir canvas final']);
if(Object.keys(codePackage.code_nodes??{}).length!==allowed.size)throw new Error('Pacote de código incompleto.');
const before=structuredClone(workflow),changes=[];
for(const [name,code]of Object.entries(codePackage.code_nodes)) {
  const node=nodes.get(name);
  if(!allowed.has(name)||node?.type!=='n8n-nodes-base.code'||typeof node.parameters.jsCode!=='string'||typeof code!=='string')throw new Error('Nó de código ausente ou inválido: '+name);
  new Function('$input','$items','$',code);
  const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
  changes.push({name,before_sha256:hash(node.parameters.jsCode),after_sha256:hash(code)});
  node.parameters.jsCode=code;
}
for(const original of before.nodes) {
  const current=structuredClone(nodes.get(original.name)),previous=structuredClone(original);
  if(allowed.has(original.name)){delete current.parameters.jsCode;delete previous.parameters.jsCode;}
  if(JSON.stringify(current)!==JSON.stringify(previous))throw new Error('Configuração fora do escopo foi alterada: '+original.name);
}
if(JSON.stringify(workflow.connections)!==JSON.stringify(before.connections))throw new Error('Conexões alteradas fora do escopo.');
workflow.versionId=crypto.randomUUID();
for(const key of ['activeVersionId','activeVersion','triggerCount','shared','createdAt','updatedAt'])delete workflow[key];
fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700});
fs.writeFileSync(target,JSON.stringify(exported,null,2),{mode:0o600,flag:'wx'});
console.log(JSON.stringify({workflow_id:workflow.id,changes,connections:'preserved',http_credentials_and_recovery:'preserved',publication:'not_performed'}));
