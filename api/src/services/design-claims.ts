import {DesignError} from './design-core.js';
import type {ScenePlan} from './design-scene.js';

type Claim={kind:'percentage'|'time'|'price'|'date';key:string;display:string};
const words:Record<string,number>={zero:0,um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,catorze:14,quatorze:14,quinze:15,dezesseis:16,dezessete:17,dezoito:18,dezenove:19,vinte:20,trinta:30,quarenta:40,cinquenta:50,sessenta:60,setenta:70,oitenta:80,noventa:90,cem:100};
const spelled='(?:'+Object.keys(words).join('|')+')';
const pair=new RegExp(`\\b(${spelled})(?:\\s+e\\s+(${spelled}))?(?=\\s+(?:por\\s+cento|reais|horas?)\\b)`,'g');
const dateWord=new RegExp(`\\bdia\\s+(${spelled})\\b`,'g');
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(pair,(_,a:string,b:string|undefined)=>String(words[a]+(b?words[b]:0))).replace(dateWord,(_,a:string)=>`dia ${words[a]}`);
/** Extract only claims with an explicit semantic unit. Bare numbers (including
 * dimensions, slide counts and slogans) are never interpreted as business facts. */
export function designFactualClaims(text:string,allowAmbiguousDate=true):Claim[]{
 const input=normalize(text),claims:Claim[]=[];
 const add=(kind:Claim['kind'],key:string,display:string)=>claims.push({kind,key,display:display.trim()});
 for(const match of input.matchAll(/\b(\d{1,3}(?:[.,]\d+)?)\s*(?:%|por\s+cento\b)/g))add('percentage',String(Number(match[1].replace(',','.'))),match[0]);
 for(const match of input.matchAll(/\b([01]?\d|2[0-3])\s*(?:h(?:oras?)?(?:\s*([0-5]\d))?|:([0-5]\d))\b/g))add('time',`${Number(match[1])}:${Number(match[2]??match[3]??0)}`,match[0]);
 for(const match of input.matchAll(/(?:\br\$\s*(\d+(?:[.,]\d{1,2})?)|\b(\d+(?:[.,]\d{1,2})?)\s*reais\b)/g))add('price',String(Number((match[1]??match[2]).replace(',','.'))),match[0]);
 for(const match of input.matchAll(/(?<![\d/.-])\b(?:dia\s+(\d{1,2})\b|(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?\b|(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\b)/g)){
  const months:Record<string,number>={janeiro:1,fevereiro:2,marco:3,abril:4,maio:5,junho:6,julho:7,agosto:8,setembro:9,outubro:10,novembro:11,dezembro:12};
  const day=Number(match[1]??match[2]??match[5]),month=match[3]?Number(match[3]):match[6]?months[match[6]]:0;
  // Bare fractions such as 01/02 commonly denote pagination or aspect ratio.
  // A source may contain an ambiguous date, but generated content needs a
  // calendar cue before treating a two-part fraction as an asserted date.
  if(!allowAmbiguousDate&&match[2]&&match[3]&&!match[4]&&day<=12&&month<=12){
   const before=input.slice(Math.max(0,(match.index??0)-50),match.index);
   if(!/\b(?:data|dia|em|ate|para|pra|aos|abertura|inauguracao|evento|sabado|domingo)\b[^.!?]{0,40}$/.test(before))continue;
  }
  if(day>=1&&day<=31&&month<=12)add('date',`${day}:${month}:${match[4]??''}`,match[0]);
 }
 for(const match of input.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)){const month=Number(match[2]),day=Number(match[3]);if(day>=1&&day<=31&&month>=1&&month<=12)add('date',`${day}:${month}:${match[1]}`,match[0]);}
 return claims;
}

type Contact={kind:'address'|'phone'|'url'|'handle'|'email';key:string;display:string};
const flat=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const compact=(text:string)=>flat(text).replace(/[^a-z0-9@.]+/g,' ').replace(/\bn[o.]?\s*(?=\d)/g,'').replace(/\s+/g,' ').trim();
/** Contact data a model commonly fabricates for a business: street addresses,
 * phones, sites, social handles and e-mails. Each must already appear in a source. */
export function designContactClaims(text:string):Contact[]{
 const claims:Contact[]=[];let rest=text;
 for(const m of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)){claims.push({kind:'email',key:flat(m[0]),display:m[0]});rest=rest.replace(m[0],' ');}
 for(const m of rest.matchAll(/(?<![\w.@])@[A-Za-z0-9_.]{3,30}/g))claims.push({kind:'handle',key:flat(m[0]).replace(/\.+$/,''),display:m[0]});
 for(const m of rest.matchAll(/\b(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+(?:com|net|org|app|io|co|shop|store|site|cafe|online|br)(?:\.br)?)\b/gi))claims.push({kind:'url',key:flat(m[1]),display:m[0]});
 for(const m of rest.matchAll(/(?:\+?55\s*)?\(?\b\d{2}\)?\s*9?\d{4}[-.\s]?\d{4}\b/g)){const digits=m[0].replace(/\D/g,'');if(digits.length>=8)claims.push({kind:'phone',key:digits.slice(-8),display:m[0]});}
 for(const m of rest.matchAll(/\b(?:Rua|R\.|Avenida|Av\.?|Travessa|Tv\.|Alameda|Al\.|Praça|Praca|Estrada|Rodovia|Largo)\s+(?:(?:d[aeo]s?|de)\s+)?[A-ZÀ-Ý][\p{L}]+(?:\s+(?:(?:d[aeo]s?|de)\s+)?[A-ZÀ-Ý][\p{L}]+)*(?:,?\s*(?:n[º°o.]?\s*)?\d{1,5})?/gu))claims.push({kind:'address',key:compact(m[0]).replace(/^(?:r|av|tv|al)\.? /,''),display:m[0]});
 return claims;
}
/** Conservative business-name patterns, not a general named-entity detector.
 * A generic phrase such as "cafeteria de bairro" does not assert a new name. */
