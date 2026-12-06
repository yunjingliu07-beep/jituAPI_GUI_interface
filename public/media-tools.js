/* Canvas media tools. Source media is read-only; exports become new canvas assets. */
const bound=(n,min,max)=>Math.min(max,Math.max(min,n));
function el(tag,text,className){
 const node=document.createElement(tag);
 if(text!=null)node.textContent=text;
 if(className)node.className=className;
 return node;
}
function action(label,click,kind){
 const node=el('button',label,kind);node.type='button';node.addEventListener('click',click);return node;
}
function field(title,input){const label=el('label',null,'mt-field');label.append(el('span',title),input);return label;}
function number(value,min,max,step=1){
 const input=el('input');Object.assign(input,{type:'number',value,min,max,step});return input;
}
function select(options){
 const node=el('select');for(const [value,text] of options)node.add(new Option(text,value));return node;
}
function canvas(w,h){
 const out=el('canvas');out.width=Math.max(1,Math.round(w));out.height=Math.max(1,Math.round(h));return out;
}
function fileName(item,suffix){return (item.name||'画布素材').replace(/\.[^.]+$/,'').slice(0,88)+'-'+suffix;}
function abortError(){return new DOMException('操作已取消','AbortError');}
function eventOnce(target,event,signal,timeout=18000){
 return new Promise((resolve,reject)=>{
  const done=(error)=>{
   clearTimeout(timer);target.removeEventListener(event,ready);target.removeEventListener('error',failed);signal?.removeEventListener('abort',abort);
   if(error)reject(error);else resolve();
  };
  const ready=()=>done(),failed=()=>done(new Error('无法解码这份素材，请检查文件格式。')),abort=()=>done(abortError());
  const timer=setTimeout(()=>done(new Error('读取素材超时，请重试。')),timeout);
  target.addEventListener(event,ready,{once:true});target.addEventListener('error',failed,{once:true});signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)abort();
 });
}
async function loadImage(item,signal){
 const img=new Image();img.alt=item.name;const loaded=eventOnce(img,'load',signal);img.src=item.url;await loaded;return img;
}
async function seek(media,time,signal){
 if(signal.aborted)throw abortError();
 if(Math.abs(media.currentTime-time)<.015&&media.readyState>=2)return;
 const ready=eventOnce(media,'seeked',signal);media.currentTime=time;await ready;
}
async function loadClip(item,signal){
 const isVideo=item.type.startsWith('video/'),media=el(isVideo?'video':'audio');media.preload='auto';media.playsInline=true;
 const loaded=eventOnce(media,'loadeddata',signal);media.src=item.url;await loaded;
 if(!Number.isFinite(media.duration)){
  // Some browser-recorded WebM files omit the duration header. Seeking to the end indexes the final cluster.
  await seek(media,1e8,signal);await seek(media,0,signal);
 }
 if(!Number.isFinite(media.duration)||media.duration<=0)throw Error('此素材缺少可用的时长信息。');
 return {item,media,start:0,end:media.duration,volume:1,isVideo};
}
async function imageFile(surface,name){
 const blob=await new Promise(resolve=>surface.toBlob(resolve,'image/png'));
 if(!blob)throw Error('无法导出图片，请减小输出尺寸后重试。');
 return new File([blob],name+'.png',{type:'image/png'});
}
function loadSize(img,sx,sy,sw,sh){
 const left=bound(Math.floor(img.naturalWidth*sx/100),0,img.naturalWidth-1);
 const top=bound(Math.floor(img.naturalHeight*sy/100),0,img.naturalHeight-1);
 return [left,top,bound(Math.round(img.naturalWidth*sw/100),1,img.naturalWidth-left),bound(Math.round(img.naturalHeight*sh/100),1,img.naturalHeight-top)];
}
function paintContained(ctx,source,x,y,width,height){
 const w=source.videoWidth||source.naturalWidth||source.width,h=source.videoHeight||source.naturalHeight||source.height;
 if(!w||!h)return;
 const scale=Math.min(width/w,height/h),dw=w*scale,dh=h*scale;ctx.drawImage(source,x+(width-dw)/2,y+(height-dh)/2,dw,dh);
}

