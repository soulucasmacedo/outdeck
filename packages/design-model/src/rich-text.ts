import type {Node,TextRun} from './types.js';
export const TEXT_SPANS_KEY='outdeck.textSpans';
export const TEXT_SIZING_KEY='outdeck.textSizing';
export type RichRun=TextRun&{decoration:{underline:boolean;strikethrough:boolean;bold_restore_weight?:number}};
export function richTextRuns(node:Extract<Node,{kind:'text'}>):RichRun[]{const spans=node.metadata?.[TEXT_SPANS_KEY] as any;return node.text.runs.map((run,i)=>({...structuredClone(run),decoration:{underline:spans?.version===1&&spans.runs?.[i]?.underline===true,strikethrough:spans?.version===1&&spans.runs?.[i]?.strikethrough===true,...(typeof spans?.runs?.[i]?.bold_restore_weight==='number'?{bold_restore_weight:spans.runs[i].bold_restore_weight}:{})}}));}
export function richTextPatch(node:Extract<Node,{kind:'text'}>,runs:RichRun[]){return{text:{...node.text,runs:runs.map(({decoration:_,...run})=>run)},metadata:{...node.metadata,[TEXT_SPANS_KEY]:{version:1,runs:runs.map(run=>run.decoration)}}};}
function merge(runs:RichRun[]):RichRun[]{const result:RichRun[]=[];for(const run of runs){const previous=result[result.length-1];if(previous){const {text:_,...a}=previous,{text:__,...b}=run;if(JSON.stringify(a)===JSON.stringify(b)){previous.text+=run.text;continue;}}result.push({...run,decoration:{...run.decoration}});}return result;}
export function replaceRichText(runs:RichRun[],value:string):RichRun[]{
 if(!runs.length)return [];
 const old=Array.from(runs.map(run=>run.text).join('')),next=Array.from(value);let start=0,end=0;
 while(start<old.length&&start<next.length&&old[start]===next[start])start++;
 while(end<old.length-start&&end<next.length-start&&old[old.length-1-end]===next[next.length-1-end])end++;
 if(start===old.length&&start===next.length)return runs;
 let offset=0,style=runs[0];const before:RichRun[]=[],after:RichRun[]=[];
 for(const run of runs){const chars=Array.from(run.text),length=chars.length;if(offset<start||(start===0&&offset===0))style=run;const prefix=chars.slice(0,Math.max(0,Math.min(length,start-offset))).join(''),suffix=chars.slice(Math.max(0,Math.min(length,old.length-end-offset))).join('');if(prefix)before.push({...run,text:prefix});if(suffix)after.push({...run,text:suffix});offset+=length;}
 const insert=next.slice(start,next.length-end).join(''),result=[...before,...(insert?[{...style,text:insert}]:[]),...after];return merge(result.length?result:[{...style,text:''}]);
}
export function formatRichRange(runs:RichRun[],start:number,end:number,patch:(run:RichRun)=>RichRun):RichRun[]{
 const total=runs.reduce((sum,run)=>sum+run.text.length,0);start=Math.max(0,Math.min(total,start));end=Math.max(start,Math.min(total,end));if(start===end){start=0;end=total;}
 let offset=0;const result:RichRun[]=[];
 for(const run of runs){const left=Math.max(0,start-offset),right=Math.min(run.text.length,end-offset);if(right<=0||left>=run.text.length||right<=left)result.push(run);else{if(left)result.push({...run,text:run.text.slice(0,left)});result.push(patch({...run,text:run.text.slice(left,right),decoration:{...run.decoration}}));if(right<run.text.length)result.push({...run,text:run.text.slice(right)});}offset+=run.text.length;}
 return merge(result);
}
