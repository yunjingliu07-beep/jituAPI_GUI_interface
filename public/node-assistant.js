const limits={shots:48, text:10000, frames:4};
const titles={text:'文本节点',audio:'音频节点',script:'分镜脚本',analysis:'视频解析'};

function el(tag,text,className){
 const node=document.createElement(tag);
 if(text!==undefined)node.textContent=text;
 if(className)node.className=className;
 return node;
}
function makeButton(text,action,primary=false){
 const node=el('button',text,primary?'primary':'secondary');
 node.type='button';
 node.addEventListener('click',action);
 return node;
}
function field(label,control){
 const node=el('label',label);node.append(control);return node;
}
function input(value='',type='text'){
 const node=el('input');node.type=type;node.value=value;return node;
}
function textarea(value,rows){
 const node=el('textarea');node.value=value||'';node.rows=rows;node.maxLength=limits.text;
 Object.assign(node.style,{display:'block',width:'100%',font:'inherit',fontSize:'15px',border:'1px solid #ced8ce',borderRadius:'8px',padding:'9px',resize:'vertical'});
 return node;
}
function bar(...children){
 const node=el('div');Object.assign(node.style,{display:'flex',flexWrap:'wrap',gap:'7px',alignItems:'center',margin:'10px 0'});
 node.append(...children);return node;
}
function select(options){
 const node=el('select');for(const [value,text] of options){const option=el('option',text);option.value=value;node.append(option);}return node;
}
function normalizeShot(shot){
 if(typeof shot==='string')shot={text:shot};
 return {text:String(shot?.text||shot?.prompt||shot?.description||'').slice(0,2000),motion:String(shot?.motion||'').slice(0,1000),seconds:Math.max(1,Math.min(30,Math.round(Number(shot?.seconds)||4)))};
}
function parseShots(raw){
 const trimmed=raw.trim().replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'');
 let value;try{value=JSON.parse(trimmed);}catch{throw Error('模型返回的分镜格式无法读取，可调整要求后重试。');}
 const list=Array.isArray(value)?value:value.shots;
 if(!Array.isArray(list))throw Error('生成结果缺少分镜列表。');
 const shots=list.slice(0,limits.shots).map(normalizeShot).filter(s=>s.text.trim());
 if(!shots.length)throw Error('没有获得有效的分镜画面描述。');
 return shots;
}

// Wait for a media event while handling decode errors and dialog cancellation.
function mediaEvent(media,event,action,signal){
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=error=>{
   clearTimeout(timer);media.removeEventListener(event,success);media.removeEventListener('error',failed);signal.removeEventListener('abort',cancel);
   if(error)reject(error);else resolve();
  };
  const success=()=>finish(),failed=()=>finish(Error('媒体解码失败，请检查素材格式。')),cancel=()=>finish(Error('已取消。'));
  media.addEventListener(event,success);media.addEventListener('error',failed);signal.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>finish(Error('读取素材超时，请重新打开素材后重试。')),12000);
  if(signal.aborted){cancel();return;}
  try{action();}catch(error){finish(error);}
 });
}
function sample(media,w,h){
 const canvas=el('canvas'),scale=Math.min(1,640/Math.max(w,h));
 if(!w||!h)throw Error('素材没有可读取的画面。');
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 canvas.getContext('2d').drawImage(media,0,0,canvas.width,canvas.height);
 return canvas.toDataURL('image/jpeg',.72);
}
async function inputFrames(inputs,signal,videoOnly=false){
 const frames=[];
 for(const item of inputs.filter(x=>x?.url)){
  if(frames.length>=limits.frames)break;
  const url=new URL(item.url,location.href);
  if(url.origin!==location.origin&&url.protocol!=='blob:')continue;
  if(item.type?.startsWith('video/')){
   const video=el('video');video.preload='auto';video.playsInline=true;video.muted=true;
   try{
    await mediaEvent(video,'loadeddata',()=>{video.src=url.href;video.load();},signal);
    const duration=video.duration;
    if(!Number.isFinite(duration)||duration<=0){frames.push(sample(video,video.videoWidth,video.videoHeight));continue;}
    const count=limits.frames-frames.length;
    for(let i=0;i<count;i++){
     const time=duration*((i+.5)/count);
     if(Math.abs(time-video.currentTime)>.01)await mediaEvent(video,'seeked',()=>{video.currentTime=time;},signal);
     frames.push(sample(video,video.videoWidth,video.videoHeight));
    }
   }finally{video.removeAttribute('src');video.load();}
  }else if(!videoOnly&&item.type?.startsWith('image/')){
   const image=new Image();await mediaEvent(image,'load',()=>{image.src=url.href;},signal);frames.push(sample(image,image.naturalWidth,image.naturalHeight));
  }
 }
 return frames;
}

