import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCommand, applyCommands, CommandError, deckFromSnapshot, isKnownCommand, renderSlides, snapshotFromDeck, toEngineScene, Deck } from './index';

const snapshot = {
  version: 'reference-v5',
  theme_config: { aspect_ratio: '16:9', font_display: 'Barlow Condensed', font_header: 'Poppins', font_body: 'Manrope', background_color: 'F4EDE2' },
  design_direction: { family: 'resume_olive' },
  presentation_spec: {
    presentation: { title: 'Linha de teste' },
    slides: [
      { slide_index: 0, layout_type: 'freeform', title: 'Capa', background_color: 'F4EDE2', speaker_notes: '', elements: [
        { id: 'title', type: 'text', text: 'Ação e ênfase', font_role: 'display', font_size: 40, color: '382824', bold: true, italic: false, align: 'left', valign: 'top', margin: 0,
          frame: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, style: { z_index: 2, rotation: 0, opacity: 1 } },
        { id: 'bar', type: 'shape', shape: 'rect', fill_color: '7A3444', frame: { x: 0, y: 0.9, width: 1, height: 0.1 }, style: { z_index: 1 } },
        { id: 'chart', type: 'chart', chart_type: 'bar', categories: ['a', 'b'], series: [{ name: 's', values: [1, 2] }], frame: { x: 0.6, y: 0.3, width: 0.3, height: 0.4 }, style: {} },
      ] },
      { slide_index: 1, layout_type: 'freeform', title: 'Dois', speaker_notes: 'nota', elements: [
        { id: 'dup', type: 'text', text: 'a', font_size: 18, color: '000000', frame: { x: 0, y: 0, width: 0.2, height: 0.1 }, style: {} },
        { id: 'dup', type: 'text', text: 'b', font_size: 18, color: '000000', frame: { x: 0, y: 0.2, width: 0.2, height: 0.1 }, style: {} },
      ] },
    ],
  },
};

const deck = (): Deck => deckFromSnapshot(snapshot);

test('migrates v1 snapshot to EMU frames with stable, unique ids', () => {
  const d = deck();
  assert.equal(d.slides.length, 2);
  assert.deepEqual(d.slides.map((s) => s.id), ['slide-1', 'slide-2']);
  assert.deepEqual(d.slides[0].elements[0].frame, { x: 1219200, y: 685800, w: 6096000, h: 1371600 });
  assert.deepEqual(d.slides[1].elements.map((e) => e.id), ['dup', 'dup-2']);
  assert.equal(d.title, 'Linha de teste');
});

test('render payload round-trips the original normalized frames', () => {
  const slides = renderSlides(deck());
  assert.deepEqual(slides[0].elements[0].frame, { x: 0.1, y: 0.1, width: 0.5, height: 0.2 });
  assert.equal('user_edited' in slides[0].elements[0], false);
  assert.equal(slides[1].slide_index, 1);
});

test('snapshot written by the editor reloads the same v2 deck', () => {
  const d = deck();
  const edited = applyCommand(d, { type: 'text.set', args: { slide_id: 'slide-1', element_id: 'title', text: 'Novo' } }, 'user').deck;
  assert.deepEqual(deckFromSnapshot(snapshotFromDeck(edited)), edited);
});

test('batch inverse restores the original deck exactly', () => {
  const d = deck();
  const { deck: changed, inverse } = applyCommands(d, [
    { type: 'element.set_frame', args: { slide_id: 'slide-1', element_id: 'title', frame: { x: 10, y: 20, w: 3000000, h: 900000 } } },
    { type: 'slide.add', args: { index: 1, slide: { title: 'Nova', elements: [{ type: 'shape', shape: 'ellipse', frame: { x: 0, y: 0, w: 100, h: 100 } }] } } },
    { type: 'slide.delete', args: { slide_id: 'slide-2' } },
    { type: 'element.reorder', args: { slide_id: 'slide-1', element_id: 'bar', to: 'front' } },
    { type: 'theme.update', args: { patch: { primary_color: '112233' } } },
  ], 'user');
  assert.notDeepEqual(changed, d);
  assert.deepEqual(applyCommands(changed, inverse, 'system').deck, d);
});

