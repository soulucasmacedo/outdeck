import type {DesignDocument,Operation} from '@outdeck/design-model';
import type {OutdeckPrincipal} from '../auth.js';
import type {DeliveryInput,DesignArtifact} from './design-delivery.js';
export interface DesignToolContext {
 document:()=>DesignDocument;principal:OutdeckPrincipal;message:string;messageId:string;taskId:string;signal?:AbortSignal;
 target?:string;selection:()=>string[];allowedBoards:()=>string[];
 apply:(operations:Operation[],summary:string)=>Promise<{changed:boolean;version:number}>;
 media?:(method:'GET'|'POST',path:string,body?:unknown)=>Promise<any>;
 canImportPhoto?:(id:number)=>boolean;
 providedData?:unknown;syntheticConsent?:{message_id:string;artboard_id:string};
 history?:(action:'undo'|'redo')=>Promise<{changed:boolean;version:number;message:string}>;
 exportDesign?:(input:DeliveryInput)=>Promise<DesignArtifact>;
}