export function designBusinessNameClaims(text:string):string[]{
 const names:string[]=[];
 const pattern=/\b(?:Caf[eé]|Cafeteria|Restaurante|Padaria|Pizzaria|Cl[ií]nica|Est[uú]dio|Studio|Sal[aã]o|Hotel)\s+/giu;
 for(const match of text.matchAll(pattern)){
  const tail=text.slice(match.index!+match[0].length).match(/^(?:(?:[dD][aAeEoO][sS]?)\s+)?\p{Lu}[\p{L}\p{M}'’-]*(?:\s+(?:(?:[dD][aAeEoO][sS]?)\s+)?\p{Lu}[\p{L}\p{M}'’-]*){0,5}/u);
  if(!tail)continue;
  if(!/^[dD][aAeEoO][sS]?\s+/u.test(tail[0]))continue;
  const candidate=(match[0]+tail[0]).trim(),suffix=tail[0].replace(/^(?:[dD][aAeEoO][sS]?)\s+/,'');
  // Ignore ordinary lower-case descriptors, meals, and generic category labels.
  if(!/^\p{Lu}/u.test(suffix)||/^(?:cafe da manha|cafeteria de bairro|cafeteria do bairro)$/i.test(flat(candidate)))continue;
  names.push(candidate);
 }
 return names;
}
/** Keep sourced values by kind; an unrelated slide count cannot authorize a
 * discount or time. No brand/offer is inferred from appearance or design rules. */