test('user edits are flagged; agent cannot touch locked elements', () => {
  const d = deck();
  const edited = applyCommand(d, { type: 'text.set', args: { slide_id: 'slide-1', element_id: 'title', text: 'x' } }, 'user').deck;
  assert.equal(edited.slides[0].elements[0].user_edited, true);
  const locked = applyCommand(d, { type: 'element.update', args: { slide_id: 'slide-1', element_id: 'title', patch: { locked: true } } }, 'user').deck;
  assert.throws(() => applyCommand(locked, { type: 'text.set', args: { slide_id: 'slide-1', element_id: 'title', text: 'y' } }, 'agent'), (err: unknown) => err instanceof CommandError && err.code === 'LOCKED');
  const replaced = applyCommand(locked, { type: 'slide.replace', args: { slide_id: 'slide-1', slide: { title: 'Refeito', elements: [] } } }, 'agent').deck;
  assert.deepEqual(replaced.slides[0].elements.map((e) => e.id), ['title']);
});

test('validation rejects bad input with readable messages', () => {
  const d = deck();
  assert.throws(() => applyCommand(d, { type: 'element.update', args: { slide_id: 'slide-1', element_id: 'title', patch: { color: 'red' } } }, 'agent'), /hexadecimal/);
  assert.throws(() => applyCommand(d, { type: 'element.update', args: { slide_id: 'slide-1', element_id: 'title', patch: { font_size: 200 } } }, 'agent'), /font_size/);
  assert.throws(() => applyCommand(d, { type: 'nope', args: {} }, 'agent'), /desconhecido/);
  assert.throws(() => applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'image', storage_key: 'http://x', frame: { x: 0, y: 0, w: 1, h: 1 } } } }, 'agent'), /storage_key/);
  const clamped = applyCommand(d, { type: 'element.set_frame', args: { slide_id: 'slide-1', element_id: 'bar', frame: { x: -5, y: 0, w: 99999999, h: 10 } } }, 'user').deck;
  assert.deepEqual(clamped.slides[0].elements[1].frame, { x: 0, y: 0, w: 12192000, h: 10 });
});

test('public commands cannot invoke internal inverses or prototype properties', () => {
  const d = deck();
  for (const type of ['slide.restore', 'slide.restore_content', 'constructor', 'toString', '__proto__']) {
    assert.equal(isKnownCommand(type), false);
    for (const actor of ['agent', 'user'] as const) {
      assert.throws(() => applyCommand(d, { type, args: { slide_id: 'slide-1', slide: d.slides[1] } }, actor), CommandError);
    }
  }
  const replaced = applyCommand(d, { type: 'slide.replace', args: { slide_id: 'slide-1', slide: { elements: [] } } }, 'user');
  assert.deepEqual(applyCommands(replaced.deck, replaced.inverse, 'system').deck, d);
});

test('agent cannot delete a slide containing locked content or move a locked slide', () => {
  const d = deck();
  const lockedElement = applyCommand(d, { type: 'element.update', args: { slide_id: 'slide-1', element_id: 'title', patch: { locked: true } } }, 'user').deck;
  assert.throws(() => applyCommand(lockedElement, { type: 'slide.delete', args: { slide_id: 'slide-1' } }, 'agent'), /travados/);
  const lockedSlide = applyCommand(d, { type: 'slide.update', args: { slide_id: 'slide-1', patch: { locked: true } } }, 'user').deck;
  assert.throws(() => applyCommand(lockedSlide, { type: 'slide.move', args: { slide_id: 'slide-1', to_index: 1 } }, 'agent'), /travado/);
});

test('agent cannot change locked content indirectly through the theme or forge user flags', () => {
  const d = deck();
  const locked = applyCommand(d,{type:'element.update',args:{slide_id:'slide-1',element_id:'title',patch:{locked:true}}},'user').deck;
  assert.throws(()=>applyCommand(locked,{type:'theme.update',args:{patch:{font_display:'Anton'}}},'agent'),/travado/);
  assert.throws(()=>applyCommand(d,{type:'element.update',args:{slide_id:'slide-1',element_id:'title',patch:{user_edited:false}}},'agent'),/edição manual/);
  assert.throws(()=>applyCommand(d,{type:'element.add',args:{slide_id:'slide-1',element:{type:'shape',shape:'rect',locked:true,frame:{x:0,y:0,w:100,h:100}}}},'agent'),/Só o usuário/);
  const edited=applyCommand(d,{type:'text.set',args:{slide_id:'slide-1',element_id:'title',text:'Manual'}},'user').deck;
  assert.equal(applyCommand(edited,{type:'text.set',args:{slide_id:'slide-1',element_id:'title',text:'Pedido ao agente'}},'agent').deck.slides[0].elements[0].user_edited,true);
});

