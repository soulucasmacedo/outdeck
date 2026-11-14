export interface DesignConversationTurn { message:string; reply:string }

/** Keep the newest complete turns within a bounded context, in chronological order. */
export function selectConversationHistory(newestFirst:DesignConversationTurn[],maxCharacters=60000):DesignConversationTurn[]{
  const selected:DesignConversationTurn[]=[];
  let used=0;
  for(const item of newestFirst){
    const message=String(item.message??''),reply=String(item.reply??'');
    const size=message.length+reply.length;
    if(used+size>maxCharacters){
      if(!selected.length)selected.push({message:message.slice(-Math.floor(maxCharacters/2)),reply:reply.slice(-Math.floor(maxCharacters/2))});
      break;
    }
    selected.push({message,reply});used+=size;
  }
  return selected.reverse();
}

/** Preserve both the original brief and recent requests as a conversation grows. */
export function extendDesignBrief(previous:string|undefined,message:string):string{
  const combined=[previous,message].filter(Boolean).join('\n');
  if(combined.length<=32000)return combined;
  return `${combined.slice(0,8000)}\n[Parte intermediária do histórico omitida]\n${combined.slice(-23950)}`;
}