function imageEditor(env,images,mode){
 const {items,stage,controls,footer,save,run,generate}=env;
 const sources=images.map((img,i)=>({img,item:items[i]}));
 let angle=0,mirror=false,strokes=[],activeStroke=null;
 const preview=canvas(1,1);preview.setAttribute('aria-label','图片编辑预览');stage.append(preview);
 const cols=number(Math.min(3,mode==='split'?3:sources.length),1,12),rows=number(mode==='split'?3:Math.ceil(sources.length/Number(cols.value)),1,12);
 const numbering=el('input');numbering.type='checkbox';numbering.checked=true;
 const order=el('ol',null,'mt-order');
 const metrics=el('output','', 'mt-status');
 const x=number(0,0,99),y=number(0,0,99),w=number(100,1,100),h=number(100,1,100);
 const brush=el('input');brush.type='color';brush.value='#df453e';
 const annotating=el('input');annotating.type='checkbox';
 const scale=select([['1','原尺寸'],['2','2 倍'],['4','4 倍']]);
 function drawOrder(){
  order.replaceChildren();
  sources.forEach(({item},i)=>{
   const li=el('li');li.append(el('span',item.name));
   for(const [symbol,offset] of [['↑',-1],['↓',1]]){
    const move=action(symbol,()=>{const j=i+offset;[sources[i],sources[j]]=[sources[j],sources[i]];drawOrder();draw();});
    move.title=offset<0?'提前':'后移';move.disabled=i+offset<0||i+offset>=sources.length;li.append(move);
   }order.append(li);
  });
 }
 function grid(){
  const c=bound(Math.floor(+cols.value)||1,1,12),r=bound(Math.floor(+rows.value)||1,1,12);
  return {c,r};
 }
 function render(maxSide,showGrid){
  const crop=loadSize(images[0],+x.value,+y.value,+w.value,+h.value);
  const {c,r}=grid(),side=+scale.value;
  let width,height;
  if(mode==='storyboard'){width=512*c;height=384*r;}
  else{width=(angle%180?crop[3]:crop[2])*side;height=(angle%180?crop[2]:crop[3])*side;}
  const factor=Math.min(1,maxSide/Math.max(width,height),Math.sqrt(16000000/(width*height)));
  const out=canvas(width*factor,height*factor),ctx=out.getContext('2d');
  if(mode==='storyboard'){
   const cw=out.width/c,ch=out.height/r;
   ctx.fillStyle='#eff2ef';ctx.fillRect(0,0,out.width,out.height);
   sources.slice(0,c*r).forEach(({img},i)=>{
    const a=i%c*cw,b=Math.floor(i/c)*ch,gap=Math.max(1,cw*.009);
    paintContained(ctx,img,a+gap,b+gap,cw-gap*2,ch-gap*2);
    if(numbering.checked){const fs=Math.max(10,cw*.057);ctx.fillStyle='#18362ad9';ctx.fillRect(a+gap,b+gap,fs*2.4,fs*1.6);ctx.fillStyle='#fff';ctx.font='600 '+fs+'px sans-serif';ctx.fillText(String(i+1).padStart(2,'0'),a+gap+fs*.48,b+gap+fs*1.14);}
   });
  }else{
   ctx.save();ctx.translate(out.width/2,out.height/2);ctx.rotate(angle*Math.PI/180);ctx.scale(mirror?-1:1,1);
   const dw=angle%180?out.height:out.width,dh=angle%180?out.width:out.height;
   ctx.drawImage(images[0],...crop,-dw/2,-dh/2,dw,dh);ctx.restore();
   for(const stroke of strokes){
    ctx.strokeStyle=stroke.color;ctx.lineWidth=Math.max(2,out.width*.006);ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
    stroke.points.forEach(([px,py],i)=>i?ctx.lineTo(px*out.width,py*out.height):ctx.moveTo(px*out.width,py*out.height));ctx.stroke();
   }
   if(mode==='split'&&showGrid){
    ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.shadowColor='#222';ctx.shadowBlur=2;ctx.beginPath();
    for(let i=1;i<c;i++){ctx.moveTo(i*out.width/c,0);ctx.lineTo(i*out.width/c,out.height);}
    for(let i=1;i<r;i++){ctx.moveTo(0,i*out.height/r);ctx.lineTo(out.width,i*out.height/r);}ctx.stroke();
   }
  }
  return out;
 }
 function draw(){
  const view=render(1000,true);
  preview.width=view.width;preview.height=view.height;preview.getContext('2d').drawImage(view,0,0);
  const {c,r}=grid();metrics.textContent=mode==='split'?r*c+' 张切片':mode==='storyboard'?sources.length+' 张素材 · '+r*c+' 个格位':'';
 }
 if(mode==='edit'){
  controls.append(el('h3','裁剪范围'),field('起点 X (%)',x),field('起点 Y (%)',y),field('宽度 (%)',w),field('高度 (%)',h));
  const transforms=el('div',null,'mt-actions');
  transforms.append(action('顺时针旋转',()=>{angle=(angle+90)%360;strokes=[];draw();}),action('水平镜像',()=>{mirror=!mirror;strokes=[];draw();}));
  controls.append(transforms,field('画笔标注',annotating),field('画笔颜色',brush),action('撤销一笔',()=>{strokes.pop();draw();}),field('输出尺寸',scale));
  if(generate){
   const preset=select([['角色三视图','角色三视图'],['同一主体的九个不同机位','多机位九宫格'],['保持主体与风格，补全图片边缘并扩展构图','扩图'],['保留构图，按画面标记局部重绘','局部重绘']]);
   controls.append(field('生成工具',preset),action('加入生成器',()=>run(async()=>{await generate(preset.value,await imageFile(render(8192,false),fileName(sources[0].item,'参考')));env.close();})));
  }
  const position=e=>{const r=preview.getBoundingClientRect();return [bound((e.clientX-r.left)/r.width,0,1),bound((e.clientY-r.top)/r.height,0,1)];};
  preview.onpointerdown=e=>{
   if(!annotating.checked)return;preview.setPointerCapture(e.pointerId);
   const p=position(e);activeStroke={color:brush.value,points:[p,[p[0]+.0001,p[1]+.0001]]};strokes.push(activeStroke);draw();
  };
  preview.onpointermove=e=>{if(activeStroke){activeStroke.points.push(position(e));draw();}};
  preview.onpointerup=preview.onpointercancel=()=>{activeStroke=null;};
 }else{
  controls.append(el('h3',mode==='split'?'切分设置':'分镜排版'),field('列数',cols),field('行数',rows));
  if(mode==='storyboard'){controls.append(field('显示序号',numbering),order);drawOrder();}
 }
 controls.addEventListener('input',draw);
 footer.append(metrics,action(mode==='split'?'保存全部切片':mode==='storyboard'?'保存分镜图':'保存编辑图',()=>run(async()=>{
  const {c,r}=grid();
  if(mode==='storyboard'&&sources.length>c*r)throw Error('格位不足，请增加行数或列数。');
  const out=render(8192,false),stem=fileName(sources[0].item,mode==='storyboard'?'分镜':'编辑');
  if(mode==='split'){
   if(r>out.height||c>out.width)throw Error('行数或列数超过原图像素。');
   for(let j=0;j<r;j++)for(let i=0;i<c;i++){
    env.signal.throwIfAborted();
    const ax=Math.round(i*out.width/c),ay=Math.round(j*out.height/r),tile=canvas(Math.round((i+1)*out.width/c)-ax,Math.round((j+1)*out.height/r)-ay);
    tile.getContext('2d').drawImage(out,ax,ay,tile.width,tile.height,0,0,tile.width,tile.height);
    metrics.textContent='正在保存 '+(j*c+i+1)+' / '+(c*r);await save(await imageFile(tile,stem+'-'+(j*c+i+1)));
   }
  }else await save(await imageFile(out,stem));
  env.close();
 }),'mt-primary'));draw();
}

