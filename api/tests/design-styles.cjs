const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {designCore}=require('../dist/services/design-core.js');
const styles=require('../dist/services/design-styles.js');
test('history intent cannot confuse a redesign request or a negative with redo/undo',()=>{
 assert.equal(styles.historyDesignIntent('Desfaça a última alteração'),'undo');assert.equal(styles.historyDesignIntent('redo'),'redo');assert.equal(styles.historyDesignIntent('Refaça o slide 2'),undefined);assert.equal(styles.historyDesignIntent('Não desfaça nada'),undefined);
});
test('linked styles and component instances preserve text overrides and manual content',async()=>{
 let doc=(await designCore({action:'create',id:randomUUID()})).document;
 const apply=async operations=>{doc=(await designCore({action:'apply',document:doc,base_version:doc.version,transaction_id:randomUUID(),actor:'agent',editable_node_ids:Object.keys(doc.nodes),operations})).document;};
 await apply([{op:'artboard.add',artboard:{id:'p',name:'Test',frame:{x:0,y:0,w:1000,h:800}}},{op:'node.add',node:{id:'master',kind:'group',artboard_id:'p',frame:{x:0,y:0,w:300,h:200}}},{op:'node.add',node:{id:'label',parent_id:'master',kind:'text',artboard_id:'p',frame:{x:20,y:20,w:200,h:100},text:{runs:[{text:'Original',font_id:'font:manrope',font_size:28}]}}}]);
 await apply(styles.defineComponent(doc,'master','Card próprio'));
 await apply(styles.instantiateComponent(doc,'master','p',400,200,{label:{text:'Outra mensagem'}}));
 const instance=Object.values(doc.nodes).find(n=>n.metadata?.component_master_id==='master'),label=Object.values(doc.nodes).find(n=>n.metadata?.component_source?.instance===instance.id&&n.kind==='text');
 assert.equal(label.text.runs[0].text,'Outra mensagem');
 await apply([{op:'node.update',id:'label',patch:{text:{runs:[{text:'Mestre novo',font_id:'font:manrope',font_size:44}]}}}]);
 const sync=styles.synchronizeComponent(doc,'master',['p']);await apply(sync.operations);assert.equal(doc.nodes[label.id].text.runs[0].text,'Outra mensagem');assert.equal(doc.nodes[label.id].text.runs[0].font_size,44);
 await apply(styles.defineStyle(doc,'label','Headline'));await apply(styles.bindDesignStyle(doc,'label',[label.id]));assert.equal(doc.nodes[label.id].text.runs[0].text,'Outra mensagem');
 const update=styles.updateDesignStyle(doc,'label',{}, {font_size:50},['p']);await apply(update.operations);assert.equal(doc.nodes[label.id].text.runs[0].font_size,50);
});
