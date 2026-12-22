import type { VideoTemplatePreset } from '@t-capcut/presets/templates';

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ','d');

export function matchesTemplate(t: VideoTemplatePreset, query: string) {
  const hay = fold([t.name,t.desc,t.categoryLabel,t.aspectRatio,t.bpm+'bpm',t.id,
    ...t.slots.map(s=>s.label), ...t.texts.map(s=>s.text)].join(' '));
  return fold(query).trim().split(/\s+/).every(word=>hay.includes(word));
}

export function fillShots<T>(current: Record<number,T>, offsets: Record<number,number>, count: number, start: number, items: T[]) {
  const media = {...current};
  const slips = {...offsets};
  let used = 0;
  for(let n=0; n<count && used<items.length; n++) {
    const i = (start+n)%count;
    if(n && media[i] !== undefined) continue;
    media[i] = items[used++]!;
    delete slips[i];
  }
  return {media,slips,used};
}

export function rotateShots<T>(current: Record<number,T>, offsets: Record<number,number>, count: number) {
  const keys = Object.keys(current).map(Number).filter(i=>i>=0 && i<count).sort((a,b)=>a-b);
  const media: Record<number,T> = {};
  const slips: Record<number,number> = {};
  keys.forEach((i,n)=>{
    const source = keys[(n+1)%keys.length]!;
    media[i] = current[source]!;
    if(offsets[source] !== undefined) slips[i] = offsets[source]!;
  });
  return {media,slips};
}

export function saveTemplateSettings(t:VideoTemplatePreset, name:string, edits:Record<number,string>,
  defaults:NonNullable<VideoTemplatePreset['defaults']>):VideoTemplatePreset {
  return {...t,id:'tpl_custom_'+crypto.randomUUID(),name,categoryLabel:'Mẫu Của Tôi',
    texts:t.texts.map((x,i)=>({...x,text:edits[i]?.trim() || x.text})), defaults,
    previewPosterUrl:undefined,previewVideoUrl:undefined};
}
