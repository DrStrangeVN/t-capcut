const {chromium,webkit}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs=require('fs'), qa=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'tcapcut-qa-')), assert=require('node:assert/strict');
(async()=>{
console.log('Artifacts',qa);
process.env.TCAPCUT_SKIP_RUNTIME_FILE='1';
const root=process.cwd(),{TCapCutEngineServer}=await import(root+'/packages/engine/dist/server.js');
const server=new TCapCutEngineServer({dataDir:fs.mkdtempSync(qa+'/db-'),projectRoot:root,studioDistDir:root+'/apps/studio/dist',presetsAssetsDir:root+'/packages/presets/assets'});
const {url}=await server.start(0);
const browser=await (process.env.WK?webkit:chromium).launch(process.env.WK?{headless:true,executablePath:process.env.WEBKIT_PATH}:{channel:'chrome',headless:true,args:['--enable-webgl','--use-angle=metal']});
const page=await browser.newPage({viewport:{width:1360,height:880}});
const shot=name=>page.screenshot({path:qa+'/'+name+'.png'});
const click=s=>page.getByText(s,{exact:false}).first().click({timeout:6000});
page.setDefaultTimeout(6000);
page.on('pageerror',e=>console.log('pageerror',e.message.slice(0,200)));
page.on('response',r=>{if(r.status()>=400)console.log('http',r.status(),new URL(r.url()).pathname)});
try{
await page.goto(url);await page.waitForSelector('button');

await click('Khám phá mẫu');await page.waitForSelector('.story-card');await page.locator('.story-cover img').first().evaluate(img=>img.decode());
await shot('gallery');
await click('Theo mẫu CapCut');
assert.equal(await page.locator('.story-card').count(),4);
await page.locator('.story-name').first().click();
await page.getByText('Trước và sau',{exact:true}).last().waitFor();
await page.keyboard.press('ArrowRight');
await page.getByText('Giờ cà phê',{exact:true}).last().waitFor();
await page.keyboard.press('Escape');
await page.waitForSelector('.story-card');
await click('Xóa bộ lọc');
await page.getByPlaceholder('Tìm theo chủ đề',{exact:false}).fill('doi goc phong');
assert.equal(await page.locator('.story-card').count(),1);
await page.locator('.story-name').first().click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(v=>v.currentTime>0 && v.currentSrc.includes('tpl_story_room')));await shot('theater');
await page.getByRole('button',{name:'Dùng mẫu',exact:true}).last().click();
await page.waitForSelector('[data-shot]');await page.waitForSelector('canvas:visible');await shot('editor');
console.log('shots',await page.locator('[data-shot]').count());
assert.ok(await page.getByText('Thiết lập xuất',{exact:true}).isDisabled());
await page.getByLabel('Dùng ảnh mẫu',{exact:false}).check();
assert.ok(await page.getByText('Thiết lập xuất',{exact:true}).isEnabled());
await click('Chữ (2)');
await page.getByLabel('Kiểu chữ 1').selectOption('quick_bg_green');
await click('Tùy Chỉnh');
await click('Nhanh 1.25x');
await page.getByPlaceholder('Đặt tên mẫu mới...').fill('Bản thử');
await click('Lưu Vào Kho Mẫu');
await page.getByText('Mẫu Của Tôi (1)').waitFor({state:'attached'});
await page.keyboard.press('Escape');
await click('Mẫu Của Tôi (1)');
const download=page.waitForEvent('download');
await page.getByTitle('Xuất .tcapcut-template').click();
const file=await download;
const path=await file.path();
const packed=JSON.parse(fs.readFileSync(path,'utf8'));
assert.equal(packed.template.defaults.pacingScale,1.25);
assert.equal(packed.template.texts[0].presetId,'quick_bg_green');
await page.locator('input[accept=".tcapcut-template"]').setInputFiles(path);
await page.getByText('Mẫu Của Tôi (2)').waitFor();
await click('Kho Mẫu (76)');
console.log('recipe roundtrip OK');
await page.waitForSelector('.story-card');assert.equal(await page.locator('.story-card').count(),1);
await page.locator('.story-actions button').first().click();
await page.waitForSelector('[data-shot]');
await page.locator('input[type=file][multiple][accept="video/*,image/*"]').last().setInputFiles(['morning_coffee','desk_journal'].map(s=>root+'/packages/presets/assets/template-scenes/scene_'+s+'.webp'));
await page.waitForSelector('[data-shot="1"] img[alt*="desk_journal"]',{timeout:12000});
await shot('filled');
await click('Mở timeline');await page.waitForSelector('[data-shot]',{state:'detached'});await shot('timeline');
const project=server.db.getProject(server.db.listProjects()[0].id);
assert.equal(project.templateId,'tpl_story_room');
if (!process.env.WK) {
  const output=await server.renderProjectHeadless(project,{codec:'h264',width:360,height:640,fps:24,preferWebCodecs:false,outputPath:qa+'/actual.mp4'});
  console.log('export',output.modeUsed,output.fileSizeBytes);
}
console.log('PASS',server.db.listProjects().map(x=>[x.name,x.clipCount]));
}catch(e){console.log(e.message.slice(0,700));await shot('error');process.exitCode=1} finally{await browser.close(); await server.stop()}
})().catch(e=>{console.error(e);process.exit(1)})