async function shotEditor(env,clip){
 const {stage,controls,footer,save,run,signal}=env,{media,item}=clip;
 media.controls=true;media.playsInline=true;stage.append(media);
 controls.append(el('h3','镜头检测'));
 const sensitivity=select([['.15','标准'],['.09','灵敏'],['.24','仅明显切换']]);
 controls.append(field('画面变化阈值',sensitivity));
 const info=el('output','', 'mt-status'),table=el('div',null,'mt-shots');
 controls.append(table);footer.append(info);
 const meter=canvas(48,27),ctx=meter.getContext('2d',{willReadFrequently:true});
 let scenes=[];
 async function analyze(){
  media.pause();const duration=media.duration,step=Math.max(.35,duration/650);
  const starts=[0];let previous=null;
  for(let t=0;t<duration;t+=step){
   signal.throwIfAborted();await seek(media,t,signal);ctx.drawImage(media,0,0,meter.width,meter.height);
   const pixels=ctx.getImageData(0,0,meter.width,meter.height).data;
   let difference=0;
   if(previous){
    for(let i=0;i<pixels.length;i+=4)difference+=Math.abs(pixels[i]-previous[i])+Math.abs(pixels[i+1]-previous[i+1])+Math.abs(pixels[i+2]-previous[i+2]);
    difference/=meter.width*meter.height*3*255;
    if(difference>Number(sensitivity.value)&&t-starts.at(-1)>.55)starts.push(t);
   }
   previous=pixels;info.textContent='分析 '+Math.min(100,Math.round(100*t/duration))+'%';
  }
  scenes=starts.map((start,i)=>({start,end:starts[i+1]??duration}));table.replaceChildren();
  scenes.forEach(({start,end},i)=>{
   const row=el('div');row.append(action('镜头 '+(i+1),()=>run(()=>seek(media,start,signal))),el('small',start.toFixed(2)+'–'+end.toFixed(2)+' s'));
   table.append(row);
  });
  info.textContent=scenes.length+' 个镜头 · '+duration.toFixed(2)+' 秒';await seek(media,0,signal);
 }
 async function extract(){
  if(!scenes.length)await analyze();
  for(const [index,scene] of scenes.entries()){
   signal.throwIfAborted();await seek(media,(scene.start+scene.end)/2,signal);
   const frame=canvas(media.videoWidth,media.videoHeight);frame.getContext('2d').drawImage(media,0,0);
   await save(await imageFile(frame,fileName(item,'镜头'+(index+1))));info.textContent='保存 '+(index+1)+' / '+scenes.length;
  }
  env.close();
 }
 footer.append(action('检测画面切换',()=>run(analyze)),action('提取分镜到画布',()=>run(extract),'mt-primary'));
}
function recorderType(audioOnly){
 if(typeof MediaRecorder==='undefined')throw Error('当前浏览器未提供媒体导出，请用支持 MediaRecorder 的浏览器。');
 const formats=audioOnly?['audio/webm;codecs=opus','audio/mp4','audio/webm']:['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm','video/mp4'];
 const type=formats.find(format=>MediaRecorder.isTypeSupported(format));
 if(!type)throw Error('这个浏览器缺少可用的导出编码器。');
 return type;
}
async function playSegment(clip,signal,onFrame){
 await seek(clip.media,clip.start,signal);await clip.media.play();
 try{
  await new Promise((resolve,reject)=>{
   let raf=0;
   const stop=(error)=>{cancelAnimationFrame(raf);signal.removeEventListener('abort',abort);clip.media.removeEventListener('error',fail);if(error)reject(error);else resolve();};
   const abort=()=>stop(abortError()),fail=()=>stop(new Error('播放素材时遇到解码错误。'));
   const frame=()=>{
    if(signal.aborted){abort();return;}onFrame(clip.media.currentTime-clip.start);
    if(clip.media.ended||clip.media.currentTime>=clip.end-.015){stop();return;}raf=requestAnimationFrame(frame);
   };
   signal.addEventListener('abort',abort,{once:true});clip.media.addEventListener('error',fail,{once:true});frame();
  });
 }finally{clip.media.pause();}
}
function videoEditor(env,clips,mode){
 const {stage,controls,footer,save,signal,run}=env;
 const videos=clips.filter(c=>c.isVideo),audios=clips.filter(c=>!c.isVideo);
 const sequence=videos.length?videos:audios;
 let active=sequence[0],session=null,audioContext=null,monitor=null,playbackController=null;
 const audioOnly=!videos.length;
 const resolution=select([['1','原视频尺寸'],['2','2 倍尺寸（最高 4K）'],['4','4 倍尺寸（最高 4K）']]);
 const fps=select([['30','30 fps'],['60','60 fps']]);
 const title=el('output','', 'mt-status'),seqList=el('ol',null,'mt-order');
 const bounds=el('div',null,'mt-timings'),previewWrap=el('div',null,'mt-video-stage'),player=el('div',null,'mt-active-player');
 const output=canvas(640,360);output.hidden=true;previewWrap.append(player,output);stage.append(previewWrap);
 const volume=number(100,0,100);const musicVolume=number(65,0,100);
 const tracks=new Map();
 function total(){return sequence.reduce((a,c)=>a+c.end-c.start,0);}
 function time(t){return Number(t).toFixed(2)+' s';}
 function audioBus(){
  if(!audioContext){
   const Context=window.AudioContext||window.webkitAudioContext;if(!Context)throw Error('此浏览器缺少音轨混合功能。');
   audioContext=new Context();monitor=audioContext.createGain();monitor.connect(audioContext.destination);
   for(const c of clips){const track=audioContext.createMediaElementSource(c.media);const gain=audioContext.createGain();track.connect(gain);gain.connect(monitor);tracks.set(c,gain);}
  }
  return audioContext;
 }
 function paintClip(clip){
  const ctx=output.getContext('2d');ctx.fillStyle='#151b18';ctx.fillRect(0,0,output.width,output.height);
  if(clip.isVideo)paintContained(ctx,clip.media,0,0,output.width,output.height);
 }
 function settings(){
  const start=number(active.start,0,active.media.duration,.01),end=number(active.end,0,active.media.duration,.01);
  const apply=()=>{
   const duration=active.media.duration;
   if(!Number.isFinite(start.valueAsNumber)||!Number.isFinite(end.valueAsNumber))return;
   active.start=bound(start.valueAsNumber,0,Math.max(0,duration-.04));active.end=bound(end.valueAsNumber,Math.min(duration,active.start+.04),duration);
   start.value=active.start;end.value=active.end;title.textContent='总时长 '+time(total());
  };
  start.onchange=end.onchange=apply;
  const mark=(isStart)=>{(isStart?start:end).value=active.media.currentTime.toFixed(2);apply();};
  bounds.replaceChildren(field('入点（秒）',start),field('出点（秒）',end));
  const markers=el('div',null,'mt-actions');markers.append(action('当前位置设为入点',()=>mark(true)),action('当前位置设为出点',()=>mark(false)));bounds.append(markers);
  return mark;
 }
 let markCurrent=null;
 function focusClip(clip){
  active?.media.pause();active=clip;
  player.replaceChildren(active.media);active.media.controls=true;active.media.playsInline=true;
  markCurrent=settings();drawOrder();
 }
 function drawOrder(){
  seqList.replaceChildren();sequence.forEach((c,i)=>{
   const li=el('li');li.append(action((i+1)+'. '+c.item.name,()=>focusClip(c),c===active?'mt-current':''));
   for(const [label,d] of [['↑',-1],['↓',1]]){
    const b=action(label,()=>{[sequence[i],sequence[i+d]]=[sequence[i+d],sequence[i]];drawOrder();});
    b.title=d<0?'提前':'后移';b.disabled=i+d<0||i+d>=sequence.length;li.append(b);
   }
   if(sequence.length>1)li.append(action('移除',()=>{sequence.splice(i,1);if(active===c)focusClip(sequence[0]);else drawOrder();title.textContent='总时长 '+time(total());}));
   seqList.append(li);
  });
 }
 function stop(){playbackController?.abort();}
 env.dispose.push(()=>{stop();for(const c of clips)c.media.pause();audioContext?.close().catch(()=>{});});
 env.dialog.addEventListener('keydown',e=>{
  if(session||e.target.closest('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(['i','o'].includes(e.key.toLowerCase())){e.preventDefault();markCurrent?.(e.key.toLowerCase()==='i');}
 },{signal});
 controls.append(el('h3',audioOnly?'音轨序列':'片段序列'),seqList,bounds);
 if(!audioOnly&&mode!=='frame')controls.append(field('输出尺寸',resolution),field('输出帧率',fps));
 if(mode!=='frame'){
  controls.append(field('原声 (%)',volume));
  if(videos.length&&audios.length)controls.append(field('叠加音轨音量 (%)',musicVolume),el('small',audios.map(c=>c.item.name).join('、')));
 }
 async function playTimeline(record){
  if(session)return;
  const ac=audioBus();await ac.resume();
  const controller=new AbortController();playbackController=controller;
  signal.addEventListener('abort',stop,{once:true});
  const controllerSignal=controller.signal,wantAudio=audioOnly||audios.length>0||videos.length>0;
  const dest=record&&wantAudio?ac.createMediaStreamDestination():null;
  const activeTracks=[];
  const order=[...sequence],extra=videos.length?[...audios]:[];
  for(const c of [...order,...extra]){
   const gain=tracks.get(c);gain.gain.value=bound(Number(extra.includes(c)?musicVolume.value:volume.value),0,100)/100;
   if(dest){gain.connect(dest);activeTracks.push(gain);}
   c.media.pause();
  }
  monitor.gain.value=record?0:1;
  const factor=Number(resolution.value),v=videos[0]?.media;
  if(v){
   const scale=Math.min(factor,3840/Math.max(v.videoWidth,v.videoHeight));output.width=Math.max(2,Math.round(v.videoWidth*scale/2)*2);output.height=Math.max(2,Math.round(v.videoHeight*scale/2)*2);
   paintClip(order[0]);
  }
  const streams=[],parts=[];let recorder=null,complete=null,encodingError=null;
  session={};const cancel=action('停止',stop,'mt-cancel');env.dialog.querySelector('.mt-header').prepend(cancel);
  if(!audioOnly){player.hidden=true;output.hidden=false;}
  try{
   if(record){
    const type=recorderType(audioOnly);
    if(!audioOnly&&!output.captureStream)throw Error('此浏览器缺少画面录制功能。');
    const stream=audioOnly?new MediaStream():output.captureStream(Number(fps.value));streams.push(stream);
    if(dest)for(const track of dest.stream.getAudioTracks())stream.addTrack(track);
    const maxRate=Math.floor((39*1024*1024*8)/Math.max(1,total())-160000);
    recorder=new MediaRecorder(stream,{mimeType:type,...(audioOnly?{}:{videoBitsPerSecond:bound(maxRate,120000,7000000)}),audioBitsPerSecond:96000});
    complete=new Promise(resolve=>{
     recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
     recorder.onerror=()=>{encodingError=Error('编码器无法导出这段素材。');stop();};recorder.onstop=resolve;
    });
   }
   for(const c of extra){await seek(c.media,0,controllerSignal);}
   for(const c of order){await seek(c.media,c.start,controllerSignal);}
   if(recorder)recorder.start(500);
   for(const c of extra)await c.media.play();
   let elapsed=0;
   for(const c of order){
    await playSegment(c,controllerSignal,local=>{
     if(!audioOnly)paintClip(c);
     title.textContent=(record?'正在导出 ':'正在预览 ')+time(elapsed+local)+' / '+time(total());
    });elapsed+=c.end-c.start;
   }
   if(recorder){recorder.stop();await complete;const type=recorder.mimeType.split(';')[0],blob=new Blob(parts,{type});
    if(!blob.size)throw Error('编码器未输出媒体内容。');
    const ext=type.includes('mp4')?(audioOnly?'m4a':'mp4'):'webm';await save(new File([blob],fileName(order[0].item,order.length>1?'合成':'剪辑')+'.'+ext,{type}));
   }
  }catch(e){if(encodingError)throw encodingError;if(e.name!=='AbortError')throw e;}
  finally{
   for(const c of [...order,...extra])c.media.pause();
   if(recorder?.state==='recording'||recorder?.state==='paused'){recorder.stop();await complete;}
   for(const stream of streams)for(const track of stream.getTracks())track.stop();
   if(dest)for(const gain of activeTracks)gain.disconnect(dest);
   monitor.gain.value=1;cancel.remove();session=null;playbackController=null;signal.removeEventListener('abort',stop);
   player.hidden=false;output.hidden=true;title.textContent='总时长 '+time(total());
  }
 }
 footer.append(title);
 if(videos.length)footer.append(action('保存当前帧',()=>run(async()=>{
  if(!active.media.videoWidth)throw Error('请先选择视频片段。');
  active.media.pause();const shot=canvas(active.media.videoWidth,active.media.videoHeight);shot.getContext('2d').drawImage(active.media,0,0);
  await save(await imageFile(shot,fileName(active.item,active.media.currentTime.toFixed(2)+'s')));env.close();
 })));
 if(mode!=='frame'){
  footer.append(action('预览时间轴',()=>run(()=>playTimeline(false))),action(audioOnly?'导出音轨':'导出视频',()=>run(()=>playTimeline(true)),'mt-primary'));
 }
 title.textContent='总时长 '+time(total());focusClip(active);
}

export function openMediaTools({items,save,generate,toast,initial}){
 const list=(items||[]).filter(item=>item?.url&&/^(image|video|audio)\//.test(item.type));
 if(!list.length){toast?.('先选中要编辑的图片、视频或音频。');return;}
 if(typeof save!=='function')throw Error('缺少素材保存入口。');
 const dialog=el('dialog',null,'mt-dialog'),header=el('header',null,'mt-header'),heading=el('h2','素材编辑');
 const tabs=el('nav',null,'mt-tabs'),workspace=el('div',null,'mt-workspace'),stage=el('div',null,'mt-stage'),controls=el('aside',null,'mt-controls'),footer=el('footer',null,'mt-footer');
 const error=el('p',null,'mt-error');error.setAttribute('role','alert');error.hidden=true;
 const close=()=>{if(dialog.open)dialog.close();};
 header.append(heading,action('关闭',close));workspace.append(stage,controls);dialog.append(header,tabs,workspace,error,footer);document.body.append(dialog);dialog.showModal();
 const images=list.filter(i=>i.type.startsWith('image/')),media=list.filter(i=>!i.type.startsWith('image/'));
 const modes=[];
 if(images.length)modes.push(['edit','图像编辑'],['split','宫格切分'],['storyboard','分镜拼接']);
 if(media.some(i=>i.type.startsWith('video/')))modes.push(['frame','视频截帧'],['analyze','镜头分析']);
 if(media.length)modes.push(['trim','片段裁切'],['combine','时间轴合成']);
 let mode,controller,dispose=[],busy=false;
 function clear(){
  controller?.abort();for(const fn of dispose.splice(0))fn();
  controls.replaceChildren();stage.replaceChildren();footer.replaceChildren();error.hidden=true;
 }
 dialog.addEventListener('close',()=>{clear();dialog.remove();},{once:true});
 function fail(e){if(e.name!=='AbortError'&&dialog.open){error.hidden=false;error.textContent=e.message||'素材处理失败。';}}
 async function run(fn){
  if(busy)return;busy=true;error.hidden=true;controls.inert=true;tabs.inert=true;footer.inert=true;
  try{await fn();}catch(e){fail(e);}finally{busy=false;controls.inert=false;tabs.inert=false;footer.inert=false;}
 }
 async function show(next){
  clear();mode=next;controller=new AbortController();const {signal}=controller;
  tabs.replaceChildren();for(const [value,label] of modes){const b=action(label,()=>show(value));b.setAttribute('aria-pressed',String(value===mode));tabs.append(b);}
  const imageMode=['edit','split','storyboard'].includes(mode);
  const selected=imageMode?(mode==='storyboard'?images:images.slice(0,1)):(mode==='combine'?media:['analyze','frame'].includes(mode)?media.filter(i=>i.type.startsWith('video/')).slice(0,1):media.slice(0,1));
  stage.textContent='正在读取素材…';const env={dialog,stage,controls,footer,items:selected,save,generate,toast,close,run,signal,dispose};
  try{
   const assets=await Promise.all(selected.map(item=>imageMode?loadImage(item,signal):loadClip(item,signal)));
   if(signal.aborted)return;stage.replaceChildren();
   if(imageMode)imageEditor(env,assets,mode);
   else{dispose.push(()=>assets.forEach(({media})=>{media.pause();media.removeAttribute('src');media.load();}));if(mode==='analyze')await shotEditor(env,assets[0]);else videoEditor(env,assets,mode);}
  }catch(e){if(!signal.aborted){stage.replaceChildren();fail(e);}}
 }
 show(modes.some(([key])=>key===initial)?initial:images.length>1?'storyboard':media.length>1?'combine':modes[0][0]);
 return dialog;
}
