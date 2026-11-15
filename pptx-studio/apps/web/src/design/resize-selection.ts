import {scaleNodeContents,TEXT_SIZING_KEY,type DesignDocument,type Frame,type Node} from '@outdeck/design-model';
// A group carries all descendants; every local frame is scaled exactly once.
export function resizeSelection(document:DesignDocument,id:string,frame:Frame,reflow=false):Record<string,Node>{
 const root=document.nodes[id];if(!root)return {};
 const children=new Map<string,Node[]>();for(const node of Object.values(document.nodes))if(node.parent_id){const siblings=children.get(node.parent_id)??[];siblings.push(node);children.set(node.parent_id,siblings);}
 const tree:Node[]=[];const visit=(node:Node)=>{tree.push(node);for(const child of children.get(node.id)??[])visit(child);};visit(root);
 if(tree.length>500||tree.some(node=>node.locked))throw new Error('Desbloqueie os filhos e use grupos com até 500 objetos para redimensionar.');
 const sx=frame.w/root.frame.w,sy=frame.h/root.frame.h,result:Record<string,Node>={};
 for(const node of tree){const target=node===root?frame:{x:node.frame.x*sx,y:node.frame.y*sy,w:Math.max(1,node.frame.w*sx),h:Math.max(1,node.frame.h*sy)};
  if(reflow&&node===root&&node.kind==='text')result[node.id]={...node,frame:target,text:{...node.text,wrap:true},metadata:{...node.metadata,[TEXT_SIZING_KEY]:{version:1,mode:'auto_height'}}};
  else result[node.id]=scaleNodeContents(node,target);
 }return result;
}
