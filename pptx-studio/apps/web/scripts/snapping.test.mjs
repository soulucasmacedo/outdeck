import assert from 'node:assert/strict';
import test from 'node:test';
import { selectionBounds, worldBounds } from '../src/design/geometry.ts';
import { snapMove } from '../src/design/snapping.ts';

function fixture(){
  const a={id:'a',artboard_id:'board',kind:'rect',frame:{x:100,y:100,w:100,h:100}};
  const b={id:'b',artboard_id:'board',kind:'rect',frame:{x:320,y:300,w:100,h:100}};
  return {artboards:[{id:'board',frame:{x:0,y:0,w:1000,h:800}}],nodes:{a,b}};
}
test('snapping uses a constant screen tolerance and returns guide coordinates',()=>{
  const document=fixture();
  const close=snapMove(document,['a'],116,50,1);
  assert.equal(close.dx,120);assert.ok(close.guides.some((g)=>g.axis==='x'&&g.position===320));
  const zoomed=snapMove(document,['a'],116,50,2);
  assert.equal(zoomed.dx,116);assert.equal(zoomed.guides.some((g)=>g.axis==='x'),false);
});
test('hidden targets are ignored while locked targets remain useful guides',()=>{
  const document=fixture();document.nodes.b.visible=false;
  assert.equal(snapMove(document,['a'],116,50,1).dx,116);
  document.nodes.b.visible=true;document.nodes.b.locked=true;
  assert.equal(snapMove(document,['a'],116,50,1).dx,120);
});
test('bounds include rotation and world-space artboard offsets',()=>{
  const document=fixture();document.artboards[0].frame.x=100;document.artboards[0].frame.y=50;
  document.nodes.a.frame={x:10,y:20,w:100,h:40};document.nodes.a.rotation=90;
  const b=worldBounds(document,'a');
  for(const [key,value] of Object.entries({x:140,y:40,w:40,h:100}))assert.ok(Math.abs(b[key]-value)<1e-8,`${key}: ${b[key]}`);
});
test('a selected parent carries its child only once',()=>{
  const document=fixture();document.nodes.a.kind='group';document.nodes.b.parent_id='a';
  const parent=worldBounds(document,'a');
  assert.deepEqual(selectionBounds(document,['a','b']),parent);
});
test('nested rotations use the same world transform as the canvas',()=>{
  const document=fixture();
  document.nodes.a={id:'a',artboard_id:'board',kind:'group',frame:{x:50,y:0,w:200,h:200},rotation:90};
  document.nodes.b={id:'b',artboard_id:'board',parent_id:'a',kind:'rect',frame:{x:20,y:30,w:40,h:20}};
  const b=worldBounds(document,'b');
  for(const [key,value] of Object.entries({x:200,y:20,w:20,h:40}))assert.ok(Math.abs(b[key]-value)<1e-8,`${key}: ${b[key]}`);
});
