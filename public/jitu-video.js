import {JITU_VIDEO_REFERENCE_FIELDS,jituReferenceFormat,jituVideoDelivery} from './providers.js';

export function jituVideoRequest(settings) {
 const delivery=jituVideoDelivery({
  aspect_ratio:settings.videoRatio==='custom'?settings.videoCustomRatio||'':settings.videoRatio||'',
  resolution:settings.videoJituResolution||'',size:settings.videoSize||''
 });
 if(settings.videoRatio==='custom'&&!delivery.aspect_ratio)throw Error('请填写自定义画幅。');
 const timeout=settings.videoTimeout===''||settings.videoTimeout==null?undefined:Number(settings.videoTimeout);
 if(timeout!=null&&(!Number.isSafeInteger(timeout)||timeout<0))throw Error('生成超时须为非负整数。');
 const links=Object.fromEntries(Object.values(JITU_VIDEO_REFERENCE_FIELDS).flatMap(({setting,field})=>{
  const urls=(settings[setting]||'').split(/\s*\n\s*/).map(link=>link.trim()).filter(Boolean);
  return urls.length?[[field,urls]]:[];
 }));
 return {duration:Number(settings.videoSeconds),...delivery,...(settings.videoExtra?.trim()?{extra:settings.videoExtra.trim()}:{}),...(timeout==null?{}:{timeout}),...links};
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
  add('videoJituResolution','分辨率',{placeholder:'如 720p、1080p、4K'}),
  add('videoSize','交付尺寸',{placeholder:'如 1080x1920'}),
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
 return ratio=>{custom.hidden=ratio!=='custom';};
}
