import {DEFAULT_TEXT_MAX_TOKENS,MAGI_2_5,TEXT_IMAGE_LIMIT,TEXT_NODE_CONTENT_LIMIT,applyModel,isNanoBanana3,isNanoBananaVector,jituVideoModel,jituVideoRatioLabel,nanoBananaResolutions,nanoBananaTask,toapisModel,videoDurationLabel,videoRatiosForMode} from './providers.js';
import {mountGraphNav} from './graph-nav.js';
import {editAuxNode} from './node-assistant.js';
import {openMediaTools} from './media-tools.js';
import {mountPrompt} from './prompt-editor.js';
import {imageResolutions,resolutionLabel} from './parameters.js';
import {configureJituDuration,mountJituResolution,mountJituVideoOptions} from './jitu-video.js';
import {mountNanoBananaOptions} from './nano-banana.js';
import {mountMagiVideoOptions} from './magi-video.js';

const labels={text:'文本',image:'图片',video:'视频',audio:'音频',file:'文档',script:'脚本',group:'分组'};
const creatableKinds=['text','image','video'];
const nodeWidth=310;
const minNodeWidth=80;
const maxNodeWidth=2000;
const defaultEditorWidth=640;
const defaultEditorGutter=24;
const textImageTypes=['image/png','image/jpeg','image/webp'];
const textImageTotalLimit=49*1024*1024;
const linkDragThreshold=5;
const newKey=()=>'node:'+crypto.randomUUID();
const el=(tag,cls,text)=>{const item=document.createElement(tag);if(cls)item.className=cls;if(text!=null)item.textContent=text;return item;};
const button=(text,action)=>{const item=el('button','',text);item.type='button';item.onclick=action;return item;};
const isNode=key=>key.startsWith('node:');
const taskRequest=task=>task.idempotencyKey||task.id;
const valueOf=t=>'task:'+taskRequest(t);
const legacyFrame=key=>/^task:[a-f0-9-]{36}$/.test(key);
const usesMediaPreview=(key,node)=>(isNode(key)||legacyFrame(key))&&['video','image'].includes(node?.kind)&&!node.media;
const storesVersions=kind=>['text','script','audio'].includes(kind);
const assetKind=type=>type.startsWith('application/')?'file':type.split('/')[0];
const validMedia=m=>m&&/^\/api\/(?:canvas\/[\da-f-]{36}\/[\da-f-]{36}|tasks\/[\da-f-]{36}\/(?:images\/\d+|references\/\d+|video))$/.test(m.url);
const taskMedia=(t,index=0)=>t?.status==='succeeded'&&!t.deletedImages?.includes(index)?{url:'/api/tasks/'+t.id+(t.mode==='video'?'/video':'/images/'+index),type:t.mode==='video'?'video/mp4':t.savedImages?.find(file=>file.index===index)?.type||'image/png',name:t.prompt.slice(0,50)}:null;
function normalizeMedia(input){if(!validMedia(input))throw Error('此素材暂时无法读取。');return input;}

export function canvasNodeWidth(width,fallback=nodeWidth){
 return Math.min(maxNodeWidth,Math.max(minNodeWidth,Number.isFinite(width)?width:fallback));
}

