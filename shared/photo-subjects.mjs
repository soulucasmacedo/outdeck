// Small bilingual vocabulary for matching search subjects to localized Pexels descriptions.
// These aliases normalize visible objects; they do not infer clinical facts or use global photos.
const photoSubjectGroups={
 woman:['women','mulher','mulheres'],man:['men','homem','homens'],
 team:['teams','equipe','equipes','grupo','grupos','group','profissionais'],
 office:['offices','escritorio','escritorios'],portrait:['portraits','retrato','retratos'],
 person:['people','pessoa','pessoas'],eye:['eyes','olho','olhos'],
 doctor:['doctors','medico','medica','medicos','medicas'],patient:['patients','paciente','pacientes'],
 consultation:['consultations','consulta','consultas'],product:['products','produto','produtos'],
 architecture:['arquitetura'],building:['buildings','edificio','edificios','predio','predios'],
 creator:['creators','criador','criadora'],photographer:['photographers','fotografo','fotografa'],
 camera:['cameras'],photography:['fotografia','fotografias'],face:['faces','rosto','rostos'],
 skincare:['pele'],care:['cuidados'],cream:['creams','creme','cremes'],
 jar:['jars','pote','potes'],bottle:['bottles','frasco','frascos'],
 ceramic:['ceramics','ceramica','ceramicas'],fashion:['moda','roupa','roupas'],books:['livros','livro'],
 design:['designers'],creative:['criativos','criativo','criativa'],workspace:['workspaces','trabalho'],
 studio:['studios','estudio','estudios','atelier','ateliers','atelie','atelies'],
 warm:['quente'],cozy:['aconchegante'],lighting:['iluminacao','luz'],soft:['suave'],
 meeting:['meetings','reuniao','reunioes'],collaborating:['colaboram','colaborando','colaborativa'],
 interior:['interiors','interiores'],artisan:['artisans','artesao','artesa','artista','artistas','artesanato','craft','crafts','artesanal','artesanais'],
 workshop:['workshops','oficina','oficinas'],table:['tables','mesa','mesas','bancada','bancadas'],
 wood:['wooden','madeira'],tools:['tool','ferramenta','ferramentas'],
 coffee:['cafe','cafes'],beans:['bean','grao','graos'],closeup:['close'],
 food:['comida','alimento','alimentos'],clothing:['clothes','vestuario'],
 fabric:['fabrics','tecido','tecidos'],hands:['hand','mao','maos'],
 flower:['flowers','flor','flores'],plant:['plants','planta','plantas'],
 furniture:['moveis','movel'],glass:['vidro','vidreira'],clay:['argila'],
 packaging:['embalagem','embalagens'],jewelry:['joia','joias','jewellery'],
 sport:['sports','esporte','esportes'],fitness:['academia','gym'],
 nature:['natureza'],landscape:['paisagem','paisagens'],
};
export const photoSubjectAliases=Object.fromEntries(Object.entries(photoSubjectGroups).flatMap(([canonical,aliases])=>aliases.map(alias=>[alias,canonical])));
export function photoSubjectTokens(value){
 return (String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]{3,}/g)??[]).map(token=>photoSubjectAliases[token]??token);
}
