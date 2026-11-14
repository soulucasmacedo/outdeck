import assert from 'node:assert/strict';
import test from 'node:test';
import { compareLayers, groupingPreservesOrder, planLayerMove, ungroupingPreservesOrder } from '../src/design/layer-order.ts';

const node=(id,z)=>({id,z_index:z});
test('layer order matches the renderer, including equal z and Unicode IDs',()=>{
  const ids=[node('z',1),node('á',1),node('a',1),node('higher',2)].sort(compareLayers).map((item)=>item.id);
  assert.deepEqual(ids,['a','z','á','higher']);
});
test('grouping refuses interleaved objects and equal-z ties that would change stacking',()=>{
  const siblings=[node('a',1),node('b',2),node('c',3),node('d',4)];
  assert.equal(groupingPreservesOrder(siblings,new Set(['a','c']),node('group',1)),false);
  assert.equal(groupingPreservesOrder(siblings,new Set(['b','c']),node('group',2)),true);
  assert.equal(groupingPreservesOrder([node('a',1),node('b',1),node('c',1)],new Set(['b','c']),node('0',1)),false);
});
test('ungrouping preserves both the child stack and its place among siblings',()=>{
  const siblings=[node('back',1),node('group',2),node('front',5)];
  assert.equal(ungroupingPreservesOrder(siblings,'group',[node('child-1',2),node('child-2',3)]),true);
  assert.equal(ungroupingPreservesOrder(siblings,'group',[node('child-1',2),node('child-2',6)]),false);
});
test('layer moves produce the requested order without touching other artboards',()=>{
  const items=['a','b','c'].map((id,i)=>({id,artboard_id:'board',kind:'rect',z_index:i}));
  const other={id:'other',artboard_id:'other-board',kind:'rect',z_index:0};
  const document={artboards:[{id:'board'}],nodes:Object.fromEntries([...items,other].map((item)=>[item.id,item]))};
  for(const [id,move,expected] of [['a','front',['b','c','a']],['c','back',['c','a','b']],['b','forward',['a','c','b']],['b','backward',['b','a','c']]]){
    const copy=structuredClone(document),ops=planLayerMove(copy,id,move);
    for(const op of ops)Object.assign(copy.nodes[op.id],op.patch);
    assert.deepEqual(Object.values(copy.nodes).filter((n)=>n.artboard_id==='board').sort(compareLayers).map((n)=>n.id),expected);
    assert.equal(copy.nodes.other.z_index,0);
  }
});
test('tied layer indices are normalized atomically and locks are respected',()=>{
  const items=['a','b','c'].map((id)=>({id,artboard_id:'board',kind:'rect',z_index:0}));
  const document={artboards:[{id:'board'}],nodes:Object.fromEntries(items.map((item)=>[item.id,item]))};
  const ops=planLayerMove(document,'a','forward');
  assert.ok(ops.length>1);
  const copy=structuredClone(document);for(const op of ops)Object.assign(copy.nodes[op.id],op.patch);
  assert.deepEqual(Object.values(copy.nodes).sort(compareLayers).map((n)=>n.id),['b','a','c']);
  document.nodes.b.locked=true;
  assert.throws(()=>planLayerMove(document,'a','forward'),/Desbloqueie/);
  assert.throws(()=>planLayerMove(document,'b','front'),/Desbloqueie/);
});
