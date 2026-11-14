/** Explicit page quantities take precedence over artifact defaults. Articles in
 * a later description ("duas páginas: uma capa e uma página interna") do not
 * replace the quantitative plural. Input may be accented or already normalized. */
export function requestedDesignCount(value:string):number|undefined {
 const text=value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const words:Record<string,number>={um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10,onze:11,doze:12,treze:13,catorze:14,quatorze:14,quinze:15,dezesseis:16,dezasseis:16,dezessete:17,dezassete:17,dezoito:18,dezenove:19,vinte:20};
 const expression=new RegExp('\\b(\\d{1,3}|'+Object.keys(words).join('|')+')\\s+(?:slides?|paginas?|pranchetas?|artes?|pecas?|formatos?|banners?|cartazes|posts?)\\b','g');
 const matches=[...text.matchAll(expression)].map(match=>({value:/^\d+$/.test(match[1])?Number(match[1]):words[match[1]],article:match[1]==='um'||match[1]==='uma'}));
 return matches.filter(match=>!match.article).at(-1)?.value??matches.at(0)?.value;
}
/** A numbered outline ("1. Objetivo … 10. Checklist") in a page-oriented request
 * lists the pages the user expects. Only a sequential list starting at 1 counts,
 * so numbers inside prose, prices or dates are never read as pages. */
export function enumeratedDesignCount(value:string):number|undefined {
 const text=value.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 if(!/\b(?:slides?|paginas?|pranchetas?|apresentacao|deck|carrossel|cards?\s+do\s+carrossel)\b/.test(text))return;
 let next=1;
 for(const match of text.matchAll(/(?:^|\n)[ \t]*(\d{1,2})[.)][ \t]+\S/g))if(Number(match[1])===next)next++;
 return next>2?next-1:undefined;
}
