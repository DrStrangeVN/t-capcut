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

import {parseCapCutPage} from '../capcut-sync.js';
test('CapCut parser uses the selected template instead of earlier recommendations',()=>{
  const url=new URL('https://www.capcut.com/template-detail/test/7518540216261496125');
  const sample='<h1 class="template-title">Before</h1>{"title":"Another","templateId":"12345678901","templateDuration":0,"segmentAmount":0},{"title":"Before","templateId":"7518540216261496125","videoRatio":"9:16","segmentAmount":2,"templateDuration":9306}';
  const {template}=parseCapCutPage(sample,url);
  assert.equal(template.name,'Before (CapCut Link)');
  assert.equal(template.slots.length,2);
  assert.equal(template.slots.reduce((n,s)=>n+s.durationUs,0),9306000);
  assert.throws(()=>parseCapCutPage('<h1>Missing</h1>',url));
});
