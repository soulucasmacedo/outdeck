import {MAX_DESIGN_BRIEF_CHARACTERS} from '@outdeck/design-model';
import {DesignError} from './design-core.js';

export interface DesignConversationTurn { message:string; reply:string }

/** Keep the newest complete turns within a bounded context, in chronological order. */
export function selectConversationHistory(newestFirst:DesignConversationTurn[],maxCharacters=60000):DesignConversationTurn[]{
  const selected:DesignConversationTurn[]=[];
  let used=0;
  for(const item of newestFirst){
    const message=String(item.message??''),reply=String(item.reply??'');
    const size=message.length+reply.length;
    if(used+size>maxCharacters){
      // A source may be longer than the normal context budget. Keep the latest
      // complete turn rather than silently cutting its beginning or middle.
      if(!selected.length)selected.push({message,reply});
      break;
    }
    selected.push({message,reply});used+=size;
  }
  return selected.reverse();
}

/** Preserve supplied content exactly; reaching a limit is an explicit error. */
export function extendDesignBrief(previous:string|undefined,message:string):string{
  if(previous===message||previous?.endsWith('\n'+message))return previous;
  const combined=[previous,message].filter(Boolean).join('\n');
  if(combined.length>MAX_DESIGN_BRIEF_CHARACTERS)throw new DesignError(413,'DESIGN_BRIEF_LIMIT',`O conteúdo desta conversa excede ${MAX_DESIGN_BRIEF_CHARACTERS.toLocaleString('pt-BR')} caracteres. O pedido não foi recortado. Inicie uma nova conversa com o texto que deseja usar.`);
  return combined;
}
