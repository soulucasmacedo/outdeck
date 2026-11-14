import assert from 'node:assert/strict';
import test from 'node:test';
import paper from 'paper';
import { planBoolean } from '../src/design/boolean-path.ts';

const rect=(id,x,z)=>({id,artboard_id:'board',kind:'rect',name:id,z_index:z,frame:{x,y:0,w:100,h:100},style:{fills:[{type:'solid',color:[1,0,0,1]}]}});
const doc=(nodes)=>({artboards:[{id:'board',frame:{x:0,y:0,w:500,h:500}}],nodes:Object.fromEntries(nodes.map((n)=>[n.id,n]))});
function area(node){
  const d=node.path.commands.map((c)=>c.op==='move'?`M${c.x},${c.y}`:c.op==='line'?`L${c.x},${c.y}`:c.op==='cubic'?`C${c.x1},${c.y1} ${c.x2},${c.y2} ${c.x},${c.y}`:c.op==='quadratic'?`Q${c.x1},${c.y1} ${c.x},${c.y}`:'Z').join(' ');
  const scope=new paper.PaperScope();scope.setup(new scope.Size(1,1));const path=new scope.CompoundPath(d);const value=path.children.reduce((sum,child)=>sum+Math.abs(child.area),0);scope.project.remove();return value;
}
test('boolean operations preserve editable closed paths and expected areas',()=>{
  for(const [operation,expected] of [['union',15000],['subtract',5000],['intersect',5000],['exclude',10000]]){
    const result=planBoolean(doc([rect('a',0,0),rect('b',50,1)]),['a','b'],operation);
    assert.equal(result.selectedId,'a');assert.equal(result.operations.length,2);
    const node=result.operations[0].node;assert.equal(node.kind,'path');assert.equal(result.operations[1].id,'b');
    assert.ok(Math.abs(area(node)-expected)<.01,`${operation}: ${area(node)}`);
    assert.ok(node.path.commands.some((c)=>c.op==='close'));
  }
});
test('empty intersection removes both inputs and unsupported cases fail explicitly',()=>{
  const empty=planBoolean(doc([rect('a',0,0),rect('b',200,1)]),['a','b'],'intersect');
  assert.deepEqual(empty.operations.map((op)=>op.op),['node.remove','node.remove']);
  const locked=rect('b',50,1);locked.locked=true;
  assert.throws(()=>planBoolean(doc([rect('a',0,0),locked]),['a','b'],'union'),/desbloqueados/);
  const intervening=rect('c',30,1);const top=rect('b',50,2);
  assert.throws(()=>planBoolean(doc([rect('a',0,0),intervening,top]),['a','b'],'union'),/lado a lado/);
  const open={...rect('b',50,1),kind:'path',path:{commands:[{op:'move',x:0,y:0},{op:'line',x:10,y:10}]}};
  assert.throws(()=>planBoolean(doc([rect('a',0,0),open]),['a','b'],'union'),/Feche/);
});
test('subtraction keeps a hole in the editable result',()=>{
  const inside=rect('b',25,1);inside.frame={x:25,y:25,w:50,h:50};
  const node=planBoolean(doc([rect('a',0,0),inside]),['a','b'],'subtract').operations[0].node;
  const d=node.path.commands.map((c)=>c.op==='move'?`M${c.x},${c.y}`:c.op==='line'?`L${c.x},${c.y}`:c.op==='cubic'?`C${c.x1},${c.y1} ${c.x2},${c.y2} ${c.x},${c.y}`:'Z').join(' ');
  const scope=new paper.PaperScope();scope.setup(new scope.Size(1,1));const path=new scope.CompoundPath(d);path.fillRule='evenodd';
  assert.equal(path.contains(new scope.Point(10,10)),true);assert.equal(path.contains(new scope.Point(50,50)),false);scope.project.remove();
});
test('rounded rectangles remain curved when combined',()=>{
  const a=rect('a',0,0),b=rect('b',50,1);a.style.corner_radii={tl:20,tr:10,br:15,bl:5};b.style.corner_radii={tl:12,tr:12,br:12,bl:12};
  const node=planBoolean(doc([a,b]),['a','b'],'union').operations[0].node;
  assert.equal(node.kind,'path');assert.ok(node.path.commands.some((command)=>command.op==='cubic'));
  assert.ok(area(node)>10000&&area(node)<15000);
});
test('rotated ellipses are combined in their parent coordinate system',()=>{
  const a={...rect('a',0,0),kind:'ellipse',frame:{x:0,y:0,w:100,h:40},rotation:90};
  const b=rect('b',40,1);b.frame={x:40,y:0,w:20,h:20};
  const node=planBoolean(doc([a,b]),['a','b'],'union').operations[0].node;
  assert.ok(Math.abs(node.frame.x-30)<.01&&Math.abs(node.frame.y+30)<.01);
  assert.ok(Math.abs(node.frame.w-40)<.01&&Math.abs(node.frame.h-100)<.01);
  assert.ok(node.path.commands.some((command)=>command.op==='cubic'));
});
