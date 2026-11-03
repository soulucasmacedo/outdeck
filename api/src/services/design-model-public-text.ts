/** Provider content is not always a public answer. Keep explicit final text;
 * never expose analysis channels or promote textual tool syntax into actions. */
export function publicDesignModelText(value:unknown):string {
 if(typeof value!=='string')return '';
 let text=value.replace(/<(think|analysis)>[\s\S]*?<\/\1>/gi,'').replace(/<(?:think|analysis)>[\s\S]*$/gi,'').trim();
 if(/<\|(?:channel|meta_sep|start|im_start|call|ghissue)\|>/.test(text)){
  const final=[...text.matchAll(/<\|(?:channel|meta_sep)\|>\s*final\s*<\|(?:end|im_sep)\|>/g)].at(-1);
  if(!final)return '';
  text=text.slice(final.index!+final[0].length).split(/<\|[^|]+\|>/,1)[0].trim();
 }
 return text;
}