export function mountGraph(h){
 const {app,studio,surface,world}=h;
 const style=getComputedStyle(studio);
 const editorMaxWidth=parseFloat(style.getPropertyValue('--graph-editor-max-width'));
 const cssGutter=parseFloat(style.getPropertyValue('--graph-editor-gutter'));
 const editorGutter=Number.isFinite(cssGutter)?cssGutter:defaultEditorGutter;
 const frameBorders=2;
 const mediaNodeWidth=canvasNodeWidth(editorMaxWidth+frameBorders,defaultEditorWidth+frameBorders);
 const defaultMediaWidth=()=>canvasNodeWidth(Math.min(mediaNodeWidth,studio.clientWidth-editorGutter+frameBorders));
 const mediaNodeHeight=width=>(width-frameBorders)*9/16+32+frameBorders;
 let boardId,active=null,drawer=null,clipboard=null,wire=null,paths=null,frame=0,space=false,picking=null,editorEvents=null,editorPosition=null;
 const textUploads=new Set();
 const busy=new Set(),executing=new Set(),maskFiles=new Map(),legacyTasks=new Map(),variants=new Map();
 const resultRoots=new Map(),nodeHistory=new Map(),ownedRequests=new Map();
 let historyDialog;
 const b=()=>h.current();
 const box=key=>b()?.layout[key];
 const hasDefaultMediaWidth=(key,node)=>!node.customWidth&&(canvasNodeWidth(node.w)===nodeWidth||node.w===mediaNodeWidth)&&usesMediaPreview(key,node);
 const layoutWidth=(key,node=box(key))=>hasDefaultMediaWidth(key,node)?mediaNodeWidth:canvasNodeWidth(node.w);
 const displayWidth=(key,node=box(key))=>hasDefaultMediaWidth(key,node)?defaultMediaWidth():canvasNodeWidth(node.w);
 const task=id=>id&&app.allTasks().find(t=>taskRequest(t)===id);
 const selected=()=>[...(b()?.selected||[])].filter(k=>b().nodes.has(k)&&!box(k)?.hidden);
 const act=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(e=>app.toast(e.message||String(e)));
 const nav=mountGraphNav({studio,surface,onAction:(name,p)=>act(action)(name,p),geometry:()=>({
  boxes:b()?[...b().nodes].filter(([k,n])=>!n.hidden).map(([k,n])=>({...box(k),w:displayWidth(k),h:n.offsetHeight,selected:b().selected.has(k)})):[],
  view:b()?.view||{x:0,y:0,zoom:1},width:surface.clientWidth,height:surface.clientHeight
 })});
 function locate(p){
  const r=surface.getBoundingClientRect();return h.worldPoint({x:p.clientX-r.left,y:p.clientY-r.top});
 }
 function center(){return h.worldPoint({x:surface.clientWidth*.44,y:surface.clientHeight*.37});}
 function snap(keys){return Object.fromEntries(keys.filter(k=>box(k)).map(k=>[k,structuredClone(box(k))]));}
 function change(key,fields,refresh=true){
  Object.assign(box(key),fields);h.save(b(),{[key]:box(key)});if(refresh)h.draw();
 }
 function commit(before){h.edit(before);h.draw();}
 function create(kind,point,fields={}){
  if(!app.requireUser())throw Error('登录后即可创建节点。');
  const key=newKey(),n={...(point||center()),w:kind==='group'?220:nodeWidth,kind,title:labels[kind],prompt:'',inputs:[],...fields};
  if(usesMediaPreview(key,n)&&fields.w==null){
   n.w=mediaNodeWidth;
   if(!point){
    const width=defaultMediaWidth()*b().view.zoom;
    n.x=h.worldPoint({x:Math.max(0,(studio.clientWidth-width)/2),y:0}).x;
   }
  }
  b().layout[key]=n;const before={[key]:{...structuredClone(n),hidden:true}};
  commit(before);h.select(key,false);return key;
 }
 function record(key){
  const n=box(key);
  if(n?.kind)return n;
  const asset=b().nodes.get(key)?.asset;
  if(asset){const type=assetKind(asset.type);return {...n,kind:type,title:asset.name,prompt:'',inputs:[],media:{url:asset.url||'/api/canvas/'+b().thread.id+'/'+asset.id,type:asset.type,name:asset.filename||asset.name}};}
  const variant=variants.get(key);
  if(variant)return {...variant.data,...n};
  const t=legacyTasks.get(key);
  if(t)return {...n,kind:t.mode==='video'?'video':'image',title:labels[t.mode==='video'?'video':'image'],prompt:t.prompt,settings:t.uiSettings||{},request:taskRequest(t),inputs:(t.references||[]).filter(r=>r.kind!=='mask').map(r=>'ref:'+t.id+':'+r.index)};
  if(key?.startsWith('ref:')&&!n?.deleted){
   const [,id,index]=key.split(':');
   const ref=app.rows().find(job=>job.id===id)?.references?.find(ref=>String(ref.index)===index);
   if(ref)return {...n,kind:assetKind(ref.type),title:ref.name,prompt:'',inputs:[],media:{url:`/api/tasks/${id}/references/${index}`,type:ref.type,name:ref.name}};
  }
  return null;
 }
 function ensure(key){const n=record(key);if(!n)throw Error('节点暂未就绪');if(!box(key).kind)Object.assign(box(key),n);return box(key);}
 function media(key){
  if(b()?.nodes.get(key)?.asset?.pending||b()?.nodes.get(key)?.asset?.failed)return null;
  const n=record(key),result=variants.get(key),t=result?.task||(n?.request?task(n.request):legacyTasks.get(key));
  const version=currentVersion(key,n),job=version?.task||t,index=version?.index??result?.index??0;
  const item=taskMedia(job,index)||n?.media;
  if(!item||job?.status!=='succeeded'||job.mode==='video')return item;
  return {...item,preview:app.imageResult(job,index)?.url};
 }
 function inputMedia(key){
  const node=record(key),item=media(key);
  if(node?.kind==='video'||nodeHistory.has(key))return item;
  if(!['image','video'].includes(node?.kind)||item&&!usesMediaPreview(key,node))return item;
  const latest=Object.entries(b().layout)
   .filter(([,node])=>node.generatedFrom===key&&!node.hidden)
   .map(([resultKey,node])=>({resultKey,task:task(node.request)}))
   .filter(result=>result.task?.status==='succeeded').reverse().sort((a,b)=>b.task.createdAt-a.task.createdAt)[0];
  if(latest&&(!item||latest.task.createdAt>=task(node.request)?.createdAt))return media(latest.resultKey);
  return item;
 }
 function selectionGroup(keys){
  const groups=new Set(keys.filter(k=>box(k)?.kind==='group'));
  return [...new Set([...keys,...Object.keys(b().layout).filter(k=>groups.has(box(k)?.group)&&!box(k)?.hidden)])];
 }
 function dependencies(key){
  const node=record(key);
  return [...(node?.inputs||[]),...(node?.mentions||[]).map(item=>item.key).filter(source=>source!==key)];
 }
 function cycle(source,target){
  const stack=[source],seen=new Set();
  while(stack.length){const k=stack.pop();if(k===target)return true;if(seen.has(k))continue;seen.add(k);stack.push(...dependencies(k));}return false;
 }
 function connectionError(from,to,provider){
  if(!from||from==='group'||to==='group')return '请连接创作节点。';
  if(to==='text'&&!['text','image'].includes(from))return '文本节点可连接文本和参考图。';
  if(from==='file'&&(to!=='video'||provider==='toapis'))return '文档素材可连接即图视频节点。';
  if(to!=='image')return;
  if(from==='video')return '请先提取视频帧，再把帧图片连到生成节点。';
  if(from==='audio')return '音轨可以接入「合成视频与音轨」。';
 }
 function connect(source,target){
  if(!source||!target)return;
  const t=ensure(target),error=connectionError(record(source)?.kind,t.kind,t.settings?.videoProvider);
  if(error)throw Error(error);
  if(cycle(source,target))throw Error('这条线会形成循环。');
  if(t.inputs.includes(source))return;
  if(t.inputs.length>=80)throw Error('此节点的输入已达上限。');
  if(t.kind==='text'&&record(source).kind==='image'&&!textImageSources(target,t).includes(source)&&textImageSources(target,t).length>=TEXT_IMAGE_LIMIT){
   throw Error('此文本节点的参考图已达上限。');
  }
  const prev=snap([target]);t.inputs=[...t.inputs,source];commit(prev);
 }
 function addMenu(clientX,clientY,p,source,fromPort=false){
  const kinds=creatableKinds.filter(kind=>!source||!connectionError(record(source)?.kind,kind));
  const entries=kinds.map(kind=>({label:'新建'+labels[kind]+'节点',action:act(()=>{
   if(source&&(!record(source)||box(source).hidden))throw Error('原节点已移出画布。');
   const key=create(kind,p,{inputs:source?[source]:[]});
   if(fromPort)revealNode(key);
   inspect(key,false);
  })}));
  if(!fromPort)entries.push({label:'上传本地素材',action:()=>h.pickUpload(p)});
  nav.menu(clientX,clientY,entries,fromPort?'新建并连接节点':'画布操作');
 }
 function addFromPort(port){
  const source=port.closest('.node').dataset.key,n=box(source);
  const p={x:n.x+layoutWidth(source)+68,y:n.y};
  const newHeight=mediaNodeHeight(mediaNodeWidth);
  const obstacles=[...b().nodes].filter(([key,node])=>!node.hidden&&box(key).kind!=='group')
   .map(([key,node])=>({...box(key),w:layoutWidth(key),h:node.offsetHeight}))
   .filter(other=>other.x-24<p.x+mediaNodeWidth&&other.x+other.w+24>p.x).sort((a,b)=>a.y-b.y);
  for(const other of obstacles){
   if(p.y+newHeight+24>other.y&&p.y<other.y+other.h+24)p.y=other.y+other.h+24;
  }
  const r=port.getBoundingClientRect();
  port.focus({preventScroll:true});
  addMenu(r.right+6,r.top+r.height/2,p,source,true);
 }
 function revealNode(key){
  const node=b().nodes.get(key).getBoundingClientRect(),viewport=surface.getBoundingClientRect();
  const right=viewport.left+viewport.width*.83, bottom=viewport.top+viewport.height*.55;
  const dx=node.left>viewport.right-76?right-node.right:0;
  const dy=node.top>bottom-45?bottom-node.bottom:0;
  if(!dx&&!dy)return;
  b().view.x+=dx;b().view.y+=dy;h.applyView();h.rememberView();
 }
 function close(){
  picking=null;surface.classList.remove('graph-picking');active=null;
  editorEvents?.abort();editorEvents=null;drawer?.remove();drawer=null;editorPosition=null;
 }
 function setSettings(key,updates){change(key,{settings:{...app.defaults(),...record(key).settings,...updates}},false);}
 function imageFilename(item){
  const result=/^\/api\/tasks\/([\da-f-]{36})\/images\/(\d+)$/.exec(item.url);
  const ext=item.type==='image/jpeg'?'jpg':item.type.split('/')[1];
  const name=result?`image-meow-${result[1]}-${Number(result[2])+1}.${ext}`:item.name||`参考图.${ext}`;
  return name.replace(/[\r\n]/g,' ').slice(0,180);
 }
 function ownReferenceImage(key,node=record(key)){
  if(!variants.has(key)&&node?.media?.type.startsWith('image/'))return node.media;
 }
 function referenceImage(target,source){
  if(source===target)return ownReferenceImage(target);
  if(!box(source)?.hidden)return record(target)?.textReferences?.find(ref=>ref.key===source)?.media||inputMedia(source);
 }
 function mentionImages(target){
  const node=record(target);
  // Older prompts can already have reference images without a corresponding input link.
  const sources=new Set([target,...node.inputs,...(node.mentions||[]).map(ref=>ref.key)]);
  return [...sources].flatMap(key=>{
   const item=referenceImage(target,key);
   if(!item?.type.startsWith('image/')||!validMedia(item))return [];
   return [{key,name:imageFilename(item),url:item.preview||item.url,title:record(key).title}];
  });
 }
 function textImageSources(key,node=record(key)){
  return [...new Set([...node.inputs,...(node.mentions||[]).map(ref=>ref.key)])]
   .filter(source=>source!==key&&!box(source)?.hidden&&record(source)?.kind==='image');
 }
 function changeEditorModel(key,kind,selection){
  if(busy.has(key)||textUploads.has(key)){
   app.toast('请等待节点当前操作完成后再切换模型。');
   return;
  }
  if(!app.modelChoices(kind).includes(selection))return;
  const [provider,id]=app.splitModel(selection);
  const updates=applyModel({...app.defaults(),...ensure(key).settings},kind,provider,id);
  if(kind==='video'&&!app.videoInputOptions(id).includes(updates.videoInputMode))updates.videoInputMode='reference';
  if(kind==='image'&&provider==='toapis'){maskFiles.delete(key);change(key,{generationMask:undefined},false);}
  setSettings(key,updates);
  close();
  active=key;
  editor(key,true);
 }
 function nodeModel(kind,settings){
  if(kind==='text')return app.modelID('toapis',settings.textModel);
  if(kind==='video')return app.modelID(settings.videoProvider,settings.videoModel);
  return app.modelID(settings.imageProvider,settings.model);
 }
 function editor(key,focusPrompt){
  const n=ensure(key),settings={...app.defaults(),...n.settings},video=n.kind==='video',text=n.kind==='text';
  const kind=text?'text':video?'video':'image';
  const nano=kind==='image'&&isNanoBanana3(settings),nanoTask=nano?nanoBananaTask(settings):'';
  const provider=text?'toapis':video?settings.videoProvider:settings.imageProvider;
  const modelID=text?settings.textModel:video?settings.videoModel:settings.model;
  const model=provider==='toapis'?toapisModel(modelID,kind):null;
  const magi=video&&model&&modelID===MAGI_2_5;
  const jituVideo=video&&provider==='jitu';
  const panel=el('section','graph-editor');drawer=panel;
  panel.setAttribute('aria-label','生成编辑器');
  const events=new AbortController();editorEvents=events;
  const head=el('header','graph-editor-head');
  const glyph=el('span','graph-editor-icon');glyph.innerHTML=app.icon(text?'edit':video?'video':'image');
  const title=el('div','graph-editor-title');title.append(el('strong','','生成编辑器'),el('span','',n.title));
  const exit=button('×',close);exit.className='graph-editor-close';exit.setAttribute('aria-label','关闭生成编辑器');
  const handle=el('span','graph-editor-handle');handle.setAttribute('aria-hidden','true');
  head.append(glyph,title,handle,exit);panel.append(head);
  const inputList=el('div','graph-inputs');inputList.setAttribute('aria-label','参考素材');
  function pickInputs(){panel.hidden=true;surface.classList.add('graph-picking');surface.focus();picking=key;}
  const add=button('',()=>pickInputs());add.className='graph-reference-add';add.innerHTML=app.icon('plus');add.title='从画布添加参考素材';add.setAttribute('aria-label',add.title);
  const upload=el('input');upload.type='file';upload.accept=textImageTypes.join(',');upload.multiple=true;upload.hidden=true;
  const uploadButton=button('上传参考图',()=>upload.click());
  uploadButton.className='graph-reference-upload';
  uploadButton.disabled=textUploads.has(key);
  upload.onchange=act(async()=>{
   const files=[...upload.files];upload.value='';
   if(!files.length)return;
   uploadButton.disabled=true;
   try{await uploadTextImages(key,files);}
   finally{uploadButton.disabled=false;}
  });
  function inputTile(source,item,remove){
   const tile=el('div','graph-reference');
   if(item?.type.startsWith('image/')){
    const preview=button('',()=>app.previewImage(item.preview||item.url,source.title));
    preview.title=source.title;preview.setAttribute('aria-label','预览 '+source.title);
    const img=el('img');img.src=item.preview||item.url;img.alt='';
    img.onerror=()=>{img.alt='暂不可用';preview.title='参考图暂不可用 · '+source.title;};
    preview.append(img);tile.append(preview);
   }else{tile.classList.add('graph-reference-text');tile.append(el('span','',source.title));}
   if(remove){
    const exit=button('×',remove);exit.className='graph-reference-remove';exit.setAttribute('aria-label','移除参考 '+source.title);tile.append(exit);
   }
   return tile;
  }
  function removeInput(source){
   const before=snap([key]),node=ensure(key);
   node.inputs=node.inputs.filter(input=>input!==source);
   if(node.textReferences)node.textReferences=node.textReferences.filter(ref=>ref.key!==source);
   if(node.mentions?.some(ref=>ref.key===source)){
    node.mentions=node.mentions.filter(ref=>ref.key!==source);
    draft.sync(node[promptField]||'',node.mentions);
   }
   commit(before);
  }
  function renderInputs(){
   const scroll=inputList.scrollLeft,tiles=[],node=record(key);
   if(!node)return;
   const ownImage=ownReferenceImage(key,node);
   if(ownImage)tiles.push(inputTile(node,ownImage));
   for(const src of node.inputs.filter(k=>!box(k)?.hidden)){
    const source=record(src);if(!source||text&&!['image','text'].includes(source.kind))continue;
    tiles.push(inputTile(source,text&&source.kind==='image'?referenceImage(key,src):inputMedia(src),()=>removeInput(src)));
   }
   const mentioned=new Set([key,...node.inputs]);
   for(const {key:src,name} of node.mentions||[]){
    if(mentioned.has(src)||box(src)?.hidden)continue;
    mentioned.add(src);
    const item=referenceImage(key,src);if(!item)continue;
    tiles.push(inputTile({title:name},item,()=>removeInput(src)));
   }
   inputList.replaceChildren(...tiles,add,...(text?[uploadButton,upload]:[]));inputList.scrollLeft=scroll;
  }
  panel.append(inputList);
  if(text){
   const field=el('label','graph-text-content-field','节点正文');
   const output=el('textarea','graph-text-content');
   let beforeEdit;
   output.value=n.prompt;output.maxLength=TEXT_NODE_CONTENT_LIMIT;output.rows=3;output.disabled=busy.has(key);
   output.onfocus=()=>{beforeEdit=structuredClone(box(key));};
   output.oninput=()=>{
    change(key,{prompt:output.value},false);
    const summary=b().nodes.get(key)?.querySelector('.graph-prompt');
    if(summary)summary.textContent=output.value;
   };
   output.onchange=()=>{
    const node=box(key);
    if(!beforeEdit||!node||node.deleted||beforeEdit.prompt===node.prompt)return;
    saveLocalVersion(b(),key,beforeEdit,node,node);
    updateHistoryButton(key,node,b().nodes.get(key)?.querySelector('header'));
   };
   field.append(output);panel.append(field);
  }
  const prompt=el('div','graph-editor-prompt');
  prompt.hidden=nanoTask==='upscale';
  const promptField=text?'generationPrompt':'prompt';
  const draft=mountPrompt(prompt,{
   value:n[promptField]||'',mentions:n.mentions||[],
   maxLength:magi?model.promptLimit*2:10000,
   placeholder:text?'输入提示词，可用 @ 引用参考图…':(video?'描述画面如何运动':'描述想生成的画面')+'，输入 @ 引用参考图…',
   resolveImage:src=>{const item=referenceImage(key,src);return item?.preview||item?.url;},
   onChange:()=>savePrompt()
  });
  const ratio=el('div','graph-custom-ratio');ratio.hidden=settings.ratio!=='custom'||video||text;
  for(const [name,label] of [['customRatioWidth','宽'],['customRatioHeight','高']]){
   const field=el('label','',label),input=el('input');input.type='number';input.min='0.001';input.max='10000';input.step='any';input.value=settings[name];
   input.oninput=()=>{settings[name]=+input.value;setSettings(key,{[name]:settings[name]});updateRatioLabel();};field.append(input);ratio.append(field);
  }
  panel.append(prompt,ratio);
  const toolBar=el('footer','graph-editor-tools'),controls=el('div','graph-controls');
  toolBar.classList.toggle('graph-jitu-video-tools',jituVideo);
  const menu=el('div','graph-editor-menu');menu.hidden=true;menu.id='graph-editor-menu';
  let popup=null,activeOption=-1;
  function dismiss(focus=false){
   if(!popup)return;
   const trigger=popup.trigger;trigger.setAttribute('aria-expanded','false');
   popup=null;activeOption=-1;menu.hidden=true;prompt.removeAttribute('aria-activedescendant');prompt.removeAttribute('aria-controls');
   if(focus)trigger.focus({preventScroll:true});
  }
  function positionMenu(){
   if(!popup||menu.hidden||panel.hidden)return;
   const zoom=b().view.zoom;
   const bounds=studio.getBoundingClientRect(),r=panel.getBoundingClientRect();
   const anchor=popup.trigger.getBoundingClientRect(),above=popup.asset?r.top:anchor.top;
   const maxAbove=(above-bounds.top-12)/zoom,maxBelow=(bounds.bottom-anchor.bottom-12)/zoom;
   const opensUp=maxAbove>=Math.min(144,menu.scrollHeight)||maxAbove>=maxBelow;
   menu.style.maxHeight=Math.max(42,opensUp?maxAbove:maxBelow)+'px';
   menu.style.setProperty('--graph-menu-max-width',`${Math.min(310,(bounds.width-16)/zoom)}px`);
   const size=menu.getBoundingClientRect();
   const left=Math.max(bounds.left+8,Math.min(anchor.left,bounds.right-size.width-8));
   const top=opensUp?above-size.height-6*zoom:anchor.bottom+6*zoom;
   menu.style.left=(left-r.left)/zoom-panel.clientLeft+'px';
   menu.style.top=(top-r.top)/zoom-panel.clientTop+'px';
  }
  function showMenu(trigger,label,entries,{asset=false,focus=true,emptyText=''}={}){
   dismiss();popup={trigger,asset};trigger.setAttribute('aria-expanded','true');
   menu.replaceChildren(el('div','graph-menu-title',label));menu.setAttribute('aria-label',label);
   menu.setAttribute('role',asset?'listbox':'menu');
   if(asset)prompt.setAttribute('aria-controls',menu.id);
   for(const [index,entry] of entries.entries()){
    const item=button('',()=>{dismiss(!asset);entry.apply();});
    item.className='graph-menu-item';item.id=`graph-menu-option-${index}`;item.tabIndex=-1;
    item.setAttribute('role',asset?'option':entry.current==null?'menuitem':'menuitemradio');
    if(asset)item.setAttribute('aria-selected','false');
    if(entry.current!=null)item.setAttribute('aria-checked',String(entry.current));
    if(entry.icon)item.insertAdjacentHTML('beforeend',entry.icon);
    if(entry.image){const thumb=el('img');thumb.src=entry.image;thumb.alt='';thumb.loading='lazy';item.append(thumb);}
    const content=el('span','graph-menu-caption',entry.label);if(entry.detail)content.append(el('small','',entry.detail));
    item.append(content);if(entry.current)item.append(el('span','graph-option-check','✓'));
    menu.append(item);
   }
   if(!entries.length&&emptyText)menu.append(el('div','graph-menu-empty',emptyText));
   menu.hidden=false;positionMenu();
   if(focus){const current=entries.findIndex(entry=>entry.current);highlight(current<0?0:current,true);}
  }
  function highlight(index,focus){
   const items=[...menu.querySelectorAll('button')];if(!items.length)return;
   activeOption=(index+items.length)%items.length;
   for(const [i,item] of items.entries()){
    item.classList.toggle('highlighted',i===activeOption);
    if(popup.asset)item.setAttribute('aria-selected',String(i===activeOption));
   }
   const item=items[activeOption];
   if(popup.asset)prompt.setAttribute('aria-activedescendant',item.id);
   if(focus)item.focus({preventScroll:true});
   item.scrollIntoView({block:'nearest'});
  }
  function mentionAtCaret({value,mentions}=draft.read()){
   const {start,end}=draft.selection();
   if(start!==end)return null;
   const from=mentions.reduce((offset,ref)=>ref.start+ref.name.length<=end?Math.max(offset,ref.start+ref.name.length):offset,0);
   const match=/[@＠]([^@＠\n，。！？、；]*)$/u.exec(value.slice(from,end));
   return match?{start:from+match.index,end,query:match[1]}:null;
  }
  function savePrompt({value,mentions}=draft.read()){
   const previous=box(key).mentions||[];
   change(key,{[promptField]:value.slice(0,draft.maxLength),mentions:mentions.slice(0,80)},false);
   if(mentions.length!==previous.length||mentions.some((ref,i)=>ref.key!==previous[i]?.key||ref.name!==previous[i]?.name))renderInputs();
   if(!text){
    const summary=b().nodes.get(key)?.querySelector('.graph-prompt');if(summary)summary.textContent=value;
   }
  }
  function pickImage(item,selection){
   if(!mentionImages(key).some(ref=>ref.key===item.key&&ref.name===item.name))return;
   const {mentions}=draft.read();
   if(mentions.length>=80&&!mentions.some(ref=>ref.start>=selection.start&&ref.start+ref.name.length<=selection.end)){
    app.toast('此提示词引用的素材已达上限。');return;
   }
   if(!draft.replace(selection.start,selection.end,item.name,{key:item.key,name:item.name})){
    app.toast(`提示词最多 ${magi?model.promptLimit:10000} 个字符。`);return;
   }
   savePrompt();
  }
  function showAssets(selection,focus=false){
   const query=selection.query?.trim().toLocaleLowerCase()??'';
   const images=mentionImages(key);
   const entries=images.filter(item=>[item.name,item.title].some(s=>s.toLocaleLowerCase().includes(query)))
    .map(item=>({label:item.name,detail:item.name===item.title?'':item.title,image:item.url,apply:()=>pickImage(item,selection)}));
   showMenu(mention,'引用参考图',entries,{asset:true,focus,
    emptyText:images.length?'没有匹配的参考图':'请先添加参考图或连接图片节点。'});
   popup.selection=selection;
   popup.images=JSON.stringify(images);
  }
  const mention=button('@',()=>{
   if(popup?.asset&&popup.selection.query==null){dismiss();return;}
   const typed=mentionAtCaret();
   // The toolbar opens the full list. Only consume a bare @ next to the caret.
   const selection=typed?.query===''?{start:typed.start,end:typed.end}:draft.selection();
   showAssets(selection,true);
  });
  mention.className='graph-mention';mention.title='引用参考图';mention.setAttribute('aria-label',mention.title);
  mention.setAttribute('aria-haspopup','listbox');mention.setAttribute('aria-expanded','false');
  toolBar.append(mention);
  toolBar.append(controls);
  let updateRatioLabel=()=>{},updateAdvancedRatio=()=>{};
  function parameter(name,label,options,labelFor=String){
   const isRatio=name==='ratio'||name==='videoRatio';
   const toggle=button('',()=>{
    if(popup?.trigger===toggle){dismiss();return;}
    showMenu(toggle,label,options.map(value=>({
     label:labelFor(value),
     current:value===settings[name],
     icon:isRatio?(value==='custom'?app.icon('ratio'):app.ratioPreview({ratio:value})):null,
     apply:()=>{
      if(name==='sourceModel'){changeEditorModel(key,kind,value);return;}
      const changes={[name]:value};
      if(name==='videoInputMode'&&magi&&!videoRatiosForMode(model,value).includes(settings.videoRatio))changes.videoRatio='16:9';
      Object.assign(settings,changes);setSettings(key,changes);update();
      if(name==='ratio')ratio.hidden=value!=='custom';
      if(name==='videoRatio')updateAdvancedRatio(value);
      if(name==='videoInputMode'){close();active=key;editor(key,false);}
     }
    })));
   });
   toggle.className='graph-parameter';
   if(name==='sourceModel')toggle.classList.add('graph-model-parameter');
   toggle.setAttribute('aria-haspopup','menu');toggle.setAttribute('aria-expanded','false');
   const value=el('span'),icon=el('span','graph-parameter-icon');
   icon.innerHTML=app.icon(({ratio:'ratio',videoRatio:'ratio',count:'stack',videoSeconds:'clock'})[name]||'image');
   value.className='graph-parameter-value';toggle.append(icon,value,el('span','graph-chevron'));
   function update(){value.textContent=name==='ratio'&&settings.ratio==='custom'?`${settings.customRatioWidth}:${settings.customRatioHeight}`:labelFor(settings[name]);toggle.setAttribute('aria-label',label+' '+value.textContent);}
   update();controls.append(toggle);return update;
  }
  const currentModel=nodeModel(kind,settings),models=app.modelChoices(kind);
  settings.sourceModel=models.includes(currentModel)?currentModel:null;
  parameter('sourceModel','模型',models,value=>value?app.choiceName(value):'请选择模型');
  const textOptions=[];
  if(text){
   const options=el('div','graph-text-options');
   function numberOption(name,label,{value,min,max,step,placeholder,parse}){
    const field=el('label','',label),input=el('input');
    input.type='number';input.min=min;input.step=step;
    if(max!=null)input.max=max;
    if(placeholder)input.placeholder=placeholder;
    input.value=value??'';
    input.oninput=()=>{
     if(input.validity.valid)setSettings(key,{[name]:input.value===''?null:parse(input.value)});
    };
    field.append(input);options.append(field);textOptions.push(input);
   }
   numberOption('textTemperature','温度',{
    value:settings.textTemperature,min:0,max:model?.temperatureMax,step:'any',placeholder:'模型默认',parse:Number
   });
   numberOption('textMaxTokens','最大输出 token',{
    value:settings.textMaxTokens??DEFAULT_TEXT_MAX_TOKENS,min:1,max:Number.MAX_SAFE_INTEGER,step:1,placeholder:String(DEFAULT_TEXT_MAX_TOKENS),parse:Number
   });
   panel.append(options);
  }
  let resolutionControls;
  if(video){
   const videoSpec=model||jituVideoModel(modelID);
   if(jituVideo){
    resolutionControls=el('div');
    controls.append(mountJituResolution(resolutionControls,settings,changes=>{
     Object.assign(settings,changes);setSettings(key,changes);
    },{disabled:busy.has(key)}));
    const duration=el('label','jitu-video-field graph-video-duration','时长'),select=el('select');
    select.disabled=busy.has(key);
    configureJituDuration(select,settings,value=>{settings.videoSeconds=value;setSettings(key,{videoSeconds:value});});
    duration.append(select);controls.append(duration);
   }
   const adaptive=model?.adaptiveFrames&&settings.videoInputMode!=='reference';
   if(adaptive)controls.append(el('span','graph-provider-note','自适应比例'));
   else parameter('videoRatio','比例',videoRatiosForMode(videoSpec,settings.videoInputMode),jituVideo?jituVideoRatioLabel:String);
   const min=videoSpec?.minSeconds??4,max=videoSpec?.maxSeconds??10;
   const durations=Array.from({length:max-min+1},(_,i)=>i+min);
   if(!jituVideo)parameter('videoSeconds','时长',durations,videoDurationLabel);
   if(model){
    parameter('videoResolution','清晰度',model.resolutions);
    parameter('videoInputMode','参考方式',app.videoInputOptions(modelID),mode=>app.videoInputLabel(modelID,mode));
   }
  }else if(!text){
   if(nanoTask==='upscale')controls.append(el('span','graph-provider-note','保持原图比例'));
   else updateRatioLabel=parameter('ratio','比例',model?.ratios||['1:1','4:3','3:4','16:9','9:16','3:2','2:3','custom'],v=>v==='custom'?'自定义比例':v);
   if(!model||model.resolutions.length)parameter('resolution','清晰度',nano?nanoBananaResolutions(nanoTask):model?.resolutions||imageResolutions,resolutionLabel);
   if(!model)parameter('count','张数',Array.from({length:16},(_,i)=>i+1),v=>v+' 张');
  }
  let setCustomRatio;
  if(nano){
   const options=el('details','nano-banana-options'),fields=el('div');
   options.append(el('summary','','Nano Banana 3 设置'),fields);options.open=Boolean(nanoTask);
   mountNanoBananaOptions(fields,settings,(updates,field)=>{
    setSettings(key,updates);close();active=key;editor(key,false);
    const details=drawer.querySelector('.nano-banana-options');details.open=true;
    details.querySelector(`[name="${field}"]`)?.focus({preventScroll:true});
   });
   panel.append(options);
  }
  if(jituVideo){
   const advanced=el('details','jitu-video-options');
   const fields=el('div');
   advanced.append(el('summary','','即图高级设置'),fields);
   advanced.open=settings.videoRatio==='custom';
   setCustomRatio=mountJituVideoOptions(fields,settings,(name,value)=>{
    settings[name]=value;setSettings(key,{[name]:value});
   },{disabled:busy.has(key)});
   updateAdvancedRatio=ratio=>{setCustomRatio(ratio);if(ratio==='custom')advanced.open=true;};
   panel.append(advanced);
  }
  if(magi){
   const advanced=el('details','magi-video-options'),fields=el('div');
   advanced.append(el('summary','','MAGI-2.5 设置'),fields);
   mountMagiVideoOptions(fields,settings,changes=>{
    Object.assign(settings,changes);setSettings(key,changes);
   },{disabled:busy.has(key)});
   panel.append(advanced);
  }
  const profile=app.profileFor(provider);
  if(profile)panel.append(el('div','graph-provider-note','使用 '+profile.name));
  if(video&&model&&!['text','reference'].includes(settings.videoInputMode)){
   panel.append(el('div','graph-provider-note','按画布参考图的顺序读取首尾帧。'));
  }
  const mask=el('input');mask.type='file';mask.accept='image/png';mask.hidden=true;
  const maskLabel=el('div','graph-mask-label');
  function maskName(){return maskFiles.get(key)?.name||record(box(key).generationMask)?.title;}
  function showMask(){const name=maskName();maskLabel.hidden=!name;maskLabel.textContent=name?'遮罩 · '+name:'';}
  mask.onchange=()=>{if(mask.files[0]){maskFiles.set(key,mask.files[0]);change(key,{generationMask:undefined},false);}showMask();};showMask();
  const more=button('',()=>openTools());more.innerHTML=app.icon('more');more.className='graph-editor-more';more.setAttribute('aria-label','更多生成选项');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');
  function openTools(shortcuts=false){
   if(popup?.trigger===more){dismiss();return;}
   const entries=shortcuts?[]:[{label:'从画布选择输入',apply:pickInputs},{label:'切换 API',apply:()=>document.querySelector('#header-key').click()}];
   if(!video&&!text){
    for(const [label,text] of [['角色三视图','生成同一角色的正面、侧面和背面三视图。'],['多机位九宫格','保持主体和场景一致，生成九宫格的不同机位视角。']]){
     entries.push({label,apply:()=>{const value=draft.read().value,start=value.endsWith('/')?value.length-1:value.length;
      draft.replace(start,value.length,(start?'\n':'')+text);savePrompt();}});
    }
    if(!model)entries.push({label:'局部重绘 · 上传 PNG 遮罩',apply:()=>mask.click()});
    if(maskName())entries.push({label:'移除遮罩',apply:()=>{maskFiles.delete(key);mask.value='';change(key,{generationMask:undefined},false);showMask();}});
   }
   if(entries.length)showMenu(more,shortcuts?'快捷工具':'更多生成选项',entries,{focus:!shortcuts});
  }
  const run=button('生成'+labels[n.kind],act(()=>{
   const options=[...textOptions,...(resolutionControls?.querySelectorAll('input[required]')||[])];
   if(options.every(input=>input.reportValidity()))return runNode(key);
  }));run.className='graph-primary';run.disabled=busy.has(key);
  mention.hidden=nanoTask==='upscale';
  toolBar.append(more,run);
  if(!text&&!video&&!model)panel.append(mask,maskLabel);
  panel.append(toolBar,menu);renderInputs();studio.append(panel);
  editorPosition=positionEditor(key,panel,head,()=>dismiss(),positionMenu);
  panel.addEventListener('referenceschange',event=>{
   const node=record(key);
   if(!node)return;
   if(event.detail?.restorePrompt)draft.sync(node[promptField]||'',node.mentions||[]);
   renderInputs();draft.refreshImages();
   if(popup?.asset&&popup.images!==JSON.stringify(mentionImages(key)))showAssets(popup.selection,menu.contains(document.activeElement));
  });
  function updatePrompt(event){
   if(event.isComposing)return;
   const previous=box(key)[promptField]||'',current=draft.read();
   savePrompt(current);
   const selection=mentionAtCaret(current);
   // Some keyboards commit text without exposing the inserted characters in event.data.
   if(selection&&(popup?.selection?.query!=null||/[@＠]/u.test(event.data??'')||current.value[selection.start]!==previous[selection.start]))showAssets(selection);
   else if(popup?.asset)dismiss();
   else if(event.type==='input'&&!video&&!text&&current.value.endsWith('/'))openTools(true);
  }
  prompt.addEventListener('input',updatePrompt);
  prompt.addEventListener('compositionend',updatePrompt);
  panel.addEventListener('keydown',e=>{
   if(e.isComposing)return;
   if(e.target===prompt&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();run.click();return;}
   if(!popup){if(e.key==='Escape'){e.stopPropagation();close();b()?.nodes.get(key)?.focus({preventScroll:true});}return;}
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();const fromPrompt=e.target===prompt;dismiss(!fromPrompt);return;}
   if(e.key==='Tab'){dismiss();return;}
   if(['ArrowDown','ArrowUp'].includes(e.key)&&(menu.contains(e.target)||e.target===prompt)){
    e.preventDefault();const next=e.key==='ArrowDown'?activeOption+1:activeOption<0?-1:activeOption-1;
    highlight(next,e.target!==prompt);return;
   }
   if(e.target===prompt&&e.key==='Enter'&&(popup.asset||popup.trigger===more)){
    const option=menu.querySelector('.highlighted')||menu.querySelector('button');
    if(option){e.preventDefault();option.click();}
   }
  });
  document.addEventListener('pointerdown',e=>{if(popup&&!menu.contains(e.target)&&!popup.trigger.contains(e.target)&&!(popup.asset&&e.target===prompt))dismiss();},{capture:true,signal:events.signal});
  prompt.addEventListener('click',()=>{
   if(!popup?.asset)return;
   const selection=popup.selection.query==null?null:mentionAtCaret();
   if(selection)showAssets(selection);else dismiss();
  });
  (focusPrompt?prompt:b().nodes.get(key))?.focus({preventScroll:true});
 }
 function positionEditor(key,panel,head,dismiss,positionMenu){
  const docked=usesMediaPreview(key,record(key));
  let offset,drag,studioWidth,studioHeight,panelHeight,nodeHeight;
  const clamp=(value,max)=>Math.min(Math.max(8,value),Math.max(8,max-8));
  function anchor(){
   const node=b()?.nodes.get(key);if(!node)return null;
   const r=node.getBoundingClientRect(),bounds=studio.getBoundingClientRect();
   return {x:r.left-bounds.left,y:r.top-bounds.top,right:r.right-bounds.left,bottom:r.bottom-bounds.top,height:node.offsetHeight};
  }
  function setOffset(x,y,point,editor){
   const zoom=b().view.zoom;
   offset={x:(clamp(x,studio.clientWidth-editor.width)-point.x)/zoom,y:(clamp(y,studio.clientHeight-editor.height)-point.y)/zoom};
  }
  function place(){
   if(panel.hidden)return;
   const point=anchor();
   if(!point||box(key)?.hidden){close();return;}
   const zoom=b().view.zoom,gap=14*zoom,editor=panel.getBoundingClientRect();
   const width=studio.clientWidth,height=studio.clientHeight;
   const viewportChanged=studioWidth!==width||studioHeight!==height;
   studioWidth=width;studioHeight=height;
   if(docked&&!offset){
    const unscaledHeight=panel.offsetHeight;
    let top=point.bottom+gap;
    if(viewportChanged||panelHeight!==unscaledHeight||nodeHeight!==point.height){
     panelHeight=unscaledHeight;nodeHeight=point.height;
     const visibleTop=clamp(top,height-editor.height);
     if(visibleTop!==top){b().view.y+=visibleTop-top;h.applyView();top=visibleTop;}
    }
    panel.style.left=clamp((point.x+point.right-editor.width)/2,width-editor.width)+'px';
    panel.style.top=top+'px';
    positionMenu();
    return;
   }
   if(!offset){
    const below=point.bottom+gap,above=point.y-editor.height-gap,right=point.right+gap;
    const fitsBelow=below+editor.height<=height-8;
    const canPlaceBeside=!fitsBelow&&above<8&&right+editor.width<=width-8;
    const y=fitsBelow?below:above>=8?above:point.y+44*zoom;
    setOffset(canPlaceBeside?right:point.x,canPlaceBeside?point.y:y,point,editor);
   }else if(viewportChanged){
    setOffset(point.x+offset.x*zoom,point.y+offset.y*zoom,point,editor);
   }
   panel.style.left=point.x+offset.x*zoom+'px';
   panel.style.top=point.y+offset.y*zoom+'px';
   positionMenu();
  }
  head.onpointerdown=e=>{
   if(e.button!==0||e.target.closest('button'))return;
   e.preventDefault();dismiss();head.setPointerCapture(e.pointerId);
   drag={id:e.pointerId,x:e.clientX-panel.offsetLeft,y:e.clientY-panel.offsetTop};
  };
  head.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   const point=anchor();if(!point)return;
   setOffset(e.clientX-drag.x,e.clientY-drag.y,point,panel.getBoundingClientRect());
   place();
  };
  head.onlostpointercapture=()=>{drag=null;};
  if(docked){
   const resize=new ResizeObserver(place);
   resize.observe(panel);
   editorEvents.signal.addEventListener('abort',()=>resize.disconnect(),{once:true});
  }
  place();
  return place;
 }
 function inspect(key,focusPrompt=true){
  if(picking){
   const dest=picking;picking=null;surface.classList.remove('graph-picking');
   try{connect(key,dest);}catch(e){app.toast(e.message);}
   if(active===dest&&drawer?.hidden){h.select(dest,false);drawer.hidden=false;editorPosition?.();}return;
  }
  if(active===key&&drawer&&!drawer.hidden){if(focusPrompt)drawer.querySelector('.graph-editor-prompt').focus({preventScroll:true});return;}
  close();if(!b()?.nodes.has(key))return;const n=ensure(key);active=key;
  if(n.kind==='file'){const item=media(key);if(item)act(()=>downloadMedia(item))();}
  else if(['image','video','text'].includes(n.kind))editor(key,focusPrompt);
  else if(n.kind==='group')groupMenu(key);else act(()=>aux(key))();
 }
 async function persistFile(board,file,point){
  const id=crypto.randomUUID();const form=new FormData();form.set('file',file);form.set('x',point.x);form.set('y',point.y);
  const {asset}=await h.queued(board,()=>app.api('/api/canvas/'+board.thread.id+'/'+id,{method:'POST',body:form}));
  const media={url:'/api/canvas/'+board.thread.id+'/'+id,type:asset.type,name:asset.name};
  board.assets.set(id,asset);return {id,asset,media};
 }
 async function uploadTextImages(key,files){
  if(busy.has(key)||textUploads.has(key))throw Error('请等待此节点的当前操作完成。');
  const board=b(),node=ensure(key);
  if(textImageSources(key,node).length+files.length>TEXT_IMAGE_LIMIT)throw Error(`最多可添加 ${TEXT_IMAGE_LIMIT} 张参考图。`);
  if(node.inputs.length+files.length>80)throw Error('此节点的输入已达上限。');
  if(files.some(file=>!textImageTypes.includes(file.type)||!file.size||file.size>20*1024*1024)){
   throw Error('请使用单张 20 MiB 以内的 PNG、JPG 或 WebP 图片。');
  }
  const origin=nextTo(key,260);
  textUploads.add(key);
  try{
   for(const [index,file] of files.entries()){
    const point={x:origin.x,y:origin.y+index*280};
    const {id}=await persistFile(board,file,point);
    if(!h.live(board))return;
    const source='asset:'+id;
    board.layout[source]={...point,w:260};
    const currentNode=board.layout[key];
    const patch={[source]:board.layout[source]};
    if(currentNode&&!currentNode.deleted&&currentNode.inputs.length<80){
     currentNode.inputs=[...currentNode.inputs,source];
     patch[key]=currentNode;
    }
    h.save(board,patch);
    if(board===b())h.draw();
    if(!patch[key])break;
   }
   await h.flush(board);
  }finally{
   textUploads.delete(key);
   if(board===b())app.refreshStorage(false);
  }
 }
 async function derived(file,origin,title){
  const board=b(),point={x:box(origin).x+box(origin).w+64,y:box(origin).y};
  const {id,asset,media}=await persistFile(board,file,point);
  const key='asset:'+id;board.layout[key]={...point,w:280,kind:asset.type.split('/')[0],title:title||file.name,prompt:'',inputs:[origin],media};
  h.save(board,{[key]:board.layout[key]});if(board===b())h.draw();return key;
 }
 async function aux(key,kind=record(key).kind){
  const n=ensure(key),board=b(),previous=structuredClone(n);
  const requireSame=()=>{if(b()!==board||!h.live(board)||box(key)?.deleted)throw Error('请在原画布中继续编辑。');};
  const inputKeys=[...n.inputs,...(kind==='analysis'?[key]:[])];
  const inputs=inputKeys.map(k=>record(k)?.kind==='text'?{name:record(k).title,text:record(k).prompt,type:'text/plain'}:media(k)).filter(Boolean);
  await editAuxNode({kind,title:n.title,text:n.prompt,shots:n.shots||[],inputs,api:app.api,toast:app.toast,
   update:async fields=>{
    requireSame();
    if(kind==='analysis'){create('text',{x:n.x+n.w+70,y:n.y},{title:'视频解析',prompt:fields.text||'',inputs:[key]});return;}
    const entry=box(key),result={...entry,prompt:fields.text??entry.prompt,shots:fields.shots||entry.shots,title:fields.name||entry.title};
    if(kind==='script'&&versionContent(entry)!==versionContent(result)){
     entry.title=result.title;saveLocalVersion(board,key,previous,entry,result);h.draw();
    }else change(key,result);
   },
   save:async file=>{
    requireSame();
    const entry=box(key),point={x:entry.x,y:entry.y};
    const {id,media}=await persistFile(board,file,point);requireSame();
    const assetKey='asset:'+id;
    board.layout[assetKey]={...point,w:280,hidden:true};h.save(board,{[assetKey]:board.layout[assetKey]});
    saveLocalVersion(board,key,previous,entry,{...entry,media});h.draw();
    await h.flush(board);
   },
   storyboard:async(shots,mode)=>{requireSame();if(!shots.length)return;const g=create('group',{x:n.x+n.w+64,y:n.y-82},{title:n.title+' · 分镜'}),keys=[];
    const width=mediaNodeWidth,rowHeight=mediaNodeHeight(width)+48;
    shots.forEach((s,i)=>{const pos={x:n.x+n.w+64,y:n.y+i*rowHeight};const img=create('image',pos,{group:g,title:'镜头 '+(i+1),prompt:s.text,inputs:[key,...n.inputs.filter(k=>record(k)?.kind==='image')]});keys.push(img);if(mode==='video'){keys.push(create('video',{x:pos.x+width+80,y:pos.y},{title:'镜头 '+(i+1)+' · 视频',group:g,prompt:s.motion||s.text,settings:{...app.defaults(),videoSeconds:s.seconds||4},inputs:[img]}));}});
    await runGroup(g);
   }});
 }
 function sourceText(key){const n=record(key);return n?.kind==='text'?n.prompt:'';}
 function nextTo(key,width){
  const source=box(key),origin=source?.deleted?{...center(),w:0}:{...source,w:layoutWidth(key)},point={x:origin.x+origin.w+64,y:origin.y};
  const obstacles=[...b().nodes].filter(([k,node])=>!node.hidden&&box(k).kind!=='group')
   .map(([k,node])=>({...box(k),w:layoutWidth(k),height:Math.max(120,node.offsetHeight)}));
  // Use a horizontal row so results arriving later can grow without covering earlier ones.
  for(const n of obstacles.sort((a,b)=>a.x-b.x)){
   if(n.x-32<point.x+width&&n.x+n.w+32>point.x&&n.y<point.y+510&&n.y+n.height+32>point.y)point.x=n.x+n.w+48;
  }
  return point;
 }
 function setInlineRequest(board,key,request,previous,history,versionId){
  const node=board.layout[key];
  if(!node||node.deleted||node.request!==previous)return;
  node.request=request;
  node.versionId=versionId;
  delete node.videoVersion;
  const patch={[key]:node};
  for(const [taskKey,position] of Object.entries(history)){
   if(!board.layout[taskKey]?.deleted)patch[taskKey]=board.layout[taskKey]=position;
  }
  h.save(board,patch);
 }
 async function generate(key,produced){
  const board=b(),node=ensure(key),n=structuredClone(node),settings={...app.defaults(),...n.settings};
  const toapisVideo=n.kind==='video'&&settings.videoProvider==='toapis';
  const jituVideo=n.kind==='video'&&settings.videoProvider==='jitu';
  const imageModel=n.kind==='image'&&settings.imageProvider==='toapis'?toapisModel(settings.model,'image'):null;
  const ownImage=ownReferenceImage(key,n);
  const resolve=src=>src===key?ownImage:taskMedia(produced?.get(src))||inputMedia(src);
  const refs=n.inputs.filter(k=>!box(k)?.hidden);
  const nanoTask=n.kind==='image'?nanoBananaTask(settings):'';
  const prompt=nanoTask==='upscale'?'':[...refs.map(sourceText),n.prompt].filter(Boolean).join('\n\n');
  const connectedImages=refs.map(resolve).filter(m=>m?.type.startsWith('image/'));
  if(ownImage&&!connectedImages.some(item=>item.url===ownImage.url))connectedImages.unshift(ownImage);
  const images=new Map(connectedImages.map(item=>[item.url,item]));
  for(const {key:source,name} of n.mentions||[]){
   if(!n.prompt.includes(name)||box(source)?.hidden||!record(source))continue;
   const item=resolve(source);
   if(!item?.type.startsWith('image/'))throw Error('画布引用「'+name+'」暂不可用。');
   images.set(item.url,{...item,name});
  }
  const sources=[...images.values()];
  const disallowed=refs.map(k=>record(k)?.kind).find(kind=>connectionError(kind,n.kind,settings.videoProvider));
  if(disallowed)throw Error(connectionError(disallowed,n.kind,settings.videoProvider));
  if(n.kind==='image'&&sources.length>(imageModel?.references||16))throw Error('参考图数量超过当前模型限制。');
  if(toapisVideo||jituVideo){
   for(const item of refs.map(resolve).filter(item=>item&&['video','audio','file'].includes(assetKind(item.type)))){
    if(!sources.some(source=>source.url===item.url))sources.push(item);
   }
  }
  for(const k of refs){const src=record(k);if(['image','video','audio','file'].includes(src?.kind)&&!resolve(k))throw Error('请先生成上游节点「'+src.title+'」。');}
  const files=await Promise.all(sources.map(m=>{
   normalizeMedia(m);
   return app.savedReferenceFile(m.url,m.name||'reference',m.type);
  }));
  if(!h.live(board)||b()!==board||box(key)?.hidden)throw Error('请在原画布中选择生成节点。');
  const savedMask=n.generationMask&&record(n.generationMask)?.media;
  const mask=maskFiles.get(key)||(savedMask&&await app.savedReferenceFile(savedMask.url,savedMask.name,savedMask.type));
  if(n.generationMask&&!mask)throw Error('历史版本的遮罩暂不可用，请重新上传或移除。');
  if(mask&&!files.length)throw Error('局部编辑需要先连接一张参考图。');
  const id=crypto.randomUUID(),inline=usesMediaPreview(key,n);
  const resultKey=inline?key:'node:'+id;
  const historyKey='task:'+n.request;
  // The previous task stays in history without being drawn as a canvas node.
  const previousPosition=inline&&n.request&&historyKey!==key&&(box(historyKey)||{x:n.x,y:n.y,w:n.w});
  const previousHistory=previousPosition?{[historyKey]:previousPosition}:{};
  const hiddenHistory=previousPosition?{[historyKey]:{...previousPosition,hidden:true,historyOwner:key}}:{};
  if(inline)setInlineRequest(board,key,id,n.request,hiddenHistory);
  else{
   const inputs=refs.flatMap(src=>{
    const upstream=produced?.get(src);
    return upstream&&box('node:'+upstream.idempotencyKey)?['node:'+upstream.idempotencyKey]:[src];
   });
   if(ownImage&&!inputs.includes(key))inputs.unshift(key);
   const result={...nextTo(key,nodeWidth),w:nodeWidth,kind:n.kind,title:labels[n.kind]+'作品',prompt:n.prompt,inputs,mentions:n.mentions,settings,request:id,generatedFrom:key};
   board.layout[resultKey]=result;h.save(board,{[resultKey]:result});
  }
  try{
   await h.flush(board);
   if(!h.live(board))throw Error('画布已关闭。');
   if(board.layout[resultKey]?.deleted)throw Error('生成节点已删除。');
   const job=await app.submitGraphNode({id,thread:board.thread,kind:n.kind,prompt,settings,files,mask});
   if(!job)throw Error('提交失败');
   return job;
  }finally{
   if(h.live(board)){
    if(!task(id)){
     if(inline)setInlineRequest(board,key,n.request,id,previousHistory,n.versionId||n.videoVersion);
     else if(!board.layout[resultKey].deleted){board.layout[resultKey].hidden=true;h.save(board,{[resultKey]:board.layout[resultKey]});}
    }else if(!inline&&board===b()){
     const keys=[resultKey,...[...variants.keys()].filter(key=>variants.get(key).task.idempotencyKey===id)];
     const before=Object.fromEntries(keys.map(key=>[key,{...box(key),hidden:true}]));
     h.edit(before);
    }
    if(board===b())h.draw();
   }
  }
 }
 async function runTextNode(board,key,node){
  const previous=structuredClone(node);
  const prompt=[...node.inputs.filter(source=>!box(source)?.hidden).map(sourceText),node.generationPrompt].filter(Boolean).join('\n\n').trim();
  if(!prompt)throw Error('请填写提示词或连接文本节点。');
  if(textUploads.has(key))throw Error('请等待参考图上传完成。');
  const {textModel:model,textTemperature:temperature,textMaxTokens:maxTokens}={...app.defaults(),...node.settings};
  const sources=textImageSources(key,node);
  if(sources.length>TEXT_IMAGE_LIMIT)throw Error(`最多可添加 ${TEXT_IMAGE_LIMIT} 张参考图。`);
  const images=sources.map(source=>{
   const item=referenceImage(key,source);
   if(!item?.type.startsWith('image/'))throw Error('参考图「'+record(source).title+'」暂不可用，请先生成或移除。');
   return normalizeMedia(item);
  });
  busy.add(key);
  function updateEditor(){
   if(!drawer||active!==key||b()!==board)return;
   const run=drawer.querySelector('.graph-primary'),output=drawer.querySelector('.graph-text-content');
   if(run){run.disabled=busy.has(key);run.textContent=busy.has(key)?'生成中…':'生成文本';}
   if(output){output.disabled=busy.has(key);output.value=board.layout[key]?.prompt||'';}
  }
  updateEditor();
  try{
   const files=[];
   let bytes=0;
   for(const item of images){
    const blob=await app.api(item.url,{blob:true});
    bytes+=blob.size;
    if(bytes>textImageTotalLimit)throw Error('参考图合计不能超过 49 MiB。');
    files.push(new File([blob],imageFilename(item),{type:blob.type}));
   }
   if(!h.live(board)||board.layout[key]?.deleted)return;
   const {text}=await app.submitGraphText({model,prompt,files,temperature,maxTokens});
   if(!h.live(board)||!board.layout[key]||board.layout[key].deleted)return;
   const entry=board.layout[key];
   const textReferences=sources.map((source,index)=>{
    const {url,type,name}=images[index];return {key:source,media:{url,type,name}};
   });
   const snapshot={...previous,generationPrompt:prompt.slice(0,10000),inputs:sources,textReferences,settings:{...app.defaults(),...previous.settings}};
   saveLocalVersion(board,key,previous,entry,{...snapshot,prompt:text});
   if(b()===board)h.draw();
   await h.flush(board);
  }finally{busy.delete(key);updateEditor();}
 }
 async function runNode(key,produced){
  const board=b(),n=record(key);if(!n||busy.has(key))throw Error('此节点已有任务。');
  const selection=nodeModel(n.kind,{...app.defaults(),...n.settings});
  if(!app.modelChoices(n.kind).includes(selection))throw Error('请选择此节点支持的'+labels[n.kind]+'模型。');
  if(n.kind==='text')return await runTextNode(board,key,n);
  if(!app.requireKey())throw Error('请连接 API 后继续。');
  const nanoTask=n.kind==='image'?nanoBananaTask(n.settings||{}):'';
  if(nanoTask!=='upscale'&&nanoTask!=='svg_layering'&&!n.prompt.trim()&&!n.inputs.some(sourceText))throw Error('请填写提示词或连接文本节点。');
  busy.add(key);if(drawer&&active===key)drawer.querySelector('.graph-primary').disabled=true;
  try{return await generate(key,produced);}finally{busy.delete(key);if(b()===board&&active===key&&drawer)drawer.querySelector('.graph-primary').disabled=false;}
 }
 async function runGroup(key){
  const board=b();if(executing.has(board))throw Error('此画布已有工作流在执行。');
  const members=Object.keys(board.layout).filter(k=>!box(k).hidden&&!resultRoots.has(k)&&box(k).group===key);
  const steps=members.filter(k=>['image','video'].includes(record(k)?.kind)&&(!record(k).media||record(k).prompt||record(k).inputs.some(sourceText)));
  if(!steps.length)throw Error('分组中没有可生成的节点。');
  const order=[],seen=new Set(),trail=new Set(),produced=new Map();
  function visit(k){if(seen.has(k))return;if(trail.has(k))throw Error('工作流包含循环');trail.add(k);for(const src of dependencies(k))if(steps.includes(src))visit(src);trail.delete(k);seen.add(k);order.push(k);}
  steps.forEach(visit);executing.add(board);
  try{for(const k of order){
   if(board!==b()||!h.live(board))throw Error('工作流已暂停，请返回原画布继续。');
   app.toast('正在执行 '+record(k).title);const job=await runNode(k,produced);
   while(true){
    if(!h.live(board)||board!==b())throw Error('工作流已暂停，已提交的任务仍会继续。');
    const latest=task(job.idempotencyKey);
    if(latest?.status==='succeeded'){produced.set(k,latest);break;}
    if(latest?.status==='timed_out'||latest&&app.localTaskTimedOut(latest))throw Error(record(k).title+' 生成超时，已停止后续步骤。');
    if(!latest||!['queued','running','submitting'].includes(latest.status))throw Error(record(k).title+' 未完成，已停止后续步骤。');
    await new Promise(resolve=>setTimeout(resolve,700));
   }
  }app.toast('整组执行完成');}finally{executing.delete(board);}
 }
 function tools(keys,initial){
  const board=b(),items=keys.map(media).filter(Boolean);if(!items.length)throw Error('请先选中有内容的素材。');
  const origin=keys[0];return openMediaTools({items,initial,toast:app.toast,save:file=>{if(b()!==board)throw Error('请返回原画布。');return derived(file,origin);},generate:async(prompt,file)=>{if(b()!==board)throw Error('请返回原画布。');const n=box(origin);const source=file?await derived(file,origin):origin;const k=create('image',{x:n.x+n.w+60,y:n.y+220},{inputs:[source],prompt});inspect(k);}});
 }
 function historyFor(key){
  if(!nodeHistory.has(key))nodeHistory.set(key,{jobs:[],versions:[]});
  return nodeHistory.get(key);
 }
 function taskVersions(entry){
  const job=entry.task;
  if(job.status!=='succeeded')return [];
  const video=job.mode==='video',count=video?1:job.resultCount||job.n||1;
  return Array.from({length:count},(_,index)=>({...entry,id:video?taskRequest(job):taskRequest(job)+':'+index,index}))
   .filter(({index})=>!isNanoBananaVector(job,index)&&taskMedia(job,index));
 }
 function collectHistory(){
  resultRoots.clear();nodeHistory.clear();ownedRequests.clear();
  for(const [key,node] of Object.entries(b().layout)){
   if(node.deleted||node.hidden)continue;
   if(!usesMediaPreview(key,node))continue;
   let root=key;
   const seen=new Set([key]);
   for(let parent=node.generatedFrom;parent;parent=box(parent).generatedFrom){
    const origin=box(parent);
    if(!usesMediaPreview(parent,origin)||origin.kind!==node.kind||origin.hidden||origin.deleted||seen.has(parent))break;
    root=parent;seen.add(root);
   }
   if(root!==key)resultRoots.set(key,root);
   if(node.request)ownedRequests.set(node.request,{root,source:root===key?null:node});
  }
  for(const [key,position] of Object.entries(b().layout)){
   const owner=position.historyOwner||position.videoOwner,node=owner&&box(owner);
   if(!node||node.deleted||node.hidden||position.deleted)continue;
   if(key.startsWith('version:')&&storesVersions(position.kind)&&position.kind===node.kind){
    historyFor(owner).versions.push({id:key.slice('version:'.length),snapshot:position});
   }else if(key.startsWith('task:')&&usesMediaPreview(owner,node)){
    const id=key.slice('task:'.length);
    if(!ownedRequests.has(id))ownedRequests.set(id,{root:resultRoots.get(owner)||owner,source:null});
   }
  }
  for(const job of app.rows()){
   const legacy=valueOf(job),position=box(legacy);
   const owner=ownedRequests.get(taskRequest(job))||(!position?.hidden&&!position?.deleted&&usesMediaPreview(legacy,position)?{root:legacy,source:null}:null);
   if(!owner||(job.mode==='video'?'video':'image')!==box(owner.root)?.kind)continue;
   historyFor(owner.root).jobs.push({task:job,source:owner.source});
  }
  for(const [key,{jobs,versions}] of nodeHistory){
   const request=box(key).request;
   jobs.sort((a,b)=>a.task.createdAt-b.task.createdAt||
    Number(taskRequest(a.task)===request)-Number(taskRequest(b.task)===request)||
    (a.task.updatedAt||0)-(b.task.updatedAt||0)||a.task.id.localeCompare(b.task.id));
   versions.push(...jobs.flatMap(taskVersions));
  }
  for(const [key,node] of Object.entries(b().layout)){
   if(storesVersions(node.kind)&&!node.deleted&&!node.hidden&&!versionsOf(key).length&&hasLocalContent(node)){
    historyFor(key).versions.push({id:null,snapshot:node});
   }
  }
 }
 const versionsOf=key=>nodeHistory.get(key)?.versions||[];
 function currentVersion(key,node,versions=versionsOf(key)){
  const selected=node?.versionId||node?.videoVersion;
  const latest=versions.at(-1);
  if(!latest?.task||latest.task.mode==='video')return versions.find(version=>version.id===selected)||latest;
  // Keep the first available image from a new batch on the node.
  return versions.find(version=>version.id===selected)||versions.find(version=>version.task===latest.task);
 }
 function localSnapshot(node,owner){
  const {kind,title,prompt,inputs,mentions,generationPrompt,textReferences,settings,shots,media}=node;
  return {x:node.x,y:node.y,w:node.w,hidden:true,historyOwner:owner,kind,title,prompt,inputs,mentions,generationPrompt,textReferences,settings,shots,media};
 }
 function versionContent(node){
  return JSON.stringify([node.prompt,node.shots,node.media]);
 }
 function hasLocalContent(node){
  return node.kind==='audio'?Boolean(node.media):Boolean(node.prompt||node.shots?.length);
 }
 function saveLocalVersion(board,key,before,entry,result){
  const patch={[key]:entry},previous=Object.values(board.layout).filter(node=>node.historyOwner===key&&node.kind===entry.kind&&!node.deleted);
  function remember(node){
   const version=crypto.randomUUID(),versionKey='version:'+version;
   const snapshot=localSnapshot(node,key);
   patch[versionKey]=board.layout[versionKey]=snapshot;
   if(board===b()){
    const history=historyFor(key);
    history.versions=history.versions.filter(item=>item.id!==null);
    history.versions.push({id:version,snapshot});
   }
   return version;
  }
  if(hasLocalContent(before)&&!previous.some(node=>versionContent(node)===versionContent(before)))remember(before);
  entry.prompt=result.prompt;
  if(result.shots)entry.shots=result.shots;
  if(result.media)entry.media=result.media;
  entry.versionId=remember(result);
  h.save(board,patch);
 }
 function useVersion(key,version){
  if(version.id===null){inspect(key,false);return;}
  const node=ensure(key),before=snap([key]);
  if(version.snapshot){
   const {prompt,generationPrompt,inputs,mentions,textReferences,settings,shots,media}=version.snapshot;
   Object.assign(node,{prompt,generationPrompt,inputs,mentions,textReferences,settings,shots,media,versionId:version.id});
  }else{
   const {task:job,source}=version;
   const saved=(job.references||[]).filter(ref=>ref.kind!=='mask');
   const inputs=saved.length?saved.map(ref=>'ref:'+job.id+':'+ref.index).filter(ref=>record(ref)):
    (source?.inputs||[]).filter(ref=>!box(ref)?.hidden&&inputMedia(ref));
   const prompt=job.prompt;
   const mentions=inputs.flatMap(ref=>{
    const item=referenceImage(key,ref);
    if(!item?.type.startsWith('image/'))return [];
    const name=imageFilename(item);
    return prompt.includes(name)?[{key:ref,name}]:[];
   });
   const settings={...app.defaults(),...source?.settings,...job.uiSettings};
   if(node.kind==='video'){
    Object.assign(settings,{videoProvider:job.provider,videoModel:job.model,
     videoRatio:job.uiSettings?.videoRatio??source?.settings?.videoRatio??job.size});
   }else{
    const [width,height]=job.size.split('x').map(Number);
    if(!job.uiSettings&&width&&height)Object.assign(settings,{ratio:'custom',customRatioWidth:width,customRatioHeight:height,resolution:Math.max(width,height)});
    Object.assign(settings,{imageProvider:job.provider,model:job.model,mode:job.mode});
   }
   const mask=(job.references||[]).find(ref=>ref.kind==='mask');
   maskFiles.delete(key);
   Object.assign(node,{prompt,mentions,inputs,settings,versionId:version.id,generationMask:mask?'ref:'+job.id+':'+mask.index:undefined});
   delete node.videoVersion;
  }
  close();commit(before);h.select(key,false);inspect(key,false);
 }
 function openHistory(key){
  const versions=versionsOf(key),node=record(key);
  if(!node||!versions.length||historyDialog?.open)return;
  const type=labels[node.kind],current=currentVersion(key,node,versions);
  const dialog=el('dialog','graph-history');historyDialog=dialog;
  const title=el('h2','',type+'历史 · '+versions.length+' 个版本');title.id='graph-history-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const dismiss=button('×',()=>dialog.close());dismiss.setAttribute('aria-label','关闭'+type+'历史');
  const header=el('header');header.append(title,dismiss);dialog.append(header);
  const board=b(),choose=version=>{
   if(b()!==board||box(key)?.deleted||busy.has(key)||!versionsOf(key).some(entry=>entry.id===version.id))return;
   dialog.close();useVersion(key,version);
  };
  function tile(version,main){
   const number=versions.indexOf(version)+1;
   const label=main?'当前'+type+' · 版本 '+number:'版本 '+number;
   const item=button('',()=>choose(version));item.className='graph-history-version';item.disabled=busy.has(key);
   item.setAttribute('aria-label','使用版本 '+number);
   const m=version.task?taskMedia(version.task,version.index):version.snapshot?.media;
   if(m&&validMedia(m)){
    const isImage=m.type.startsWith('image/'),tag=el(isImage?'img':m.type.split('/')[0]);
    tag.src=m.url+(m.type.startsWith('video/')?'#t=0.001':'');
    if(isImage){tag.alt='';tag.loading='lazy';}
    else{tag.muted=true;tag.playsInline=true;tag.preload='metadata';}
    tag.onerror=()=>{item.querySelector('.graph-history-label').textContent=label+' · 预览暂不可用';};
    item.append(tag);
   }else{
    const snapshot=version.snapshot;
    const text=snapshot?.shots?.length?snapshot.shots.map((shot,index)=>(index+1)+'. '+shot.text).join('\n'):snapshot?.prompt||'';
    item.classList.add('graph-history-version-text');item.append(el('p','',text));
   }
   item.append(el('span','graph-history-label',label));return item;
  }
  const body=el('div','graph-history-body');
  const featured=tile(current,true);featured.classList.add('graph-history-version-current');body.append(featured);
  const other=versions.filter(version=>version!==current).reverse();
  if(other.length){
   const list=el('div','graph-history-grid');list.append(...other.map(version=>tile(version,false)));
   body.append(el('h3','','其他版本'),list);
  }
  dialog.append(body);document.body.append(dialog);
  dialog.addEventListener('close',()=>{dialog.remove();if(historyDialog===dialog)historyDialog=null;},{once:true});
  dialog.showModal();dismiss.focus();
 }
 function updateHistoryButton(key,node,container){
  const versions=versionsOf(key);
  if(!container||!versions.length)return;
  const number=versions.indexOf(currentVersion(key,node,versions))+1;
  let history=container.querySelector('.graph-history-toggle');
  if(!history){
   history=button('',()=>openHistory(key));history.className='graph-history-toggle';
   history.setAttribute('aria-haspopup','dialog');
   container.insertBefore(history,container.querySelector('.graph-more'));
  }
  history.textContent=number===versions.length?String(number):`${number} / ${versions.length}`;
  history.title=`当前版本 ${number}，共 ${versions.length} 个版本`;
  history.setAttribute('aria-label',`查看${labels[node.kind]}历史，${versions.length} 个版本`);
 }
 function renderNode(key,n,t,variantIndex=0){
  const frame=h.node(key,n.title,n);frame.dataset.graphKind=n.kind;const body=el('div','graph-body');frame.append(body);
  if(n.kind==='group'){body.append(button('整组执行',act(()=>runGroup(key))),button('保存工作流',act(()=>storeLibrary('workflow',[key]))));return;}
  const inline=usesMediaPreview(key,n);
  const preview=inline?el('div','graph-media-preview'):body;
  if(inline){
   frame.classList.add('graph-media-node');
   const glyph=el('span','graph-media-icon');glyph.innerHTML=app.icon(n.kind);
   frame.querySelector('header').prepend(glyph);
   body.append(preview);
  }
  const versions=versionsOf(key),current=currentVersion(key,n,versions),job=current?.task||t,index=current?.index??variantIndex;
  const m=taskMedia(job,index)||n.media;
  if(m&&validMedia(m)){
   const type=m.type.split('/')[0],v=el(type==='image'?'img':type);
   v.draggable=false;
   if(type==='image'){
    v.alt=n.title;v.loading='lazy';
    const result=job?.status==='succeeded'?app.imageResult(job,index):null;
    if(!job||result?.url){
     v.src=result?.url||m.url;v.ondblclick=()=>app.previewImage(v.src,n.title);preview.append(v);
    }else{
     const notice=el('p','graph-state',result?.error||'正在读取图片…');preview.append(notice);
     if(result?.error)preview.append(button('重新加载',()=>app.imageResult(job,index,true)));
    }
   }else{
    v.src=m.url;v.controls=true;v.preload='metadata';v.playsInline=true;preview.append(v);
    if(t?.status==='succeeded'&&!inline)v.onclick=e=>activate(key,e);
    v.onerror=()=>{if(!body.querySelector('.graph-media-retry')){const retry=button('重新加载视频',()=>{retry.remove();v.load();});retry.className='graph-media-retry';body.append(retry);}};
   }
  }else if(inline){
   const glyph=el('span','graph-media-symbol');glyph.innerHTML=app.icon(n.kind);
   const state=!t?'等待生成':['submitting','queued','running'].includes(t.status)?'正在生成':'暂无';
   preview.append(glyph,el('p','graph-media-label',state+labels[n.kind]));
  }
  updateHistoryButton(key,n,inline?preview:frame.querySelector('header'));
  if(current?.task&&t?.status==='succeeded')t=current.task;
  if(t&&!variantIndex&&(t.status!=='succeeded'||t.mode!=='video')){
   const article=el('article','graph-task');article.id='turn-'+t.id;
   if(inline){
    const details=el('details','graph-media-details');
    details.append(el('summary','',t.status==='succeeded'?'生成详情':'生成状态'),article);
    body.append(details);
   }else body.append(article);
   app.renderTurn(t,article,{canvas:true});
  }
  if(inline)return;
  if((!m&&!t)||['text','script'].includes(n.kind))body.append(el('p','graph-prompt',n.prompt||({text:'输入文字或生成文本',image:'连接参考素材或输入提示词',video:'连接图片，描述画面动态',script:'编辑剧本与分镜',audio:'上传声音或生成音轨'})[n.kind]));
  body.append(button(n.kind==='text'?'编辑文本':n.kind==='script'?'编辑分镜':n.kind==='audio'?'音频工具':'打开生成器',()=>inspect(key)));
 }
 function renderTask(t,pos){
  const key=valueOf(t);legacyTasks.set(key,t);
  b().layout[key] ||= pos;
  const node=box(key);
  if(node.deleted)return;
  if(!node.hidden&&!nodeHistory.has(key)){
   const versions=taskVersions({task:t,source:null});
   if(versions.length)historyFor(key).versions.push(...versions);
  }
  if(versionsOf(key).length||!t.deletedImages?.includes(0))renderNode(key,record(key),nodeHistory.get(key)?.jobs.at(-1)?.task||t);
 }
 function ownerKey(t){return Object.keys(b()?.layout||{}).find(k=>k!==valueOf(t)&&!variants.has(k)&&box(k)?.request===taskRequest(t));}
 function renderNodes(){
  variants.clear();
  for(const [key,n] of Object.entries(b().layout)){
   if(!isNode(key)||!n.kind||n.deleted||resultRoots.has(key))continue;
   const t=nodeHistory.get(key)?.jobs.at(-1)?.task||task(n.request);
   if(!n.generatedFrom||t||versionsOf(key).length)renderNode(key,n,t);
  }
  for(const t of app.rows()){
   if(t.status!=='succeeded'||t.mode==='video')continue;
   const grouped=ownedRequests.get(taskRequest(t))?.root||(nodeHistory.has(valueOf(t))?valueOf(t):null);
   const owner=grouped||ownerKey(t)||valueOf(t),base=record(owner);
   if(!base)continue;
   for(let index=1;index<(t.resultCount||t.n||1);index++){
    if(isNanoBananaVector(t,index))continue;
    const key=valueOf(t)+':'+index;
    if(t.deletedImages?.includes(index)||box(key)?.deleted||base.hidden&&!base.deleted&&!box(key))continue;
    const {kind,prompt,settings,inputs,mentions}=base;
    const data={kind,prompt,settings,inputs,mentions,title:'图片作品 '+(index+1),media:taskMedia(t,index)};
    variants.set(key,{data,task:t,index});
    if(grouped){resultRoots.set(key,grouped);continue;}
    b().layout[key] ||= {...nextTo(owner,nodeWidth),w:nodeWidth};
    renderNode(key,record(key),t,index);
   }
  }
 }
 function owns(t){
  const owner=ownedRequests.get(taskRequest(t));
  return owner?owner.root!==valueOf(t):Boolean(ownerKey(t)||box(valueOf(t))?.videoOwner||box(valueOf(t))?.historyOwner);
 }
 function finishDraw(){
  nodeResize.disconnect();
  for(const [k,n] of b().nodes){
   const info=record(k);if(!info||n.hidden)continue;
   n.dataset.graphKind=info.kind;
   const head=n.querySelector('header');
   if(!head.querySelector('.graph-more'))head.append(button('···',e=>context(k,e.clientX,e.clientY)));
   head.lastChild.classList.add('graph-more');head.lastChild.setAttribute('aria-label','节点菜单');
   if(info.kind!=='group'){
    const input=el('span','graph-port in');input.setAttribute('aria-hidden','true');
    const port=button('',e=>{if(e.detail===0)addFromPort(port);});port.innerHTML=app.icon('plus');
    port.className='graph-port out';port.title='单击新建并连接节点，或长按拖拽连线';
    port.setAttribute('aria-label','从'+info.title+'新建并连接节点');port.setAttribute('aria-haspopup','menu');
    (n.querySelector('.graph-media-preview')||n).append(input,port);nodeResize.observe(n);
   }
   if(info.group&&box(info.group)&&!box(info.group).hidden)head.prepend(el('small','graph-tag',box(info.group).title));
  }
  drawer?.dispatchEvent(new Event('referenceschange'));overlay();
 }
 function overlay(){
  if(frame)return;frame=requestAnimationFrame(()=>{frame=0;if(!b())return;editorPosition?.();nav.map();if(!paths||paths.parentNode!==world){
   paths=document.createElementNS('http://www.w3.org/2000/svg','svg');paths.classList.add('graph-lines');world.prepend(paths);
  }paths.replaceChildren();
  function line(a,z,lit){
   const p=document.createElementNS(paths.namespaceURI,'path');const bend=Math.max(50,Math.abs(z.x-a.x)*.45);
   p.setAttribute('d',`M${a.x} ${a.y} C${a.x+bend} ${a.y},${z.x-bend} ${z.y},${z.x} ${z.y}`);if(lit)p.classList.add('lit');paths.append(p);
  }
  function anchor(key,out){
   const n=box(key),node=b().nodes.get(key);
   if(!node||node.hidden||!n)return null;
   const preview=node.querySelector('.graph-media-preview');
   const middle=preview?preview.offsetTop+preview.offsetHeight/2:node.offsetHeight/2;
   return {x:n.x+(out?displayWidth(key):0),y:n.y+middle};
  }
  for(const [k,n] of b().nodes){
   if(n.hidden)continue;
   const end=anchor(k,false),info=record(k);
   const sources=new Set([...dependencies(k),info?.generatedFrom].map(src=>resultRoots.get(src)||src));
   for(const src of sources){const start=src&&src!==k&&anchor(src,true);if(start)line(start,end,b().selected.has(k)||b().selected.has(src));}
  }
  if(wire?.dragged){const start=anchor(wire.key,true);if(start)line(start,wire.p,true);}
  });
 }
 function group(keys){
  keys=keys.filter(k=>record(k)?.kind!=='group');if(!keys.length)throw Error('请先选中要打组的节点。');
  const g=create('group',{x:Math.min(...keys.map(k=>box(k).x)),y:Math.min(...keys.map(k=>box(k).y))-108},{title:'创作分组'});
  const prev=snap(keys);keys.forEach(k=>{ensure(k).group=g;});commit(prev);h.select(g,false);
 }
 function ungroup(key){const keys=selectionGroup([key]),prev=snap(keys);for(const k of keys)delete box(k).group;box(key).hidden=true;commit(prev);}
 function groupMenu(key){const r=b().nodes.get(key).getBoundingClientRect();context(key,r.left,r.bottom);}
 function copy(keys,withExternal=false,asTemplate=false){
  const list=selectionGroup(keys),data=[];
  for(const key of list){const n=record(key);if(!n)continue;const d={...structuredClone(n),inputs:n.inputs.filter(k=>withExternal||list.includes(k)),mentions:(n.mentions||[]).filter(item=>withExternal||list.includes(item.key)),media:(asTemplate&&n.request?n.media:media(key))||undefined};
   delete d.request;delete d.videoVersion;delete d.versionId;delete d.generationMask;delete d.textReferences;delete d.generatedFrom;delete d.hidden;data.push({key,data:d});
  }
  return data;
 }
 function insert(items,pos,retainExternal=false){
  if(!items.length)return [];const keys=new Map(items.map(i=>[i.key,newKey()])),prev={};
  const left=Math.min(...items.map(i=>i.data.x)),top=Math.min(...items.map(i=>i.data.y));
  for(const {key,data} of items){
   const dest=keys.get(key),n={...structuredClone(data),x:pos.x+data.x-left,y:pos.y+data.y-top,inputs:data.inputs.map(k=>keys.get(k)||(retainExternal&&box(k)?k:null)).filter(Boolean)};
   n.mentions=(data.mentions||[]).flatMap(item=>{const key=keys.get(item.key)||(retainExternal&&box(item.key)?item.key:null);return key?[{...item,key}]:[];});
   if(n.group)n.group=keys.get(n.group)||undefined;b().layout[dest]=n;prev[dest]={...structuredClone(n),hidden:true};
  }
  commit(prev);b().selected=new Set(keys.values());h.chrome();overlay();return [...keys.values()];
 }
 function nameDialog(title,value){
  return new Promise(resolve=>{const d=el('dialog','graph-name'),form=el('form');form.method='dialog';form.append(el('h3','',title));const input=el('input');input.maxLength=60;input.value=value;input.required=true;form.append(input);const actions=el('footer');const ok=el('button','graph-primary','保存');ok.value='ok';actions.append(button('取消',()=>d.close()),ok);form.append(actions);d.append(form);document.body.append(d);d.onclose=()=>{const out=d.returnValue==='ok'?input.value.trim():'';d.remove();resolve(out);};d.showModal();input.select();});
 }
 function context(key,x,y){
  const keys=b().selected.has(key)?selected():[key];if(!b().selected.has(key))h.select(key,false);
  const n=ensure(key),items=[];const entry=(label,fn)=>items.push({label,action:act(fn)});
  if(n.kind==='group'){
   entry('整组执行',()=>runGroup(key));entry('保存为工作流',()=>storeLibrary('workflow',[key]));entry('解组',()=>ungroup(key));
  }else{
   if(n.kind!=='file')entry('编辑'+labels[n.kind],()=>inspect(key));
   const m=media(key);
   if(validMedia(m))entry('下载',()=>downloadMedia(m));
   const job=currentVersion(key,n)?.task||task(n.request)||legacyTasks.get(key);
   if(job?.status==='succeeded'&&job.resultCount>=2&&isNanoBananaVector(job,1)&&!job.deletedImages?.includes(1))entry('下载分层 SVG',()=>app.downloadResultImage(job.id,1));
   if(m?.type.startsWith('image/'))entry('图像编辑与宫格切分',()=>tools([key],'edit'));
   if(m?.type.startsWith('video/')){entry('截帧与片段裁取',()=>tools([key],'trim'));entry('视频解析',()=>aux(key,'analysis'));}
   if(keys.length>1){
    entry('打组',()=>group(keys));
    if(keys.every(k=>media(k)?.type.startsWith('image/')))entry('分镜组与宫格拼接',()=>tools(keys,'storyboard'));
    if(keys.some(k=>media(k)?.type.startsWith('video/')))entry('合成视频与音轨',()=>tools(keys,'combine'));
   }
   entry('收藏为资产',()=>storeLibrary('asset',keys));
  }
  entry('重命名',async()=>{const title=await nameDialog('节点名称',n.title);if(title)change(key,{title});});
  entry('复制',()=>{clipboard=copy(keys);app.toast('已复制节点，可切换画布后粘贴');});
  entry('创建副本 · 保留连接',()=>insert(copy(keys,true),{x:n.x+n.w+52,y:n.y+32},true));
  entry('删除',()=>h.remove(keys));nav.menu(x,y,items,n.title);
 }
 async function copyFiles(items,board){
  const mapped=new Map(),aliases={};
  for(const {data} of items){
   if(!data.media)continue;
   const original=normalizeMedia(data.media);
   if(!mapped.has(original.url)){
    const blob=await app.api(original.url,{blob:true}),file=new File([blob],original.name||data.title,{type:blob.type});
    const id=crypto.randomUUID(),form=new FormData();form.set('x',data.x);form.set('y',data.y);form.set('file',file);
    const {asset}=await app.api('/api/canvas/'+board+'/'+id,{method:'POST',body:form});
    const m={url:'/api/canvas/'+board+'/'+id,type:asset.type,name:asset.name};mapped.set(original.url,m);
    aliases['asset:'+id]={x:data.x,y:data.y,w:data.w,hidden:true};
   }
   data.media=mapped.get(original.url);
  }
  return aliases;
 }
 async function storeLibrary(kind,keys){
  if(!app.requireUser())return;
  const scope=selectionGroup(keys);
  if(kind==='workflow'){
   const seen=new Set(scope);
   for(const key of scope)for(const src of dependencies(key)){
    if(!seen.has(src)&&record(src)&&!box(src).hidden){seen.add(src);scope.push(src);}
   }
  }
  const items=copy(scope,false,kind==='workflow'),board=b();if(!items.length)return;
  const title=await nameDialog(kind==='workflow'?'保存工作流':'收藏资产',items[0].data.title);
  if(!title||board!==b())return;
  const {id}=await app.api('/api/canvas-library',{method:'POST',body:{title,kind}});
  try{
   const layout=await copyFiles(items,id),ids=new Map(items.map(i=>[i.key,newKey()]));
   for(const {key,data} of items)layout[ids.get(key)]={...data,inputs:data.inputs.map(k=>ids.get(k)).filter(Boolean),mentions:(data.mentions||[]).filter(item=>ids.has(item.key)).map(item=>({...item,key:ids.get(item.key)})),group:ids.get(data.group)};
   await app.api('/api/canvas/'+id,{method:'PATCH',body:layout});app.toast('已保存「'+title+'」');
  }catch(e){await app.api('/api/conversations/'+id,{method:'DELETE'}).catch(()=>{});throw e;}
 }
 async function useSaved(item){
  const board=b(),p=center();const data=await app.api('/api/canvas/'+item.id);
  const items=Object.entries(data.layout).filter(([k,v])=>isNode(k)&&!v.hidden).map(([key,data])=>({key,data}));
  if(!items.length)throw Error('资源尚未保存完成。');
  await h.queued(board,async()=>{
   const aliases=await copyFiles(items,board.thread.id);Object.assign(board.layout,aliases);h.save(board,aliases);
  });
  if(b()!==board)throw Error('请返回原画布后再次打开资源。');
  insert(items,p);h.fit();await h.flush(board);
 }
 async function library(kind){
  if(!app.requireUser())return;
  const list=await app.api('/api/canvas-library');nav.library(kind==='asset'?'我的资产':'我的工作流',list.items.filter(i=>i.kind===kind).map(item=>({label:item.title,detail:kind==='asset'?'加入当前画布':'载入节点与连接',action:()=>useSaved(item),remove:async()=>{await app.api('/api/conversations/'+item.id,{method:'DELETE'});}})));
 }
 function historyItems(){
  return app.allTasks().filter(t=>t.status==='succeeded').sort((a,b)=>b.createdAt-a.createdAt).flatMap(t=>Array.from({length:t.mode==='video'?1:t.resultCount||t.n||1},(_,i)=>{
   const m=taskMedia(t,i);
   if(!m)return null;
   return {label:t.prompt+(i?' · '+(i+1):''),detail:new Date(t.createdAt*1000).toLocaleString(),...m,
    action:async()=>{const board=b(),p=center();const file=await app.api(m.url,{blob:true});const item=await persistFile(board,new File([file],m.name,{type:file.type}),p);if(board===b())h.draw();return item;},
    download:t.mode==='video'?async()=>{
     const file=await app.api(m.url,{blob:true}),url=URL.createObjectURL(file);
     app.download(url,'image-meow-'+t.id+'-'+(i+1)+'.'+file.type.split('/')[1]);
     setTimeout(()=>URL.revokeObjectURL(url),1000);
    }:()=>downloadMedia(m)
   };
  }).filter(Boolean));
 }
 async function paste(p){
  if(!clipboard?.length||!app.requireUser())return;
  const board=b(),items=structuredClone(clipboard);
  await h.queued(board,async()=>{const aliases=await copyFiles(items,board.thread.id);Object.assign(board.layout,aliases);h.save(board,aliases);});
  if(b()!==board)throw Error('请返回原画布粘贴。');return insert(items,p);
 }
 function projectMenu(e){
  const r=e.currentTarget.getBoundingClientRect();
  nav.menu(r.left,r.bottom,[{label:'新建画布',action:()=>document.querySelector('#new-chat').click()},{label:'全部画布',action:()=>{app.setSidebarOpen(true);document.querySelector('#search').focus();}},{label:'重命名',action:()=>app.renameConversation(b().thread.id)},{label:'删除画布',action:()=>app.deleteBoard(b().thread.id)},{label:'快捷键',action:()=>nav.shortcuts()}]);
 }
 const project=button('⌄',projectMenu);project.className='graph-project';project.setAttribute('aria-label','画布项目菜单');document.querySelector('#chat-title').after(project);
 document.querySelector('#chat-title').ondblclick=()=>app.renameConversation(b().thread.id);
 function action(name,p){
  if(!b())return;
  if(name==='panTo'){const v=b().view;v.x=surface.clientWidth/2-p.x*v.zoom;v.y=surface.clientHeight/2-p.y*v.zoom;h.applyView();h.rememberView();return;}
  if(name==='add'){const r=surface.getBoundingClientRect();addMenu(p?.clientX||r.left+60,p?.clientY||r.top+60);}
  if(name==='workflows'||name==='assets')return library(name==='workflows'?'workflow':'asset');
  if(name==='history')return nav.library('生成历史',historyItems());
  if(name==='help')return nav.shortcuts();
 }
 function offBoard(){close();wire=null;nav.close();paths=null;boardId=b()?.thread.id;}
 function finishLink(e){
  if(!wire||wire.id!==e.pointerId)return;
  const gesture=wire;wire=null;overlay();
  const source=gesture.key,hitElement=document.elementFromPoint(e.clientX,e.clientY);
  if(!gesture.dragged&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<linkDragThreshold){
   if(e.timeStamp-gesture.started<500&&gesture.port.contains(hitElement))addFromPort(gesture.port);
   return;
  }
  const hit=hitElement?.closest('.node');
  if(hit){if(hit.dataset.key!==source)act(()=>connect(source,hit.dataset.key))();return;}
  if(surface.contains(hitElement))addMenu(e.clientX,e.clientY,locate(e),source);
 }
 surface.addEventListener('pointerdown',e=>{
  const port=e.target.closest('.graph-port.out');if(!port||e.button!==0)return;
  e.stopImmediatePropagation();e.preventDefault();
  if(wire)return;
  wire={key:port.closest('.node').dataset.key,id:e.pointerId,port,x:e.clientX,y:e.clientY,started:e.timeStamp,dragged:false};
  surface.setPointerCapture(e.pointerId);
 },true);
 surface.addEventListener('pointermove',e=>{
  if(wire?.id!==e.pointerId)return;
  if(!wire.dragged&&Math.hypot(e.clientX-wire.x,e.clientY-wire.y)<linkDragThreshold)return;
  wire.dragged=true;wire.p=locate(e);overlay();
 },true);
 surface.addEventListener('pointerup',finishLink,true);
 function cancelLink(e){if(wire?.id===e.pointerId){wire=null;overlay();}}
 surface.addEventListener('pointercancel',cancelLink,true);
 surface.addEventListener('lostpointercapture',cancelLink,true);
 surface.addEventListener('contextmenu',e=>{
  if(e.target.closest('input,textarea'))return;
  e.preventDefault();if(wire&&e.target.closest('.graph-port.out'))return;
  const key=e.target.closest('.node')?.dataset.key;
  if(key)context(key,e.clientX,e.clientY);
  else nav.menu(e.clientX,e.clientY,[{label:'添加节点',action:()=>addMenu(e.clientX,e.clientY,locate(e))},{label:'上传素材',action:()=>h.pickUpload(locate(e))},{label:'粘贴',disabled:!clipboard,action:act(()=>paste(locate(e)))}]);
 });
 surface.ondblclick=e=>{if(!e.target.closest('.node'))addMenu(e.clientX,e.clientY,locate(e));};
 document.addEventListener('keydown',e=>{
  if(!b()||document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,[contenteditable],.graph-editor'))return;
  const mod=e.ctrlKey||e.metaKey,k=e.key.toLowerCase();
  if(k==='escape'){wire=null;close();nav.close();overlay();}
  if(k===' '&&!e.repeat){space=true;surface.classList.add('graph-pan');e.preventDefault();}
  if(k==='tab'&&(!e.target.closest('button,a')||e.target===surface)){e.preventDefault();const r=surface.getBoundingClientRect();addMenu(r.left+100,r.top+100);}
  if(mod&&k==='c'&&selected().length){e.preventDefault();clipboard=copy(selected());}
  if(mod&&k==='v'&&clipboard){e.preventDefault();act(paste)(center());}
  if(mod&&k==='g'&&selected().length){e.preventDefault();act(()=>group(selected()))();}
 });
 function releaseSpace(){space=false;surface.classList.remove('graph-pan');}
 document.addEventListener('keyup',e=>{if(e.key===' ')releaseSpace();});window.addEventListener('blur',releaseSpace);
 const ro=new ResizeObserver(()=>{if(b())for(const key of b().nodes.keys())h.paint(key);overlay();});ro.observe(surface);
 const nodeResize=new ResizeObserver(overlay);
 function makeFromResult(t,index){
  const m=taskMedia(t,index);if(!m)return;const n=Object.values(b().layout).find(v=>v.request===t.idempotencyKey)||box(valueOf(t))||center();
  const k=create('image',{x:n.x+(n.w||300)+50,y:n.y},{title:'基于作品创作',media:m});inspect(k);
 }
 function activate(key,event){
  const node=record(key);
  if(event&&!picking&&['script','audio'].includes(node?.kind)){close();return;}
  const item=media(key);
  if(picking||usesMediaPreview(key,node)||!item||!/^\/api\/tasks\/[a-f0-9-]{36}\/(?:images\/\d+|video)$/.test(item.url)){inspect(key,!event);return;}
  close();
  const bounds=b().nodes.get(key).getBoundingClientRect();
  context(key,event?.clientX??bounds.left+24,event?.clientY??bounds.top+36);
 }
 function downloadMedia(item){
  const result=/^\/api\/tasks\/([a-f0-9-]{36})\/(?:images\/(\d+)|video)$/.exec(item.url);
  if(!result)return app.download(item.url,item.name||'image-meow');
  const [,id,index]=result;
  if(index==null)return app.download(item.url+'?download',`image-meow-${id}.mp4`);
  return app.downloadResultImage(id,Number(index));
 }
 function onDraw(){if(boardId!==b()?.thread.id){historyDialog?.close();offBoard();}finishDraw();}
 function refreshReferences(step){
  const changedVersion=Object.keys(step.before).find(key=>step.before[key].versionId!==step.after[key].versionId||step.before[key].videoVersion!==step.after[key].videoVersion);
  if(changedVersion){const reopen=active===changedVersion;h.draw();if(reopen){close();inspect(changedVersion,false);}return;}
  if(!drawer||!step.before[active])return;
  const restorePrompt=JSON.stringify(step.before[active].mentions)!==JSON.stringify(step.after[active].mentions);
  drawer.dispatchEvent(new CustomEvent('referenceschange',{detail:{restorePrompt}}));
 }
 return {renderNodes,renderTask,renderAsset:key=>{const n=box(key),t=task(n?.request);if(!t&&!versionsOf(key).length)return false;renderNode(key,n,t);return true;},startDraw:()=>{legacyTasks.clear();collectHistory();},finishDraw:onDraw,overlay,owns,close,selectionGroup,displayWidth,pan:()=>space,inspect,activate,runGroup,
  refreshReferences,
  openAdd:()=>action('add'),newImage:act(()=>{const k=create('image');inspect(k,false);}),more:context,
  selectedAsset:(key,append)=>{if(append){close();return;}inspect(key);},
  reset:()=>{historyDialog?.close();close();clipboard=null;wire=null;nav.close();nodeResize.disconnect();maskFiles.clear();variants.clear();legacyTasks.clear();resultRoots.clear();nodeHistory.clear();ownedRequests.clear();},
  result:makeFromResult,
  frame:async key=>tools([key],'frame'),openAddAt:addMenu};
}
