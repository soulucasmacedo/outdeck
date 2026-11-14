import assert from 'node:assert/strict';
import test from 'node:test';
import { planArrangement, planNudge, topLevelSelection } from '../src/design/multi-selection.ts';
import { worldBounds } from '../src/design/geometry.ts';
import { resolveShortcut } from '../src/design/shortcuts.ts';

const node=(id,x,y=0)=>({id,kind:'rect',artboard_id:'board',frame:{x,y,w:100,h:100}});
const document=(nodes)=>({artboards:[{id:'board',frame:{x:0,y:0,w:1000,h:800}}],nodes:Object.fromEntries(nodes.map((n)=>[n.id,n]))});
const apply=(doc,ops)=>{for(const op of ops)Object.assign(doc.nodes[op.id],op.patch);};
test('shortcuts distinguish editing actions, modifiers and IME composition',()=>{
  const event=(key,overrides={})=>({key,ctrlKey:false,metaKey:false,altKey:false,shiftKey:false,isComposing:false,...overrides});
  assert.deepEqual(resolveShortcut(event('z',{ctrlKey:true})),{action:'undo'});
  assert.deepEqual(resolveShortcut(event('z',{metaKey:true,shiftKey:true})),{action:'redo'});
  assert.deepEqual(resolveShortcut(event('ArrowLeft',{shiftKey:true})),{action:'nudge',dx:-10,dy:0});
  assert.equal(resolveShortcut(event('Delete',{isComposing:true})),null);
  assert.equal(resolveShortcut(event('ArrowLeft',{altKey:true})),null);
});
test('nudging a child in a rotated group moves it in world coordinates',()=>{
  const group={...node('group',50),kind:'group',frame:{x:50,y:0,w:200,h:200},rotation:90};
  const child={...node('child',20,30),parent_id:'group'};
  const doc=document([group,child]), before=worldBounds(doc,'child');
  apply(doc,planNudge(doc,['child'],10,0));
  const after=worldBounds(doc,'child');
  assert.ok(Math.abs(after.x-before.x-10)<1e-8);assert.ok(Math.abs(after.y-before.y)<1e-8);
  group.locked=true;assert.throws(()=>planNudge(doc,['child'],1,0),/Desbloqueie/);
});
test('alignment and distribution operate on transformed bounds in one batch',()=>{
  const doc=document([node('a',0,20),node('b',200,80),node('c',500,140)]);
  apply(doc,planArrangement(doc,['a','b','c'],'top'));
  assert.deepEqual(Object.values(doc.nodes).map((n)=>n.frame.y),[20,20,20]);
  apply(doc,planArrangement(doc,['a','b','c'],'distribute-x'));
  assert.deepEqual(Object.values(doc.nodes).map((n)=>n.frame.x),[0,250,500]);
  assert.throws(()=>planArrangement(doc,['a','b'],'distribute-y'),/três objetos/);
});
test('nested selections retain only their highest selected ancestor',()=>{
  const a={...node('a',0),kind:'group'},b={...node('b',0),kind:'group',parent_id:'a'},c={...node('c',0),parent_id:'b'};
  const doc=document([a,b,c]);
  assert.deepEqual(topLevelSelection(doc,['a','c']),['a']);
  assert.equal(planNudge(doc,['a','c'],1,0).length,1);
});
