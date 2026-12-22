import type { TextPreset } from './text-catalog.js';

const colors = {
  black:'#101114', gray:'#767984', 'gray-dark':'#33363E', green:'#23B87C', purple:'#7249DC',
  white:'#FFFFFF', 'white-black':'#FFFFFF', yellow:'#FFE357', orange:'#FF8038', blue:'#53A7FF',
  pink:'#FA6DAC', red:'#E53345', soft:'rgba(0,0,0,0.55)',
};
const groups = [
  ['bg','Nền',['black','gray','gray-dark','green','purple','white','white-black','yellow']],
  ['fill','Chữ',['blue','gray','green','orange','white','yellow']],
  ['glow','Phát sáng',['green','yellow']],
  ['outline','Viền',['black','red']],
  ['shadow','Đổ bóng',['green','orange','pink','soft']],
] as const;
const labels = {black:'đen',gray:'xám','gray-dark':'xám đậm',green:'xanh lá',purple:'tím',white:'trắng',
  'white-black':'trắng viền đen',yellow:'vàng',orange:'cam',blue:'xanh dương',pink:'hồng',red:'đỏ',soft:'mềm'};

export const QUICK_TEXT:TextPreset[] = groups.flatMap(([kind,label,variants])=>variants.map(tone=>{
  const c = colors[tone];
  const name = label+' '+labels[tone];
  const darkInk = kind==='bg' && ['yellow','white','white-black'].includes(tone);
  return {
    id:'quick_'+kind+'_'+tone, name,category:'title' as const,categoryLabel:'Chữ nhanh',desc:name,
    sampleText:'Khoảnh khắc',defaultY:0.22,
    style:{
      fontSize:58,fontWeight:800,color:kind==='fill'?c:darkInk?'#141518':'#FFFFFF',
      backgroundColor:kind==='bg'?c:'rgba(0,0,0,0)',backgroundRadius:12,
      strokeColor:kind==='outline'?c:'#101114',strokeWidth:kind==='outline'?6:tone==='white-black'?2:0,
      shadowColor:kind==='shadow'||kind==='glow'?c:'transparent',shadowBlur:kind==='glow'?20:tone==='soft'?10:0,
      shadowOffsetX:kind==='shadow'?4:0,shadowOffsetY:kind==='shadow'?5:0,
      animationIn:'fade' as const,
    },
  };
}));