// Render a short instrumental loop or sound effect to an actual mono PCM WAV.
function synthesize(mode,style,seconds,bpm){
 const rate=22050,length=rate*seconds,samples=new Float32Array(length),tau=Math.PI*2;
 const beat=60/bpm,root=style==='夜色'?146.83:174.61;
 const progression=style==='夜色'?[0,5,3,7]:[0,5,9,7];
 const arp=[0,7,12,4,7,12,7,4];let phase=0,noise=13421;
 for(let i=0;i<length;i++){
  const time=i/rate,left=seconds-time;
  const fade=Math.min(1,time/.03,left/.12);
  if(mode==='music'){
   const half=beat/2,note=Math.floor(time/half),barIndex=Math.floor(time/(4*beat));
   const pitch=root*2**(progression[barIndex%4]/12),local=time%half;
   const env=Math.min(1,local/.008)*Math.exp(-local*6);
   const tone=pitch*2**(arp[note%arp.length]/12),beatTime=time%beat;
   phase+=tau*tone/rate;
   samples[i]=fade*(.30*Math.sin(phase)*env+.12*Math.sin(tau*pitch*.5*time)*Math.exp(-beatTime*2.5)+.12*Math.sin(tau*(42*beatTime+2.1*(1-Math.exp(-28*beatTime))))*Math.exp(-beatTime*16));
  }else if(style==='气流'){
   noise=(Math.imul(noise,1664525)+1013904223)>>>0;
   phase=.96*phase+.04*(noise/2147483648-1);samples[i]=fade*Math.sin(Math.PI*time/seconds)**2*phase*2;
  }else{
   const frequency=style==='上升'?180*2**(2.5*time/seconds):700*2**(-2*time/seconds);
   phase+=tau*frequency/rate;samples[i]=fade*(.33*Math.sin(phase)+.08*Math.sin(phase*2))*Math.sin(Math.PI*time/seconds);
  }
 }
 const bytes=new ArrayBuffer(44+length*2),data=new DataView(bytes);
 function label(offset,value){for(let i=0;i<value.length;i++)data.setUint8(offset+i,value.charCodeAt(i));}
 label(0,'RIFF');data.setUint32(4,bytes.byteLength-8,true);label(8,'WAVE');label(12,'fmt ');
 data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);data.setUint32(24,rate,true);data.setUint32(28,rate*2,true);data.setUint16(32,2,true);data.setUint16(34,16,true);
 label(36,'data');data.setUint32(40,length*2,true);
 for(let i=0;i<length;i++)data.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
 return new Blob([bytes],{type:'audio/wav'});
}

