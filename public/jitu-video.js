import {JITU_VIDEO_REFERENCE_FIELDS,jituReferenceFormat,jituVideoDelivery,jituVideoModel,videoDurationLabel} from './providers.js';

const resolutionPresets=['720p','1080p','4K'];

export function jituVideoSeconds(settings) {
 const max=jituVideoModel(settings.videoModel)?.maxSeconds??10;
 const value=String(settings.videoSeconds??'').trim();
 if(!value||value==='0')return 0;
 if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>max)throw Error(`请选择 1–${max} 秒或自动时长。`);
 return Number(value);
}

export function configureJituDuration(select,settings,update) {
 const max=jituVideoModel(settings.videoModel)?.maxSeconds??10;
 const seconds=Array.from({length:max+1},(_,i)=>i);
 select.setAttribute('aria-label','时长');
 select.replaceChildren(...seconds.map(value=>new Option(videoDurationLabel(value),value)));
 try{select.value=jituVideoSeconds(settings);}
 catch{
  const placeholder=new Option('选择时长','');placeholder.disabled=true;
  select.prepend(placeholder);select.value='';
 }
 select.onchange=()=>update(Number(select.value));
}

function jituResolution(settings) {
 const resolution=String(settings.videoJituResolution??'').trim();
 const value=resolution||String(settings.videoSize??'').trim();
 const dimensions=/^(\d+)\s*[xX×]\s*(\d+)$/.exec(value);
 // Older drafts could store a ratio or pixels in the now-removed size field.
 if(!resolution&&(value.includes(':')||dimensions&&dimensions.slice(1).every(edge=>Number(edge)<64)))return '';
 const shortEdge=dimensions?`${Math.min(...dimensions.slice(1).map(Number))}p`:value;
 return ({HD:'720p',FHD:'1080p',UHD:'4K','2160P':'4K'})[shortEdge.toUpperCase()]||shortEdge.toLowerCase().replace(/^4k$/,'4K');
}

export function mountJituResolution(root,settings,update,{disabled=false}={}) {
 const field=document.createElement('label'),select=document.createElement('select'),custom=document.createElement('input');
 root.classList.add('jitu-resolution-controls');
 field.className='jitu-video-field';field.textContent='分辨率';
 select.setAttribute('aria-label','分辨率');
 select.replaceChildren(new Option('自动',''),...resolutionPresets.map(value=>new Option(value,value)),new Option('自定义','custom'));
 custom.type='text';custom.maxLength=5;custom.placeholder='如 1440p';
 custom.pattern='[0-9]{1,4}[pP]';
 custom.setAttribute('aria-label','自定义分辨率');
 const current=jituResolution(settings);
 select.value=!current||resolutionPresets.includes(current)?current:'custom';
 if(select.value==='custom')custom.value=current;
 const showCustom=()=>{custom.hidden=select.value!=='custom';custom.required=!custom.hidden;};
 const commit=value=>update({videoJituResolution:value,videoSize:''});
 select.onchange=()=>{
  showCustom();
  commit(custom.hidden?select.value:custom.value);
  if(!custom.hidden)custom.focus();
 };
 custom.oninput=()=>commit(custom.value);
 select.disabled=custom.disabled=disabled;
 showCustom();field.append(select);
 root.replaceChildren(field,custom);
 return root;
}

export function jituVideoRequest(settings) {
 const delivery=jituVideoDelivery({
  aspect_ratio:settings.videoRatio==='custom'?settings.videoCustomRatio||'':settings.videoRatio||'',
  resolution:jituResolution(settings)
 });
 if(settings.videoRatio==='custom'&&!delivery.aspect_ratio)throw Error('请填写自定义画幅。');
 const timeout=settings.videoTimeout===''||settings.videoTimeout==null?undefined:Number(settings.videoTimeout);
 if(timeout!=null&&(!Number.isSafeInteger(timeout)||timeout<0))throw Error('生成超时须为非负整数。');
 const links=Object.fromEntries(Object.values(JITU_VIDEO_REFERENCE_FIELDS).flatMap(({setting,field})=>{
  const urls=(settings[setting]||'').split(/\s*\n\s*/).map(link=>link.trim()).filter(Boolean);
  return urls.length?[[field,urls]]:[];
 }));
 return {duration:jituVideoSeconds(settings),...delivery,...(settings.videoExtra?.trim()?{extra:settings.videoExtra.trim()}:{}),...(timeout==null?{}:{timeout}),...links};
}

export async function checkJituVideoClips(files) {
 for(const file of files){
  if(jituReferenceFormat(file)?.kind!=='video')continue;
  const url=URL.createObjectURL(file),player=document.createElement('video');
  // A browser may not decode every supported container. The provider validates those clips and direct links.
  const duration=await new Promise(resolve=>{
   const timer=setTimeout(()=>resolve(null),1500);
   const finish=value=>{clearTimeout(timer);resolve(value);};
   player.preload='metadata';
   player.onloadedmetadata=()=>finish(player.duration);
   player.onerror=()=>finish(null);
   player.src=url;
  });
  player.onloadedmetadata=player.onerror=null;
  player.removeAttribute('src');player.load();URL.revokeObjectURL(url);
  if(Number.isFinite(duration)&&(duration<=0||duration>120)){
   const error=new Error(`参考视频「${file.name}」须有可读取的时长，且不超过 120 秒。`);
   error.status=422;
   throw error;
  }
 }
}

export function mountJituVideoOptions(panel,settings,update,{disabled=false}={}) {
 const add=(id,label,{placeholder='',type='text',maxLength=64,multiline=false}={})=>{
  const field=document.createElement('label');
  const input=document.createElement(multiline?'textarea':'input');
  field.textContent=label;
  if(!multiline)input.type=type;
  if(type==='number'){input.min='0';input.step='1';}
  else input.maxLength=maxLength;
  if(multiline)input.rows=2;
  input.placeholder=placeholder;
  input.value=settings[id]??'';
  input.disabled=disabled;
  input.oninput=()=>update(id,input.value);
  field.append(input);
  return field;
 };
 const fields=document.createElement('div');fields.className='jitu-video-fields';
 const custom=add('videoCustomRatio','自定义画幅',{placeholder:'如 5:4、竖屏或方形'});
 custom.hidden=settings.videoRatio!=='custom';
 fields.append(custom,
  add('videoTimeout','生成超时（秒）',{type:'number',placeholder:'留空或 0 使用服务配置'}),
  add('videoExtra','创作偏好',{placeholder:'如固定机位，避免快切',maxLength:4000}));
 const links=document.createElement('details');links.className='jitu-video-links';
 const summary=document.createElement('summary');summary.textContent='添加参考素材直链';links.append(summary);
 const linkFields=document.createElement('div');linkFields.className='jitu-video-fields';
 for(const {setting,label} of Object.values(JITU_VIDEO_REFERENCE_FIELDS)){
  const field=add(setting,label==='图'?'图片':label,{placeholder:'每行一个 HTTPS 直链',maxLength:4096,multiline:true});
  linkFields.append(field);
  if(settings[setting])links.open=true;
 }
 links.append(linkFields);
 const hint=document.createElement('p');
 hint.textContent='按类型编号，可在提示词中写 [图1]、[视频1]、[音频1]、[文档1]。同类型先用已添加的文件，再按行使用直链。纯图片参考默认使用首张图作为起始画面参考。参考视频每段最多 120 秒。';
 panel.replaceChildren(fields,links,hint);
 return ratio=>{
  custom.hidden=ratio!=='custom';
  custom.querySelector('input').value=settings.videoCustomRatio??'';
 };
}
