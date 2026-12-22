import test from 'node:test';
import assert from 'node:assert/strict';
import { VIDEO_TEMPLATES_CATALOG as catalog } from '@t-capcut/presets/templates';
import { fillShots, matchesTemplate, rotateShots, saveTemplateSettings } from '../src/engine/templateWorkflow.ts';

test('search finds Vietnamese keywords regardless of accents and order', () => {
  assert.ok(matchesTemplate(catalog.find(t=>t.id==='tpl_story_tet')!, 'pho tet'));
  assert.ok(matchesTemplate(catalog.find(t=>t.id==='tpl_story_room')!, 'doi phong'));
  assert.equal(matchesTemplate(catalog[0]!, 'khongton tai'), false);
});
test('replace the target, then fill gaps in order, wrapping without overwriting edits', () => {
  const current = {1:'keep',3:'replace'};
  const result = fillShots(current,{1:42,3:33},4,3,['A','B','C','D']);
  assert.deepEqual(result.media, {0:'B',1:'keep',2:'C',3:'A'});
  assert.deepEqual(result.slips, {1:42});
  assert.equal(result.used,3);
  assert.equal(current[3],'replace');
  assert.deepEqual(rotateShots({0:'a',2:'b',3:'c'}, {2:40},4),{media:{0:'b',2:'c',3:'a'},slips:{0:40}});
});
test('custom recipe reopens at the same pace without twice scaling overlays or text',()=>{
  const source = catalog.find(t=>t.slots.some(s=>s.trackRole==='overlay'))!;
  const settings={pacingScale:1.25,lutIntensity:0,musicVolume:0,keepOriginalAudio:true};
  const saved=saveTemplateSettings(source,'Kỷ niệm',{0:'Mới'},settings);
  assert.deepEqual(saved.slots,source.slots);
  assert.deepEqual(saved.defaults,settings);
  assert.equal(saved.previewVideoUrl,undefined);
  assert.equal(saved.previewPosterUrl,undefined);
  assert.equal(saved.texts[0]?.text,'Mới');
});