export function editAuxNode({kind='text',title='',text='',shots=[],inputs=[],update,save,storyboard,api,toast}){
 const dialog=el('dialog');dialog.setAttribute('aria-label',titles[kind]||'节点编辑');dialog.style.width=kind==='script'?'min(92vw,900px)':'min(92vw,620px)';
 dialog.style.maxHeight='88dvh';dialog.style.overflow='auto';dialog.style.padding='22px';
 const controller=new AbortController(),heading=el('h2',titles[kind]),name=input(title),body=el('div');
 name.maxLength=120;
 const note=el('p','','inline-error');note.setAttribute('aria-live','polite');
 const key=input('','password');key.autocomplete='off';key.spellcheck=false;key.placeholder='OpenAI API Key';
 const credentials=el('details'),summary=el('summary','OpenAI 模型设置');credentials.append(summary,field('本次使用的 OpenAI 密钥',key));credentials.style.margin='12px 0';
 const editor=textarea(text,kind==='script'?3:6),close=makeButton('×',()=>dialog.close());
 close.className='dialog-close';close.setAttribute('aria-label','关闭');
 const footer=bar();let busy=false,previewURL='',audioFile;
 let rows=Array.isArray(shots)?shots.slice(0,limits.shots).map(shot=>({...normalizeShot(shot),checked:true})):[];
 const preview=el('audio');preview.controls=true;preview.hidden=true;preview.style.width='100%';
 const textChanges=()=>({text:editor.value,name:name.value.trim()||titles[kind],...(kind==='script'?{shots:rows.map(normalizeShot)}:{})});
 function report(message){note.textContent=message;}
 async function action(work){
  if(busy)return;
  busy=true;dialog.setAttribute('aria-busy','true');const disabled=[...dialog.querySelectorAll('button,input,textarea,select')].filter(n=>!n.disabled&&n!==close);
  for(const n of disabled)n.disabled=true;
  report('处理中…');
  try{await work();if(dialog.open)report('');}
  catch(error){if(dialog.open)report(error.message||'操作失败，请重试。');}
  finally{busy=false;dialog.removeAttribute('aria-busy');for(const n of disabled)n.disabled=false;}
 }
 function modelKey(){
  const value=key.value.trim();if(!value){credentials.open=true;setTimeout(()=>key.focus(),0);throw Error('请先填写本次使用的 OpenAI 密钥。');}return value;
 }
 async function generate(taskKind,prompt,frames=[],blob=false){
  if(!prompt.trim())throw Error('请填写内容或创作要求。');
  const secret=modelKey();
  const result=await api('/api/node-assist',{method:'POST',headers:{'X-Node-Provider-Key':secret},body:{kind:taskKind,prompt,frames},blob,signal:controller.signal});
  if(!dialog.open)throw Error('编辑窗口已关闭。');return result;
 }
 function acceptAudio(blob,fileName){
  if(!blob?.size)throw Error('未收到音频文件。');
  if(previewURL)URL.revokeObjectURL(previewURL);
  audioFile=new File([blob],fileName,{type:blob.type});
  preview.src=previewURL=URL.createObjectURL(audioFile);preview.hidden=false;
 }
 function store(){return action(async()=>{await update(textChanges());dialog.close();toast?.('节点已保存');});}
 dialog.append(close,heading,field('节点名称',name),body,note,footer);
 dialog.addEventListener('close',()=>{controller.abort();key.value='';preview.pause();if(previewURL)URL.revokeObjectURL(previewURL);dialog.remove();},{once:true});

 if(kind==='text'||kind==='analysis'){
  const request=textarea('',2);request.placeholder=kind==='analysis'?'例如：按镜头描述构图、光线和运镜':'例如：把人物设定改写为三个造型方案';
  body.append(field(kind==='analysis'?'解析结果':'节点内容',editor),field(kind==='analysis'?'分析要求':'生成要求',request),credentials);
  const run=()=>action(async()=>{
   modelKey();const visual=await inputFrames(inputs,controller.signal,kind==='analysis');
   if(kind==='analysis'&&!visual.length)throw Error('请先连接一个可播放的视频节点。');
   const instructions=kind==='analysis'?'根据按时间顺序抽取的视频帧，用中文列出可观察到的镜头、画面和变化。':request.value.trim();
   if(!instructions&& !editor.value.trim())throw Error('请先填写生成要求或节点内容。');
   const prompt=kind==='analysis'?[instructions,request.value].filter(Boolean).join('\n'):[instructions,editor.value,...inputs.filter(i=>i.text).map(i=>i.text)].filter(Boolean).join('\n');
   const result=await generate(kind,prompt,visual);if(!result.text?.trim())throw Error('没有收到文本结果。');
   editor.value=result.text.slice(0,limits.text);
  });
  footer.append(makeButton(kind==='analysis'?'分析视频画面':'生成文本',run),makeButton('保存节点',store,true));
 }else if(kind==='script'){
  let cards=false;const grid=el('div'),importer=input('','file');importer.accept='.txt,.md,text/plain,text/markdown';importer.hidden=true;
  importer.onchange=()=>action(async()=>{const f=importer.files[0];if(!f)return;if(f.size>100000)throw Error('剧本文件过大，请选取一个场景。');editor.value=(await f.text()).slice(0,limits.text);importer.value='';});
  function renderRows(){
   grid.replaceChildren();const table=el(cards?'div':'table');table.style.width='100%';table.style.tableLayout='fixed';
   if(cards)Object.assign(table.style,{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:'12px'});
   else{const head=table.createTHead().insertRow();for(const [text,width] of [['选中','48px'],['画面',''],['动作 / 运镜',''],['时长','58px'],['','40px']]){const th=el('th',text);th.style.width=width;head.append(th);}}
   const parent=cards?table:table.createTBody();
   rows.forEach((shot,index)=>{
    const row=el(cards?'section':'tr');if(cards)Object.assign(row.style,{padding:'10px',border:'1px solid #d8e0d8',borderRadius:'10px'});
    const pick=input('','checkbox');pick.checked=shot.checked;pick.style.width='18px';pick.setAttribute('aria-label','选择第 '+(index+1)+' 镜');pick.onchange=()=>{shot.checked=pick.checked;};
    const scene=textarea(shot.text,cards?3:2),motion=textarea(shot.motion,2),sec=input(shot.seconds,'number');
    scene.maxLength=2000;motion.maxLength=1000;sec.min='1';sec.max='30';
    scene.setAttribute('aria-label','第 '+(index+1)+' 镜画面');motion.setAttribute('aria-label','第 '+(index+1)+' 镜运镜');sec.setAttribute('aria-label','第 '+(index+1)+' 镜时长（秒）');
    scene.oninput=()=>{shot.text=scene.value;};motion.oninput=()=>{shot.motion=motion.value;};sec.onchange=()=>{shot.seconds=normalizeShot({seconds:sec.value}).seconds;sec.value=shot.seconds;};
    const remove=makeButton('×',()=>{rows.splice(index,1);renderRows();});remove.setAttribute('aria-label','删除第 '+(index+1)+' 镜');
    const pickLabel=field(String(index+1).padStart(2,'0'),pick);
    for(const [label,n] of [['',pickLabel],['画面',scene],['动作 / 运镜',motion],['秒',sec],['',remove]]){
     if(cards)row.append(label?field(label,n):n);
     else{const cell=row.insertCell();cell.append(n);}
    }parent.append(row);
   });
   grid.append(table);
  }
  const toggle=makeButton('卡片视图',()=>{cards=!cards;toggle.textContent=cards?'表格视图':'卡片视图';renderRows();});
  const add=makeButton('添加分镜',()=>{if(rows.length>=limits.shots){report('每个脚本最多 48 镜。');return;}rows.push({...normalizeShot(''),checked:true});renderRows();});
  const ai=makeButton('生成分镜脚本',()=>action(async()=>{
   modelKey();
   const material=[editor.value,...inputs.filter(i=>i.text).map(i=>i.text)].filter(Boolean).join('\n');
   const frames=await inputFrames(inputs,controller.signal);if(!material.trim()&&!frames.length)throw Error('请填写剧情或连接角色图、参考视频。');
   const result=await generate('script','根据素材编写中文分镜。只输出 JSON 数组，每项包含 text（画面提示词）、motion（动作或运镜）、seconds（时长，整数）。\n'+material,frames);
   rows=parseShots(result.text).map(shot=>({...shot,checked:true}));renderRows();
  }));
  const batch=mode=>action(async()=>{
   const chosen=rows.filter(s=>s.checked).map(normalizeShot);if(!chosen.length||chosen.some(s=>!s.text.trim()))throw Error('请勾选至少一个分镜，并填写每个已选镜头的画面描述。');
   await update(textChanges());await storyboard(chosen,mode);dialog.close();
  });
  body.append(field('剧情 / 创作要求',editor),importer,credentials,bar(makeButton('导入剧本',()=>importer.click()),ai,add,toggle),grid);
  footer.append(makeButton('所选分镜转图片',()=>batch('image')),makeButton('所选分镜转视频',()=>batch('video')),makeButton('保存脚本',store,true));renderRows();
 }else if(kind==='audio'){
  const mode=select([['speech','AI 配音'],['music','合成器配乐'],['effect','合成音效']]),style=select([]),length=input('6','number'),tempo=input('108','number');
  length.min='1';length.max='30';tempo.min='48';tempo.max='196';
  const script=field('配音文本',editor),styleField=field('音色',style),tempoField=field('速度（BPM）',tempo),lengthField=field('时长（秒）',length);
  const renderMode=()=>{
   const speech=mode.value==='speech';script.hidden=!speech;credentials.hidden=!speech;lengthField.hidden=speech;tempoField.hidden=mode.value!=='music';styleField.hidden=speech;
   style.replaceChildren();for(const name of mode.value==='music'?['清晨','夜色']:['上升','下降','气流']){const o=el('option',name);o.value=name;style.append(o);}
  };
  mode.onchange=renderMode;renderMode();
  const generateAudio=()=>action(async()=>{
   if(mode.value==='speech'){const blob=await generate('speech',editor.value||inputs.filter(i=>i.text).map(i=>i.text).join('\n'),[],true);acceptAudio(blob,'配音.mp3');}
   else{
    if(!length.checkValidity()||!length.value||!tempo.checkValidity()||!tempo.value)throw Error('时长可设为 1–30 秒，速度可设为 48–196 BPM。');
    const blob=synthesize(mode.value,style.value,Number(length.value),Number(tempo.value));acceptAudio(blob,style.value+'.wav');
   }
  });
  body.append(field('制作方式',mode),script,credentials,styleField,bar(lengthField,tempoField),preview);
  footer.append(makeButton('生成并试听',generateAudio),makeButton('保存音频到画布',()=>action(async()=>{if(!audioFile)throw Error('请先生成音频。');await update(textChanges());await save(audioFile);dialog.close();}),true));
 }
 document.body.append(dialog);dialog.showModal();
}