export function assertFactualClaims(text:string[],sources:string[]):void{
 const known=new Set(sources.flatMap(value=>designFactualClaims(value,true)).map(c=>`${c.kind}:${c.key}`));
 const unsupported:{display:string}[]=text.flatMap(value=>designFactualClaims(value,false)).filter(c=>!known.has(`${c.kind}:${c.key}`));
 const blob=compact(sources.join(' \n ')),digits=sources.join(' ').replace(/\D/g,'');
 for(const claim of text.flatMap(designContactClaims)){
  const ok=claim.kind==='phone'?digits.includes(claim.key):claim.kind==='address'?blob.includes(claim.key.replace(/^(?:rua|avenida|travessa|alameda|praca|estrada|rodovia|largo) /,'')):blob.includes(claim.key);
  if(!ok)unsupported.push(claim);
 }
 for(const name of text.flatMap(designBusinessNameClaims))if(!blob.includes(compact(name)))unsupported.push({display:name});
 if(unsupported.length){const examples=[...new Set(unsupported.map(c=>c.display.trim()))].slice(0,4).join(', ');throw new DesignError(422,'DESIGN_FACT_UNSOURCED',`A proposta contém dados sem origem no pedido (${examples}). Não invente nomes de estabelecimentos, preços, ofertas, horários, datas, endereços, telefones, sites, perfis ou e-mails; preserve dados confirmados e omita o que o usuário não informou (ou pergunte).`);}
}
/** The user explicitly asked for fictional/example data (and did not forbid it). */
export function allowsInventedData(messages:string[]):boolean{
 const text=flat(messages.join(' \n '));
 if(/\bnao\s+(?:invent|use\s+dados?\s+(?:ficticio|de\s+exemplo))|\bsem\s+dados?\s+fictici/.test(text))return false;
 return /\b(?:invent[ae]|inventar|fictici[oa]s?|dados?\s+de\s+exemplo|(?:endereco|telefone|contato|preco|horario)s?\s+de\s+exemplo|placeholder)\b/.test(text);
}
/** One typo-like edit (insertion, deletion or adjacent swap) away from `b`,
 * away from the word ending so plurals and gender inflections are untouched. */
function typoOf(a:string,b:string):boolean{
 if(a===b||Math.abs(a.length-b.length)>1)return false;
 let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;
 const guard=Math.min(a.length,b.length)-2;if(i>=guard)return false;
 if(a.length===b.length)return a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
 return a.length<b.length?a.slice(i)===b.slice(i+1):a.slice(i+1)===b.slice(i);
}
/** Restore the user's own spelling when generated copy misspells a long word
 * the user wrote (e.g. INAGURAÇÃO → INAUGURAÇÃO). Costs no model call. */
export function correctSourceTypos(text:string,sources:string[]):string{
 const words=new Map<string,string>();
 for(const m of sources.join(' ').matchAll(/\p{L}{8,}/gu)){const key=flat(m[0]);if(!words.has(key))words.set(key,m[0].toLowerCase());}
 if(!words.size)return text;
 return text.replace(/\p{L}{8,}/gu,word=>{
  const key=flat(word);if(words.has(key))return word;
  for(const [source,original] of words)if(typoOf(key,source)){
   if(word===word.toUpperCase())return original.toUpperCase();
   return word[0]===word[0].toUpperCase()?original[0].toUpperCase()+original.slice(1):original;
  }
  return word;
 });
}
export function correctSceneTypos<T extends {title:string;artboards:{name:string;nodes:{text?:string}[]}[]}>(scene:T,sources:string[]):T{
 scene.title=correctSourceTypos(scene.title,sources);
 for(const board of scene.artboards){board.name=correctSourceTypos(board.name,sources);for(const node of board.nodes as {text?:string;text_style?:{runs?:unknown}}[]){if(typeof node.text==='string')node.text=correctSourceTypos(node.text,sources);if(Array.isArray(node.text_style?.runs))for(const run of node.text_style.runs as any[])if(run&&typeof run.text==='string')run.text=correctSourceTypos(run.text,sources);}}
 return scene;
}
export function assertSceneFactualClaims(scene:ScenePlan,sources:string[]):void{
 assertFactualClaims([scene.title,scene.direction.concept,scene.direction.imagery,scene.direction.rhythm,...scene.artboards.flatMap(board=>[board.name,board.intent?.thesis??'',...board.nodes.map(node=>node.text??'')])],sources);
}
