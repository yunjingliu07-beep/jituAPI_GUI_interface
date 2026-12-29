import {canvasNodeWidth,mountGraph} from './graph.js';
import {JITU_VIDEO_ACCEPT,jituReferenceFormat} from './providers.js';
const $=s=>document.querySelector(s);
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const defaultView=()=>({x:32,y:32,zoom:1});
function element(tag,className,text){
 const el=document.createElement(tag);
 if(className)el.className=className;
 if(text)el.textContent=text;
 return el;
}
function button(label,fn,className){
 const el=element('button',className,label);el.type='button';el.onclick=fn;return el;
}

export function mountCanvas(app){
 const studio=$('#studio'),surface=$('#chat-scroll'),world=$('#messages'),panel=$('.composer-zone');
 $('#board-files').accept=JITU_VIDEO_ACCEPT+',audio/webm';
 const boards=new Map(),pointers=new Map();
 let uploadPoint;
 let current,mode='select',gesture,pinch,adding=false,suppressClick=false,referenceVersion=0;
 const path=b=>'/api/canvas/'+b.thread.id;
 const live=b=>boards.get(b.thread.id)===b;
 function state(thread){
  if(!boards.has(thread.id))boards.set(thread.id,{thread,assets:new Map(),layout:{},view:defaultView(),selected:new Set(),nodes:new Map(),undo:[],redo:[],dirty:{},saving:0,write:Promise.resolve(),status:'',loaded:false});
  return boards.get(thread.id);
 }
 function status(b,message){b.status=message;if(current===b){$('#board-status').textContent=message;$('#board-status').hidden=!message;}}
 function queued(b,operation){
  const result=b.write.then(async()=>{
   if(!live(b))throw Error('画布已关闭');
   if(b.thread.local)await app.ensure(b.thread);
   for(let attempt=0;;attempt++){
    try{return await operation();}catch(error){
     if(error.status!==429||attempt>=3||!live(b))throw error;
     await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)));if(!live(b))throw error;
    }
   }
  });b.write=result.catch(()=>{});return result;
 }
 function save(b,patch){
  if(!app.user()||!live(b))return;
  const snapshot=structuredClone(patch);
  for(const [key,node] of Object.entries(snapshot)){
   if(key!=='view'&&!node.deleted)node.w=canvasNodeWidth(node.w);
  }
  Object.assign(b.dirty,snapshot);clearTimeout(b.timer);
  status(b,'正在保存…');b.timer=setTimeout(()=>flush(b).catch(()=>{}),240);
 }
 function flush(b){
  clearTimeout(b.timer);const patch=b.dirty;if(!Object.keys(patch).length)return b.write;b.dirty={};
  b.saving++;
  const request=queued(b,()=>app.api(path(b),{method:'PATCH',body:patch}));
  request.then(()=>{
   b.saving--;if(!b.saving&&!Object.keys(b.dirty).length)status(b,'');
  },e=>{
   b.saving--;if(live(b)){b.dirty={...patch,...b.dirty};status(b,'保存失败 · 点击重试');app.toast(e.message);}
  });
  return request;
 }
 $('#board-status').onclick=()=>{if(current&&!current.loaded&&!current.thread.local)load(current);else if(current)flush(current).catch(()=>{});};
 function load(b){
  if(b.loading||b.loaded||b.thread.local||!app.user())return;
  b.loading=true;status(b,'正在打开画布…');
  app.api(path(b)).then(data=>{
   if(!live(b))return;
   for(const asset of data.assets)b.assets.set(asset.id,asset);
   b.layout={...b.layout,...data.layout,...b.dirty};b.view={...(b.layout.view||b.view)};b.loaded=true;status(b,'');
   if(current===b){draw();if(!b.layout.view&&app.rows().length&&b.layout[taskKey(app.rows().at(-1))]){const key=taskKey(app.rows().at(-1));b.view={x:32-b.layout[key].x,y:32-b.layout[key].y,zoom:1};applyView();}}
  }).catch(e=>{if(live(b))status(b,e.message+' · 点击重试');}).finally(()=>b.loading=false);
 }
 const point=(e)=>{const r=surface.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
 const worldPoint=(p,v=current.view)=>({x:(p.x-v.x)/v.zoom,y:(p.y-v.y)/v.zoom});
 function applyView(){
  const {x,y,zoom}=current.view;
  world.style.transform=`translate(${x}px,${y}px) scale(${zoom})`;
  studio.style.setProperty('--graph-zoom',zoom);
  const grid=24*zoom*(zoom<.45?4:1);
  surface.style.backgroundSize=`${grid}px ${grid}px`;surface.style.backgroundPosition=`${x}px ${y}px`;
  $('[data-board=reset]').textContent=Math.round(zoom*100)+'%';graph.overlay();
 }
 function rememberView(){current.layout.view={...current.view};save(current,{view:current.view});}
 function zoomAt(p,factor){
  const anchor=worldPoint(p),v=current.view;v.zoom=clamp(v.zoom*factor,.05,5);
  v.x=p.x-anchor.x*v.zoom;v.y=p.y-anchor.y*v.zoom;applyView();rememberView();
 }
 const center=()=>({x:surface.clientWidth/2,y:surface.clientHeight/2});
 function paint(key){
  const b=current,node=b.nodes.get(key),box=b.layout[key];if(!node||!box)return;
  node.style.left=box.x+'px';node.style.top=box.y+'px';node.style.width=graph.displayWidth(key,box)+'px';node.hidden=!!box.hidden;node.classList.toggle('selected',b.selected.has(key));
 }
 function chrome(){
  const b=current;$('#board-welcome').hidden=[...b.nodes.values()].some(n=>!n.hidden)||!panel.hidden;
  for(const action of ['undo','redo'])$('[data-board='+action+']').disabled=!b[action].length;
  $('[data-board=remove]').disabled=!b.selected.size;
  graph.overlay();
  for(const tool of ['select','box'])$('[data-board='+tool+']').setAttribute('aria-pressed',String(mode===tool));
 }
 function clearSelection(){current.selected.clear();for(const key of current.nodes.keys())paint(key);chrome();}
 function select(key,append){
  if(!append)current.selected.clear();
  if(append&&current.selected.has(key))current.selected.delete(key);else current.selected.add(key);
  for(const k of current.nodes.keys())paint(k);chrome();
 }
 function node(key,title,initial){
  const b=current;if(!b.layout[key])b.layout[key]={...initial};
  const el=element('div','node'),head=element('header');el.dataset.key=key;el.tabIndex=0;head.append(element('span','',title));
  el.append(head,element('div','grip'));world.append(el);b.nodes.set(key,el);paint(key);return el;
 }
 function assetNode(asset,key='asset:'+asset.id){
  const el=node(key,asset.name,{x:asset.x,y:asset.y,w:260}),url=asset.url||path(current)+'/'+asset.id;
  el.asset=asset;
  if(asset.pending||asset.failed){
   const info=element('footer','',asset.failed||'正在上传…');el.append(info);
   if(asset.failed)info.append(button('重试上传',()=>upload(current,asset),'retry'));return;
  }
  if(asset.type.startsWith('application/')){
   const link=element('a','asset-action','下载文档');link.href=url;link.download=asset.filename||asset.name;el.append(link);
   return;
  }
  const video=asset.type.startsWith('video/'),audio=asset.type.startsWith('audio/'),media=element(video?'video':audio?'audio':'img');
  media.src=url;media.draggable=false;
  if(video){media.controls=true;media.preload='metadata';el.append(media,button('使用当前帧',()=>graph.frame(key),'asset-action'));}
  else if(audio){media.controls=true;media.preload='metadata';el.append(media);}
  else{media.alt=asset.name;media.loading='lazy';el.append(media);el.firstChild.append(button('放大',()=>app.previewImage(url,asset.name)));}
 }
 const taskKey=t=>'task:'+(t.idempotencyKey||t.id);
 function taskNode(t,index){
  const refs=t.references||[];
  if(graph.owns(t))return;
  if(current.layout[taskKey(t)]?.hidden){graph.renderTask(t);return;}
  refs.forEach((ref,i)=>{
   const key='ref:'+t.id+':'+ref.index;
   if(!current.layout[key]?.deleted&&!graph.renderAsset(key))assetNode({id:t.id+':'+ref.index,name:(ref.kind==='mask'?'遮罩 · ':'参考 · ')+ref.name,filename:ref.name,type:ref.type,url:'/api/tasks/'+t.id+'/references/'+ref.index,x:-300*Math.floor(i/2),y:index*660+i%2*312},key);
  });
  graph.renderTask(t,{x:refs.length?300:0,y:index*660,w:460});
 }
 function draw(){
  const b=current;b.nodes.clear();world.replaceChildren();graph.startDraw();
  for(const asset of b.assets.values())if(!b.layout['asset:'+asset.id]?.deleted&&!graph.renderAsset('asset:'+asset.id))assetNode(asset);
  app.rows().forEach(taskNode);graph.renderNodes();graph.finishDraw();applyView();chrome();
 }
 function render(thread){
  const b=state(thread);
  if(current!==b){
   if(current&&live(current))flush(current).catch(()=>{});
   current=b;referenceVersion++;panel.hidden=true;adding=false;pointers.clear();gesture=null;pinch=null;
   status(b,b.status);
  }
  draw();load(b);
 }
 function updateTask(task){
  if(current&&task.conversationId===current.thread.id)draw();
 }
 function open(anchor){
  panel.hidden=false;const r=studio.getBoundingClientRect(),card=anchor?.getBoundingClientRect();
  const width=panel.offsetWidth,height=panel.offsetHeight;
  panel.style.left=clamp(card?card.right-r.left+14:(r.width-width)/2,10,Math.max(10,r.width-width-10))+'px';
  panel.style.top=clamp(card?card.top-r.top:(r.height-height)/2,10,Math.max(10,r.height-height-64))+'px';chrome();
 }
 function close(){panel.hidden=true;adding=false;$('#pick-refs').textContent='添加画布参考';chrome();}
 $('#close-compose').onclick=close;
 $('#pick-refs').onclick=()=>{adding=!adding;$('#pick-refs').textContent=adding?'完成选择':'添加画布参考';if(adding&&studio.clientWidth<700)panel.hidden=true;if(adding)app.toast('点选画布素材，加入本次参考');};
 function removeReference(key){
  const t=app.current(),index=t.files.findIndex(f=>f.boardKey===key);
  if(index<0)return;
  URL.revokeObjectURL(t.fileURLs[index]);t.fileURLs.splice(index,1);t.files.splice(index,1);app.renderFiles();app.updateComposerState();
 }
 function replaceFiles(){
  const t=app.current();t.fileURLs.forEach(URL.revokeObjectURL);t.fileURLs=[];t.files=[];app.renderFiles();
 }
 async function referenceFile(el){
  const a=el.asset;if(!a||a.pending||a.failed)return null;
  const video=el.querySelector('video');
  if(video){
   if(video.readyState<2)throw Error('请先播放视频并定位到想用的一帧。');
   video.pause();const frame=document.createElement('canvas');const scale=Math.min(1,4096/Math.max(video.videoWidth,video.videoHeight));
   frame.width=Math.max(1,Math.round(video.videoWidth*scale));frame.height=Math.max(1,Math.round(video.videoHeight*scale));frame.getContext('2d').drawImage(video,0,0,frame.width,frame.height);
   const blob=await new Promise(resolve=>frame.toBlob(resolve,'image/jpeg',.94));if(!blob)throw Error('读取视频帧失败。');
   return new File([blob],a.name+'-'+video.currentTime.toFixed(2)+'s.jpg',{type:blob.type});
  }
  return app.savedReferenceFile(a.url||path(current)+'/'+a.id,a.name);
 }
 async function choose(el,append){
  const b=current,t=b.thread;if(t.loadingInputs)return;
  const key=el.dataset.key;
  if(!b.selected.has(key))select(key,append||adding);
  const extend=append||adding;
  const targets=extend?[el]:[...b.selected].map(k=>b.nodes.get(k)).filter(e=>e?.asset);
  open(el);const token=++referenceVersion;
  try{
   const files=(await Promise.all(targets.map(async n=>{
    const file=await referenceFile(n);if(file)file.boardKey=n.dataset.key;return file;
   }))).filter(Boolean);
   if(current!==b||token!==referenceVersion||!files.length)return;
   if(!extend)replaceFiles();
   else for(const f of files)removeReference(f.boardKey);
   app.addFiles(files);app.renderSettings();app.updateSize();$('#prompt').focus({preventScroll:true});
  }catch(e){if(current===b)app.toast(e.message);}
 }
 function snapshot(keys){return Object.fromEntries([...keys].map(k=>[k,{...current.layout[k]}]));}
 function edit(before){
  if(!Object.keys(before).length)return;
  const b=current,after=snapshot(Object.keys(before));b.undo.push({before,after});if(b.undo.length>100)b.undo.shift();
  b.redo=[];save(b,after);chrome();
 }
 function history(from,to){
  const b=current,step=b[from].pop();if(!step)return;b[to].push(step);
  const values=structuredClone(from==='undo'?step.before:step.after);
  for(const [key,value] of Object.entries(values)){
   if(value.kind&&b.layout[key]?.kind)value.request=b.layout[key].request;
   b.layout[key]=value;paint(key);
  }
  save(b,values);chrome();graph.refreshReferences(step);
 }
 async function upload(b,a){
  a.pending=true;a.failed='';if(current===b)draw();
  try{
   const data=new FormData();data.set('file',a.file);data.set('x',a.x);data.set('y',a.y);
   const result=await queued(b,()=>app.api(path(b)+'/'+a.id,{method:'POST',body:data}));
   if(!live(b))return;b.assets.set(a.id,result.asset);b.loaded=true;
   if(current===b)app.refreshStorage(false);
  }catch(e){a.pending=false;a.failed=e.message;}
  if(live(b)&&current===b)draw();
 }
 function importFiles(files,p){
  if(!app.requireUser())return;const b=current;
  [...files].forEach((input,i)=>{
   const legacyAudio=['audio/x-wav','audio/x-m4a','audio/webm'].includes(input.type);
   const format=jituReferenceFormat(input);
   const file=format&&input.type!==format.type&&!legacyAudio?new File([input],input.name,{type:format.type}):input;
   const image=file.type.startsWith('image/');
   const a={id:crypto.randomUUID(),type:file.type,name:file.name,file,x:p.x+i%3*282,y:p.y+Math.floor(i/3)*320,pending:true};b.assets.set(a.id,a);
   if((!format&&!legacyAudio)||file.size>(image?20:40)*1024*1024){a.failed='请选择支持的素材格式，图片限 20 MiB，其他素材限 40 MiB。';a.pending=false;draw();return;}
   upload(b,a);
  });
 }
 function fit(){
  const nodes=[...current.nodes.values()].filter(n=>!n.hidden);if(!nodes.length){current.view=defaultView();applyView();rememberView();return;}
  const boxes=nodes.map(n=>({...current.layout[n.dataset.key],w:n.offsetWidth,h:n.offsetHeight}));
  const left=Math.min(...boxes.map(b=>b.x)),right=Math.max(...boxes.map(b=>b.x+b.w));
  const top=Math.min(...boxes.map(b=>b.y)),bottom=Math.max(...boxes.map(b=>b.y+b.h));
  const z=clamp(Math.min((surface.clientWidth-50)/(right-left),(surface.clientHeight-100)/(bottom-top)),.05,1.5);
  current.view={x:(surface.clientWidth-(right-left)*z)/2-left*z,y:(surface.clientHeight-54-(bottom-top)*z)/2-top*z,zoom:z};applyView();rememberView();
 }
 function placeTask(id){
  const b=current,selected=[...b.selected].map(k=>b.nodes.get(k)).filter(Boolean);
  const origin=worldPoint(center());let x=origin.x-200,y=origin.y-130;
  if(selected.length){const node=selected.at(-1),box=b.layout[node.dataset.key];x=box.x+node.offsetWidth+40;y=box.y;}
  const nodes=[...b.nodes.values()].filter(n=>!n.hidden);
  for(const n of nodes.sort((a,c)=>b.layout[a.dataset.key].x-b.layout[c.dataset.key].x)){
   const r=b.layout[n.dataset.key],right=r.x+n.offsetWidth;if(x<right+16&&x+460>r.x-16&&y<r.y+n.offsetHeight+16&&y+400>r.y-16)x=right+32;
  }
  const key='task:'+id;b.layout[key]={x,y,w:460};save(b,{[key]:b.layout[key]});close();
  b.view.x=surface.clientWidth/2-(x+230)*b.view.zoom;b.view.y=72-y*b.view.zoom;applyView();rememberView();
 }
 function remove(keys=[...current.selected]){
  const b=current,targets=graph.selectionGroup(keys).filter(key=>b.nodes.has(key)&&!b.layout[key]?.hidden);
  if(!targets.length||document.querySelector('dialog[open]'))return;
  const dialog=element('dialog','graph-delete-dialog');
  const title=element('h2','',targets.length===1?'删除这个节点？':'删除 '+targets.length+' 个节点？');
  title.id='delete-node-title';dialog.setAttribute('aria-labelledby',title.id);
  const description=element('p','','删除后将从画布和个人空间清理所选内容及节点内保存的文本、脚本和音频版本，此操作无法撤销。');
  const error=element('p','inline-error');error.setAttribute('role','alert');
  const actions=element('div','dialog-button-row');
  const cancel=button('取消',()=>dialog.close(),'secondary');
  const confirm=button('删除',async()=>{
   cancel.disabled=true;confirm.disabled=true;error.textContent='';
   try{
    if(!live(b))throw Error('画布已关闭。');
    await flush(b);
    const data=await queued(b,()=>app.api(path(b),{method:'DELETE',body:{keys:targets}}));
    if(!live(b)){dialog.close();return;}
    Object.assign(b.layout,data.layout);
    for(const id of data.assetIds)b.assets.delete(id);
    const changed=new Set(Object.keys(data.layout));
    for(const key of changed){
     if(b.layout[key].deleted){b.selected.delete(key);if(current===b)removeReference(key);}
     delete b.dirty[key];
    }
    const affected=step=>Object.keys(step.before).some(key=>changed.has(key));
    b.undo=b.undo.filter(step=>!affected(step));b.redo=b.redo.filter(step=>!affected(step));
    app.applyCanvasDeletion(data);
    if(current===b){graph.close();draw();}
    app.refreshStorage(false);
    dialog.close();
    if(data.cleanupPending)app.toast('节点已删除，服务器会继续清理文件。');
   }catch(e){error.textContent=e.message;cancel.disabled=false;confirm.disabled=false;}
  },'primary danger-button');
  dialog.append(title,description,error,actions);actions.append(cancel,confirm);
  dialog.addEventListener('cancel',e=>{if(confirm.disabled)e.preventDefault();});
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();cancel.focus();
 }
 const commands={select:()=>{mode='select';chrome();},box:()=>{mode='box';chrome();},upload:()=>{if(app.requireUser())$('#board-files').click();},compose:()=>graph.newImage(),undo:()=>history('undo','redo'),redo:()=>history('redo','undo'),remove:()=>remove(),minus:()=>zoomAt(center(),1/1.2),plus:()=>zoomAt(center(),1.2),reset:()=>zoomAt(center(),1/current.view.zoom),fit};
 studio.querySelectorAll('[data-board]').forEach(el=>el.onclick=commands[el.dataset.board]);
 $('#board-files').onchange=e=>{const c=worldPoint(center());importFiles(e.target.files,uploadPoint||{x:c.x-130,y:c.y-90});uploadPoint=null;e.target.value='';};
 surface.ondragover=e=>{e.preventDefault();studio.classList.add('dragging');};surface.ondragleave=()=>studio.classList.remove('dragging');
 surface.ondrop=e=>{e.preventDefault();studio.classList.remove('dragging');importFiles(e.dataTransfer.files,worldPoint(point(e)));};
 surface.addEventListener('wheel',e=>{if(e.target.closest('article')&&!e.ctrlKey&&e.target.closest('article').scrollHeight>e.target.closest('article').clientHeight)return;e.preventDefault();zoomAt(point(e),Math.exp(-clamp(e.deltaY,-300,300)*.002));},{passive:false});
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
 surface.onpointerdown=e=>{
  if(e.button!==0&&e.button!==1)return;
  if(e.target.closest('button,video,audio,summary,article')&&!e.target.closest('.grip'))return;
  surface.focus({preventScroll:true});
  const p=point(e);pointers.set(e.pointerId,p);surface.setPointerCapture(e.pointerId);
  if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.max(1,distance(a,b)),zoom:current.view.zoom,anchor:worldPoint(midpoint(a,b))};gesture=null;return;}
  const el=e.target.closest('.node'),key=el?.dataset.key;
  const kind=graph.pan()||e.button===1?'pan':e.target.closest('.grip')?'resize':el?'move':(mode==='box'||e.shiftKey)?'box':'pan';
  gesture={p,kind,key,append:e.shiftKey||adding,view:{...current.view},moved:false,before:null};e.preventDefault();
 };
 surface.onpointermove=e=>{
  if(!pointers.has(e.pointerId))return;const p=point(e);pointers.set(e.pointerId,p);
  if(pinch&&pointers.size===2){
   const [a,b]=[...pointers.values()],m=midpoint(a,b),z=clamp(pinch.zoom*distance(a,b)/pinch.distance,.05,5);
   current.view={x:m.x-pinch.anchor.x*z,y:m.y-pinch.anchor.y*z,zoom:z};applyView();return;
  }
  const g=gesture;if(!g)return;const dx=p.x-g.p.x,dy=p.y-g.p.y;
  if(!g.moved&&Math.hypot(dx,dy)<4)return;
  if(!g.moved&&g.key&&g.kind!=='pan'){
   if(!current.selected.has(g.key))select(g.key,g.append);
   g.before=snapshot(g.kind==='resize'?[g.key]:graph.selectionGroup([...current.selected]));
   if(g.kind==='resize')g.width=graph.displayWidth(g.key,g.before[g.key]);
  }
  g.moved=true;
  if(g.kind==='pan'){current.view={...g.view,x:g.view.x+dx,y:g.view.y+dy};applyView();}
  if(g.kind==='box'){const rect=$('#selection-box');rect.hidden=false;Object.assign(rect.style,{left:Math.min(g.p.x,p.x)+'px',top:Math.min(g.p.y,p.y)+'px',width:Math.abs(dx)+'px',height:Math.abs(dy)+'px'});}
  if(g.before)for(const [key,r] of Object.entries(g.before)){
   const node=current.layout[key];if(!node||node.deleted)continue;
   Object.assign(node,g.kind==='resize'?{w:canvasNodeWidth(g.width+dx/g.view.zoom),customWidth:true}:{x:r.x+dx/g.view.zoom,y:r.y+dy/g.view.zoom});paint(key);
  }
  graph.overlay();
 };
 function finish(e,cancelled=false){
  if(!pointers.delete(e.pointerId))return;
  if(pinch){pinch=null;gesture=null;rememberView();return;}
  const g=gesture;gesture=null;if(!g)return;
  if(g.moved){suppressClick=true;setTimeout(()=>suppressClick=false,0);
   if(g.before)edit(g.before);
   if(g.kind==='pan')rememberView();
   if(g.kind==='box'){
    const box=$('#selection-box'),r=box.getBoundingClientRect();box.hidden=true;if(!g.append)current.selected.clear();
    for(const [key,n] of current.nodes){const nr=n.getBoundingClientRect();if(!n.hidden&&nr.left<=r.right&&nr.right>=r.left&&nr.top<=r.bottom&&nr.bottom>=r.top)current.selected.add(key);paint(key);}chrome();
   }
  }else if(!cancelled){
   if(g.key){const el=current.nodes.get(g.key);if(g.append||!current.selected.has(g.key)||current.selected.size===1)select(g.key,g.append);if(adding&&el.asset){if(current.selected.has(g.key))choose(el,g.append);else{referenceVersion++;removeReference(g.key);}}else if(!g.append)graph.activate(g.key,e);}
   else{clearSelection();close();graph.close();}
  }
 }
 surface.onpointerup=e=>finish(e);surface.onpointercancel=e=>finish(e,true);
 surface.addEventListener('click',e=>{if(suppressClick)e.stopPropagation();},true);
 document.addEventListener('keydown',e=>{
  if(!current||e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,[contenteditable],.graph-editor'))return;
  if(e.key==='Escape'){close();clearSelection();}
  if((e.key==='Delete'||e.key==='Backspace')&&current.selected.size){e.preventDefault();if(!e.repeat)remove();}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?commands.redo():commands.undo();}
  if(e.key==='Enter'&&e.target.matches('.node')){e.preventDefault();const key=e.target.dataset.key;select(key,e.shiftKey);if(!e.shiftKey)graph.activate(key);}
 });
 function forget(id){const b=boards.get(id);if(b)clearTimeout(b.timer);boards.delete(id);}
 function reset(){graph.reset();for(const id of boards.keys())forget(id);current=null;referenceVersion++;panel.hidden=true;}
 window.addEventListener('beforeunload',e=>{if([...boards.values()].some(b=>Object.keys(b.dirty).length||b.status==='正在保存…')){e.preventDefault();e.returnValue='';}});
 function pickUpload(p){if(app.requireUser()){uploadPoint=p;$('#board-files').click();}}
 const graph=mountGraph({app,studio,surface,world,current:()=>current,live,node,select,paint,save,flush,queued,draw,edit,chrome,worldPoint,applyView,rememberView,pickUpload,remove,fit});
 return {render,updateTask,result:(task,index)=>graph.result(task,index),open,placeTask,forget,reset};
}
