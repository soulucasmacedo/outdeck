import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCommands, marqueeSelection, normalizedRect, replaceRunText } from '../src/design/direct-editing.ts';

const run=(text,font_id='regular',extra={})=>({text,font_id,font_size:32,...extra});
const join=(runs)=>runs.map((r)=>r.text).join('');

test('editing text keeps the style of untouched characters',()=>{
  const runs=[run('Hello ','bold'),run('world')];
  const typed=replaceRunText(runs,'Hello brave world');
  assert.equal(join(typed),'Hello brave world');
  assert.deepEqual(typed.map((r)=>[r.text,r.font_id]),[['Hello brave ','bold'],['world','regular']]);
  const replaced=replaceRunText(runs,'Hello there');
  assert.deepEqual(replaced.map((r)=>[r.text,r.font_id]),[['Hello ','bold'],['there','regular']]);
  const atStart=replaceRunText(runs,'Oi, Hello world');
  assert.deepEqual(atStart.map((r)=>[r.text,r.font_id]),[['Oi, Hello ','bold'],['world','regular']]);
  const across=replaceRunText(runs,'Help world');
  assert.equal(join(across),'Help world');
  assert.equal(across[0].font_id,'bold');
  assert.equal(replaceRunText(runs,'Hello world'),runs);
});

test('editing a single run and repeated characters stays exact',()=>{
  assert.deepEqual(replaceRunText([run('aaaa')],'aaaaa'),[run('aaaaa')]);
  assert.deepEqual(replaceRunText([run('linha um')],'linha um\nlinha dois'),[run('linha um\nlinha dois')]);
  assert.deepEqual(replaceRunText([run('abc','a',{fill:{type:'solid'}}),run('def','a',{fill:{type:'solid'}})],'abXdef'),[run('abXdef','a',{fill:{type:'solid'}})]);
  assert.deepEqual(replaceRunText([run('texto')],''),[run('')]);
  assert.throws(()=>replaceRunText([],'x'),/estilo/);
});

const node=(id,x,y,extra={})=>({id,kind:'rect',artboard_id:'board',frame:{x,y,w:100,h:100},z_index:1,...extra});
const doc=(nodes,boards=[{id:'board',frame:{x:1000,y:0,w:1000,h:800}}])=>({artboards:boards,nodes:Object.fromEntries(nodes.map((n)=>[n.id,n]))});

test('selection box picks visible, unlocked top-level objects it touches',()=>{
  const d=doc([node('a',0,0,{z_index:1}),node('b',300,0,{z_index:3}),node('c',600,0),node('hidden',50,50,{visible:false}),
    node('locked',50,50,{locked:true}),node('child',10,10,{parent_id:'b'}),node('rotated',0,400,{rotation:45})]);
  const box=normalizedRect({x:1450,y:120},{x:1050,y:50});
  assert.deepEqual(box,{x:1050,y:50,w:400,h:70});
  assert.deepEqual(marqueeSelection(d,box),['b','a']);
  // The rotated square's corners reach beyond its frame.
  assert.deepEqual(marqueeSelection(d,{x:985,y:390,w:5,h:5}),['rotated']);
  assert.deepEqual(marqueeSelection(d,{x:1050,y:50,w:400,h:70},'other'),[]);
  d.artboards[0].locked=true;
  assert.deepEqual(marqueeSelection(d,box),[]);
});

test('command search is accent-insensitive and ranks label prefixes first',()=>{
  const noop=()=>{};
  const commands=[{id:'a',label:'Alinhar à esquerda',group:'Organizar',run:noop},{id:'d',label:'Duplicar',group:'Editar',keywords:'copiar clonar',run:noop},
    {id:'x',label:'Excluir seleção',group:'Editar',run:noop},{id:'off',label:'Desfazer',group:'Histórico',disabled:true,run:noop},{id:'e',label:'Exportar arquivo',group:'Arquivo',run:noop}];
  assert.deepEqual(filterCommands(commands,'').map((c)=>c.id),['a','d','x','e']);
  assert.deepEqual(filterCommands(commands,'selecao').map((c)=>c.id),['x']);
  assert.deepEqual(filterCommands(commands,'ex').map((c)=>c.id),['x','e']);
  assert.deepEqual(filterCommands(commands,'copiar').map((c)=>c.id),['d']);
  assert.deepEqual(filterCommands(commands,'esq').map((c)=>c.id),['a']);
  assert.deepEqual(filterCommands(commands,'desf').map((c)=>c.id),[]);
});