test('engine scene maps fonts by role/weight and reports missing textures', () => {
  const { scene, missing } = toEngineScene(deck(), () => undefined);
  const title = scene.slides[0].elements[0];
  assert.equal(title.kind, 'text');
  assert.equal(title.font_id, 2); // Barlow Condensed Bold (display + bold)
  assert.equal(scene.slides[0].elements[2].kind, 'placeholder');
  assert.equal(scene.slides[1].background, 'F4EDE2');
  assert.equal(missing.length, 1);
  assert.match(missing[0], /^chart:/);
  const chart = toEngineScene(deck(), () => undefined).charts[missing[0]];
  assert.deepEqual((chart.element as any).frame, { x: 0, y: 0, width: 0.3, height: 0.4 });
  assert.equal(toEngineScene(deck(), (key) => (key === missing[0] ? 7 : undefined)).scene.slides[0].elements[2].texture_id, 7);
});

test('chart previews use each slide background and invalidate the texture when it changes', () => {
  const d = deck();
  const before = toEngineScene(d, () => undefined);
  d.slides[0].background_color = '151B2A';
  const after = toEngineScene(d, () => undefined);
  assert.notEqual(after.missing[0], before.missing[0]);
  assert.equal((after.charts[after.missing[0]].theme_config.brand_palette as Record<string,string>).background, '151B2A');
});

test('automatic chart finish follows the family in both canvas and export', () => {
  const d = deck();
  d.theme.design_family = 'rounded_brand';
  const preview = toEngineScene(d, () => undefined);
  assert.equal(preview.charts[preview.missing[0]].element.design, 'bold');
  assert.equal(renderSlides(d)[0].elements[2].design, 'bold');
  d.theme.design_family = 'brand_mono';
  assert.equal(renderSlides(d)[0].elements[2].design, 'minimal');
});

test('theme only accepts catalog fonts and known fields; charts are validated', () => {
  const d = deck();
  assert.throws(() => applyCommand(d, { type: 'theme.update', args: { patch: { font_display: 'Inter' } } }, 'agent'), /catálogo/);
  assert.throws(() => applyCommand(d, { type: 'theme.update', args: { patch: { font_heading: 'Poppins' } } }, 'agent'), /não editável/);
  const ok = applyCommand(d, { type: 'theme.update', args: { patch: { font_display: 'Anton' } } }, 'agent').deck;
  assert.equal(ok.theme.font_display, 'Anton');
  const frame = { x: 0, y: 0, w: 5000000, h: 3000000 };
  assert.throws(() => applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'chart', chart_type: 'bar', categories: ['a', 'b'], series: [{ name: 's', values: [1] }], frame } } }, 'agent'), /um valor numérico por categoria/);
  assert.throws(() => applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'chart', chart_type: 'pizza', frame } } }, 'agent'), /chart_type inválido/);
  const added = applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'chart', chart_type: 'doughnut', categories: ['a', 'b'], series: [{ name: 's', values: [3, 1] }], frame } } }, 'agent').deck;
  assert.equal(added.slides[0].elements.at(-1)!.type, 'chart');
  assert.throws(() => applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'chart', chart_type: 'bar', categories: ['a', 'b'], series: [{ name: 's', values: [1, 2] }], frame: { x: 0, y: 6000000, w: 9000000, h: 500000 } } } }, 'agent'), /pequeno demais/);
  assert.throws(() => applyCommand(d, { type: 'element.add', args: { slide_id: 'slide-1', element: { type: 'chart', chart_type: 'bar', categories: ['Clientes'], series: [{ name: 'T3', values: [600] }], frame } } }, 'agent'), /pelo menos 2 categorias/);
});
