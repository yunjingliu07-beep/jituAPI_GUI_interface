import {MAGI_LINK_FIELDS,MAGI_LINK_LIMIT} from './providers.js';

export function mountMagiVideoOptions(panel,settings,update,{disabled=false}={}) {
 const mode=settings.videoInputMode;
 const fields=document.createElement('div');
 fields.className='magi-video-fields';
 function field(name,label,control){
  const wrapper=document.createElement('label');
  wrapper.append(label,control);
  control.name=name;
  control.disabled=disabled;
  fields.append(wrapper);
 }
 const audio=document.createElement('select');
 audio.append(new Option('开启','on'),new Option('关闭','off'));
 audio.value=settings.magiGenerateAudio===false?'off':'on';
 audio.onchange=()=>update({magiGenerateAudio:audio.value==='on'});
 field('magiGenerateAudio','同步声音',audio);
 const seed=document.createElement('input');
 seed.inputMode='numeric';seed.maxLength=10;
 seed.placeholder='留空随机';seed.value=settings.magiSeed??'';
 seed.oninput=()=>update({magiSeed:seed.value});
 field('magiSeed','随机种子',seed);
 if(mode!=='text'){
  for(const [kind,label] of Object.entries({image:'图片',video:'视频',audio:'音频'})){
   if(kind!=='image'&&mode!=='reference')continue;
   const name=MAGI_LINK_FIELDS[kind];
   const links=document.createElement('textarea');
   links.rows=2;links.maxLength=MAGI_LINK_LIMIT;
   links.placeholder='每行一条公开 HTTP(S) 链接';links.value=settings[name]||'';
   links.oninput=()=>update({[name]:links.value});
   field(name,label+'链接',links);
  }
  const hint=document.createElement('p');
  hint.textContent=mode==='reference'?'参考视频会按输入时长另计费用。':'先读已添加的图片，再按输入顺序读取图片链接。';
  fields.append(hint);
 }
 panel.replaceChildren(fields);
}
