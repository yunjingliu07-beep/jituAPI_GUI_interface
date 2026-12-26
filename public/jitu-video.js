import {JITU_VIDEO_RATIOS,JITU_VIDEO_REFERENCE_FIELDS,jituReferenceFormat,jituVideoDelivery,jituVideoModel} from './providers.js';

const deliveryPresets=[['720p',1280,720],['1080p',1920,1080],['4K',3840,2160]].flatMap(([label,w,h])=>[
 [`${w}x${h}`,`${label} 横屏`],[`${h}x${w}`,`${label} 竖屏`]
]);
const deliveryFields={videoJituResolution:{label:'分辨率',param:'resolution'},videoSize:{label:'交付尺寸',param:'size'}};

export function jituVideoSeconds(settings) {
 const max=jituVideoModel(settings.videoModel)?.maxSeconds??10;
 const value=String(settings.videoSeconds??'').trim();
 if(!value||value==='0')return 0;
 if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>max)throw Error(`视频时长请输入 1–${max} 秒的整数，留空使用自动时长。`);
 return Number(value);
}

export function configureJituDuration(input,settings,update) {
 const max=jituVideoModel(settings.videoModel)?.maxSeconds??10;
 input.inputMode='numeric';
 input.placeholder=`1–${max}`;
 input.title=`输入 1–${max} 秒，留空为自动时长`;
 input.value=Number(settings.videoSeconds)===0?'':settings.videoSeconds??'';
 input.oninput=()=>update(input.value);
}

export function jituDeliverySelection(settings,key,value) {
 const changes={[key]:value},param=deliveryFields[key].param;
 if(!value)return changes;
 try{changes[key]=jituVideoDelivery({[param]:value})[param]||'';}catch{return changes;}
 const dimensions=changes[key].match(/^(\d+)[x:](\d+)$/);
 if(dimensions){
  const width=Number(dimensions[1]),height=Number(dimensions[2]);
  let x=width,y=height;
  while(y)[x,y]=[y,x%y];
  const ratio=`${width/x}:${height/x}`;
  const preset=JITU_VIDEO_RATIOS.includes(ratio);
  changes.videoRatio=preset?ratio:'custom';
  if(!preset)changes.videoCustomRatio=ratio;
 }
 const other=key==='videoSize'?'videoJituResolution':'videoSize';
 if(settings[other]){
  try{jituVideoDelivery({[param]:changes[key],[deliveryFields[other].param]:settings[other]});}
  catch{changes[other]='';}
 }
 return changes;
}

export function mountJituDeliveryControls(root,settings,update,{disabled=false}={}) {
 const controls={};
 for(const [key,{label}] of Object.entries(deliveryFields)){
  const field=document.createElement('label'),select=document.createElement('select'),custom=document.createElement('input');
  field.className='video-delivery-field';field.textContent=label;
  select.setAttribute('aria-label',label);
  select.replaceChildren(new Option('自动',''),...deliveryPresets.map(([value,title])=>new Option(title,value)),new Option('自定义','custom'));
  custom.type='text';custom.maxLength=64;custom.placeholder='如 1200×800';
  custom.setAttribute('aria-label',`自定义${label}`);
  const current=settings[key]||'';
  select.value=!current||deliveryPresets.some(([value])=>value===current)?current:'custom';
  if(select.value==='custom')custom.value=current;
  const showCustom=()=>{custom.hidden=select.value!=='custom';custom.required=!custom.hidden;};
  const commit=value=>{
   const changes=jituDeliverySelection(settings,key,value);
   update(changes);
   for(const name of Object.keys(changes)){
    if(name!==key&&controls[name])controls[name].reset();
   }
  };
  select.onchange=()=>{
   showCustom();
   if(custom.hidden){custom.value='';commit(select.value);}
   else{update({[key]:custom.value});custom.focus();}
  };
  custom.oninput=()=>update({[key]:custom.value});
  custom.onchange=()=>commit(custom.value.trim());
  custom.onkeydown=event=>{
   if(event.key==='Enter'&&!event.isComposing){event.preventDefault();commit(custom.value.trim());}
  };
  select.disabled=custom.disabled=disabled;
  controls[key]={field,reset:()=>{select.value='';custom.value='';showCustom();}};
  showCustom();field.append(select,custom);
 }
 root.replaceChildren(...Object.values(controls).map(({field})=>field));
 return root;
}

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
