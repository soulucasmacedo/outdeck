import assert from 'node:assert/strict';
import test from 'node:test';
import { isDuplicateClosingAnchor, movePathHandle, pathFromAnchors } from '../src/design/vector-path.ts';
import { nodeWorldTransform } from '../src/design/geometry.ts';

const anchor=(x,y,inX=0,inY=0,outX=0,outY=0)=>({x,y,inX,inY,outX,outY});
const project=(m,p)=>({x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]});
test('pen anchors create editable cubic and closed path commands',()=>{
  const result=pathFromAnchors([anchor(10,20,0,0,20,0),anchor(100,80,-10,0),anchor(50,120)],true);
  assert.deepEqual(result.path.commands.map((c)=>c.op),['move','cubic','line','close']);
  assert.equal(result.path.commands[1].x1,20);
  assert.throws(()=>pathFromAnchors([anchor(0,0)],false),/mais pontos/);
});
test('expanding a rotated path keeps unchanged anchors in the same world position',()=>{
  const n={id:'p',artboard_id:'board',kind:'path',rotation:45,frame:{x:10,y:20,w:100,h:100},path:{commands:[{op:'move',x:0,y:0},{op:'line',x:100,y:100}]}};
  const doc={artboards:[{id:'board',frame:{x:200,y:80,w:500,h:500}}],nodes:{p:n}};
  const before=nodeWorldTransform(doc,'p'), unchanged=project(before,{x:100,y:100}), moved=project(before,{x:-30,y:-20});
  const update=movePathHandle(n,0,'anchor',-30,-20);doc.nodes.p={...n,...update};
  const after=nodeWorldTransform(doc,'p');
  const p0=project(after,update.path.commands[0]),p1=project(after,update.path.commands[1]);
  assert.ok(Math.abs(p0.x-moved.x)<1e-8&&Math.abs(p0.y-moved.y)<1e-8);
  assert.ok(Math.abs(p1.x-unchanged.x)<1e-8&&Math.abs(p1.y-unchanged.y)<1e-8);
});
test('moving the first anchor preserves a closed cubic endpoint and handles',()=>{
  const n={kind:'path',frame:{x:0,y:0,w:100,h:100},path:{commands:[{op:'move',x:10,y:10},{op:'line',x:80,y:10},{op:'cubic',x1:90,y1:20,x2:20,y2:30,x:10,y:10},{op:'close'}]}};
  const result=movePathHandle(n,0,'anchor',20,15);
  assert.deepEqual([result.path.commands[2].x,result.path.commands[2].y,result.path.commands[2].x2,result.path.commands[2].y2],[20,15,30,35]);
});
test('each closed subpath keeps its own starting anchor and closing controls together',()=>{
  const commands=[
    {op:'move',x:10,y:10},{op:'cubic',x1:20,y1:10,x2:20,y2:20,x:10,y:10},{op:'close'},
    {op:'move',x:40,y:40},{op:'cubic',x1:50,y1:40,x2:50,y2:50,x:40,y:40},{op:'close'},
  ];
  assert.equal(isDuplicateClosingAnchor(commands,1),true);
  assert.equal(isDuplicateClosingAnchor(commands,4),true);
  assert.equal(isDuplicateClosingAnchor(commands,3),false);
  const n={kind:'path',frame:{x:0,y:0,w:100,h:100},path:{commands}};
  const first=movePathHandle(n,0,'anchor',12,13);
  assert.deepEqual([first.path.commands[1].x,first.path.commands[1].y,first.path.commands[1].x2,first.path.commands[1].y2],[12,13,22,23]);
  const second=movePathHandle({...n,...first},3,'anchor',44,45);
  assert.deepEqual([second.path.commands[4].x,second.path.commands[4].y,second.path.commands[4].x2,second.path.commands[4].y2],[44,45,54,55]);
  assert.deepEqual([second.path.commands[1].x,second.path.commands[1].y],[12,13]);
});
