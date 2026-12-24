import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VIDEO_TEMPLATES_CATALOG } from '@t-capcut/presets';
import { TCapCutEngineServer } from '../server.js';

test('template library survives a Studio port change, rejects invalid files and deletes by id', async () => {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'tcapcut-recipe-test-'));
  const options={projectRoot:path.resolve('../..'),dataDir};
  const t={...VIDEO_TEMPLATES_CATALOG[0], id:'tpl_custom_test',previewVideoUrl:undefined,previewPosterUrl:undefined};
  const start=async()=>{
    const server = new TCapCutEngineServer(options);
    const {url}=await server.start(0);
    const endpoint=url+'/api/templates/recipes';
    const headers={'X-TCapCut-Token':server.sessionToken,'Content-Type':'application/json'};
    const post=(value:unknown)=>fetch(endpoint,{method:'POST',headers,body:JSON.stringify(value)});
    return {server,endpoint,headers,post};
  };
  const first=await start();
  try{
    assert.ok([401,403].includes((await fetch(first.endpoint)).status));
    assert.equal((await first.post({...t,slots:[]})).status,400);
    assert.equal((await first.post({...t,previewVideoUrl:'https://example.org/video'})).status,400);
    assert.equal((await first.post(t)).status,200);
    assert.equal((await first.post(t)).status,200);
  } finally {await first.server.stop();}
  const {server,endpoint,headers}=await start();
  try {
    const read=async()=> (await (await fetch(endpoint,{headers})).json() as {templates:unknown[]}).templates;
    assert.deepEqual(await read(),[JSON.parse(JSON.stringify(t))]);
    assert.equal((await fetch(endpoint+'/'+t.id,{method:'DELETE',headers})).status,200);
    assert.deepEqual(await read(),[]);
  } finally {await server.stop();fs.rmSync(dataDir,{recursive:true,force:true});}
});

import { parseCapCutPage, parseExternalJsonTemplate, validateCapCutUrl } from '../capcut-sync.js';

test('CapCut parser uses the selected template instead of earlier recommendations',()=>{
  const url=new URL('https://www.capcut.com/template-detail/test/7518540216261496125');
  const sample='<h1 class="template-title">Before</h1>{"title":"Another","templateId":"12345678901","templateDuration":0,"segmentAmount":0},{"title":"Before","templateId":"7518540216261496125","videoRatio":"9:16","segmentAmount":2,"templateDuration":9306}';
  const {template}=parseCapCutPage(sample,url);
  assert.equal(template.name,'Before (CapCut Link)');
  assert.equal(template.slots.length,2);
  assert.equal(template.slots.reduce((n,s)=>n+s.durationUs,0),9306000);
  assert.throws(()=>parseCapCutPage('<h1>Missing</h1>',url));
});

test('CapCut parser falls back to 1 slot when segmentAmount is 0 and validates SSRF boundaries', () => {
  const url = validateCapCutUrl('https://www.capcut.com/vi-vn/template-detail/solo-clip/7598579071844371719');
  const page = '{"templateId":"7598579071844371719","title":"Single &amp; Clean","segmentAmount":0,"templateDuration":4200}';
  const { template } = parseCapCutPage(page, url);
  assert.equal(template.name, 'Single & Clean (CapCut Link)');
  assert.equal(template.slots.length, 1);
  assert.equal(template.slots[0]?.durationUs, 4_200_000);

  assert.throws(() => validateCapCutUrl('http://www.capcut.com/template-detail/a/7598579071844371719'));
  assert.throws(() => validateCapCutUrl('https://evil.example.com/template-detail/a/7598579071844371719'));
  assert.throws(() => validateCapCutUrl('https://user:pass@www.capcut.com/template-detail/a/7598579071844371719'));
  assert.throws(() => validateCapCutUrl('https://www.capcut.com:8443/template-detail/a/7598579071844371719'));
});

test('parseExternalJsonTemplate handles Shotstack, FableCut/OpenCut, and Remotion JSON', () => {
  const shotstack = parseExternalJsonTemplate({
    timeline: {
      tracks: [
        { clips: [{ asset: { type: 'title', text: 'Sale Shock' }, start: 0, length: 2 }] },
        {
          clips: [
            { asset: { type: 'video' }, start: 0, length: 2.5 },
            { asset: { type: 'image' }, start: 2.5, length: 1.5 },
          ],
        },
      ],
    },
    output: { aspectRatio: '9:16' },
  }, 'flash-sale.json');
  assert.ok(shotstack);
  assert.equal(shotstack.slots.length, 2);
  assert.equal(shotstack.slots[0]?.durationUs, 2_500_000);
  assert.equal(shotstack.slots[1]?.durationUs, 1_500_000);
  assert.equal(shotstack.texts[0]?.text, 'Sale Shock');
  assert.equal(shotstack.aspectRatio, '9:16');

  const fable = parseExternalJsonTemplate({
    name: 'Morning Vlog',
    width: 1920,
    height: 1080,
    tracks: [
      { type: 'video', clips: [{ duration: 2.0 }, { durationUs: 1_500_000 }] },
      { type: 'text', clips: [{ text: 'Saigon 6AM', start: 0, duration: 2 }] },
    ],
  });
  assert.ok(fable);
  assert.equal(fable.aspectRatio, '16:9');
  assert.equal(fable.slots.length, 2);
  assert.equal(fable.slots[0]?.durationUs, 2_000_000);
  assert.equal(fable.slots[1]?.durationUs, 1_500_000);
  assert.equal(fable.texts[0]?.text, 'Saigon 6AM');

  const remotion = parseExternalJsonTemplate({
    compositionId: 'SaaSLaunch',
    fps: 30,
    scenes: [
      { title: 'Hook', durationInFrames: 45, caption: 'Fast Builds' },
      { title: 'Metrics', durationMs: 2200 },
    ],
  });
  assert.ok(remotion);
  assert.equal(remotion.slots.length, 2);
  assert.equal(remotion.slots[0]?.durationUs, 1_500_000);
  assert.equal(remotion.texts[0]?.text, 'Fast Builds');

  assert.equal(parseExternalJsonTemplate({ invalid: true }), null);
});
