import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VIDEO_TEMPLATES_CATALOG as catalog } from '../packages/presets/dist/templates-catalog.js';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../apps/studio/public', import.meta.url));
const failures=[];
for (const t of catalog) {
  try {
    const file=root+t.previewVideoUrl;
    assert.ok(statSync(root+t.previewPosterUrl).size>256);
    const {streams,format}=JSON.parse(execFileSync('ffprobe',[
      '-v','error','-show_entries','stream=codec_name,width,height,pix_fmt:format=duration','-of','json',file
    ],{encoding:'utf8'}));
    const v=streams.find(s=>s.codec_name==='h264');
    assert.ok(v && v.pix_fmt==='yuv420p' && streams.some(s=>s.codec_name==='aac'));
    const [w,h]=t.aspectRatio.split(':').map(Number);
    assert.ok(Math.abs(v.width/v.height-w/h)<0.01);
    assert.ok(Number(format.duration)>0);
    if(t.id.startsWith('tpl_story_') || t.id.startsWith('tpl_link_')) {
      const duration=t.slots.reduce((sum,s)=>sum+s.durationUs,0)/1e6;
      assert.ok(Math.abs(Number(format.duration)-duration)<0.15, `${format.duration}s vs ${duration}s`);
    }
    execFileSync('ffmpeg',['-v','error','-xerror','-i',file,'-f','null','-'],{stdio:'pipe'});
  } catch(err) { failures.push([t.id,err.message]); }
}
console.log(`Verified ${catalog.length-failures.length}/${catalog.length} preview pairs`);
if(failures.length) {console.error(failures);process.exitCode=1;}
