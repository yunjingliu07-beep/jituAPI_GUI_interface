import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {imageSizeLabel} from '../public/parameters.js';
import {JITU_VIDEO_REFERENCE_FIELDS,NANO_BANANA_3,imageResolutionValue,isNanoBananaVector,nanoBananaTasks,videoDurationLabel} from '../public/providers.js';
const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const extract=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const mediaHelpers=extract('const videoMode=','function toast(');
function makeContext(bindings){
 const context=vm.createContext({imageResolutionValue,isNanoBananaVector,nanoBananaTasks,...bindings});
 vm.runInContext(extract('const taskDescription=','const statusNames='),context);
 return context;
}
const stored={id:'saved',conversationId:'chat',upstreamId:'upstream',prompt:'cat',model:'model',size:'1024x1024',n:1,status:'succeeded',createdAt:1,resultCount:1,resultsSaved:true,savedImages:[{index:0,size:1,type:'image/png'}]};
test('saved images and old thumbnails load without a selected API; unsaved expired images do not',async()=>{
 const calls=[],queries=[],images=new Map(),tasks=new Map([[stored.id,stored]]),runtimes=new Map();
 const context=makeContext({apiKey:'',user:{},activeId:'chat',epoch:1,images,tasks,Date,URL:{createObjectURL:()=> 'blob:stored'},runtime:id=>{if(!runtimes.has(id))runtimes.set(id,{});return runtimes.get(id);},threadTasks:()=>[...tasks.values()],queryTask:id=>queries.push(id),startPolling(){},updateTurn(){},renderSidebar(){},api:async path=>{calls.push(path);return new Blob(['image'],{type:'image/png'});}});
 vm.runInContext(mediaHelpers+extract('function firstImageIndex','function expireLocalTasks')+extract('function ensureRecentThumbnails','async function loadHistory'),context);
 vm.runInContext('ensureActiveResults()',context);assert.deepEqual(queries,['saved']);
 await vm.runInContext('loadImage(tasks.get("saved"),0)',context);assert.deepEqual(calls,['/api/tasks/saved/images/0']);assert.equal(images.get('saved:0').url,'blob:stored');
 images.clear();tasks.set('old',{...stored,id:'old',savedImages:[],resultsSaved:false});calls.length=0;
 vm.runInContext('ensureRecentThumbnails()',context);await new Promise(r=>setImmediate(r));assert.deepEqual(calls,['/api/tasks/saved/images/0']);
});
test('canvas downloads join an in-flight original, reuse it and can retry a failed transfer',async()=>{
 const images=new Map(),downloads=[],notices=[],tasks=new Map([[stored.id,stored]]);
 let release,reject,requests=0;
 const context=makeContext({apiKey:'',selectedApiId:null,activeId:'chat',epoch:1,images,tasks,FormData,workspaceAPI:path=>path,
  fetch:async()=>{
   requests++;
   const body=new Promise((resolve,fail)=>{release=resolve;reject=fail;});
   return {ok:true,blob:()=>body};
  },URL:{createObjectURL:()=> 'blob:original'},updateTurn(){},renderSidebar(){},toast:text=>notices.push(text),download:(url,name)=>downloads.push([url,name])});
 vm.runInContext(extract('async function api(','const activity=')+extract('function firstImageIndex','function expireLocalTasks'),context);
 const preview=vm.runInContext('loadImage(tasks.get("saved"),0)',context);
 const failed=vm.runInContext('downloadResultImage("saved",0)',context);
 reject(Error('connection closed while reading the body'));
 await assert.rejects(failed,/图片传输暂时中断.*再次点击下载/);
 await preview;
 assert.equal(requests,1);
 const retry=vm.runInContext('downloadResultImage("saved",0)',context);
 await vm.runInContext('downloadResultImage("saved",0)',context);
 release(new Blob(['original'],{type:'image/jpeg'}));
 await retry;
 await vm.runInContext('downloadResultImage("saved",0)',context);
 assert.equal(requests,2);
 assert.equal(notices.length,2);
 assert.deepEqual(downloads,Array(2).fill(['blob:original','image-meow-saved-1.jpg']));
});
class Element{
 constructor(){this.style={};this.classList={add(){}};this.children=[];this.nodes=new Map();this.innerHTML='';this.listeners={};}
 append(...children){this.children.push(...children);}
 setAttribute(){}
 addEventListener(type,listener){this.listeners[type]=listener;}
 querySelector(selector){
  if(selector.startsWith('[data-')&&!this.innerHTML.includes(selector.slice(1,-1))&&![...this.nodes.values()].some(n=>n.innerHTML.includes(selector.slice(1,-1))))return null;
  if(!this.nodes.has(selector))this.nodes.set(selector,new Element());return this.nodes.get(selector);
 }
}
test('saved results show personal-space retention; partial failures show the saved count and a retry action',()=>{
 const loaded=[],article=new Element();
 const context=makeContext({apiKey:'',apiProfiles:[],images:new Map(),inputSnapshots:new Map(),document:{createElement:()=>new Element()},runtime:()=>({}),icon:()=>'',modelName:s=>s,imageSizeLabel,running:()=>false,Date,loadImage:(task,index)=>loaded.push(index),hasSavedImage:(task,index)=>task.savedImages.some(f=>f.index===index),continueConversation(){}});
 vm.runInContext(mediaHelpers+extract('const esc=','const defaults=')+extract('function renderVideoTurn','function download('),context);
 context.task=stored;context.article=article;vm.runInContext('renderTurn(task,article)',context);
 const saved=article.querySelector('.turn-response');assert.match(saved.innerHTML,/已保存到个人空间/);assert(!saved.innerHTML.includes('12 小时'));assert.equal(article.querySelector('[data-save-retry]'),null);assert.deepEqual(loaded,[0]);
 context.task={...stored,resultCount:2,n:2,resultsSaved:false,saveError:'<img src=x onerror=alert(1)>'};context.article=new Element();vm.runInContext('renderTurn(task,article)',context);
 const partial=context.article.querySelector('.turn-response');assert.match(partial.innerHTML,/已保存 1 \/ 2 张/);assert.match(partial.innerHTML,/&lt;img/);assert(!partial.innerHTML.includes('<img src=x'));assert(context.article.querySelector('[data-save-retry]').listeners.click);
});

test('saved results show 2k and 4k for older image tasks with no saved settings',()=>{
 const context=makeContext({apiKey:'',apiProfiles:[],images:new Map(),inputSnapshots:new Map(),document:{createElement:()=>new Element()},runtime:()=>({}),icon:()=>'',modelName:s=>s,imageSizeLabel,running:()=>false,Date,loadImage(){},hasSavedImage:()=>true,continueConversation(){}});
 vm.runInContext(mediaHelpers+extract('const esc=','const defaults=')+extract('function renderVideoTurn','function download('),context);
 for(const [size,label] of [['1152x2048','2k'],['4096x3072','4k']]){
  context.task={...stored,size};context.article=new Element();
  vm.runInContext('renderTurn(task,article)',context);
  const metadata=context.article.innerHTML;
  const result=context.article.querySelector('.turn-response').innerHTML;
  assert(metadata.includes(`<span>${label}</span>`));
  assert(result.includes(`请求规格 ${label}`));
  assert.doesNotMatch(metadata+result,/2048|4096/);
 }
});

test('video results use a native player and download link without requesting an image',()=>{
 const article=new Element();
 const context=makeContext({article,isCanvas:false,task:{...stored,mode:'video',size:'9:16',uiSettings:{videoSeconds:8}},apiProfiles:[],inputSnapshots:new Map(),runtime:()=>({}),icon:()=>'',modelName:s=>s,Date,continueConversation(){},JITU_VIDEO_REFERENCE_FIELDS,videoDurationLabel});
 vm.runInContext(extract('const workspaceAPI','const $=')+mediaHelpers+extract('const esc=','const defaults=')+extract('function renderVideoTurn','function download(')+'renderTurn(task,article)',context);
 const response=article.querySelector('.turn-response');
 assert.match(article.innerHTML,/8 秒/);
 assert.match(response.innerHTML,/controls playsinline preload="none"/);
 assert.match(response.innerHTML,/\/api\/workspaces\/chat\/tasks\/saved\/video\?download/);
 assert.equal(response.querySelector('video').src,'/api/workspaces/chat/tasks/saved/video');
 assert(!response.innerHTML.includes('image-grid'));
});

test('Nano Banana SVG results render only the PNG preview and offer the vector as a download',async()=>{
 const loads=[],downloads=[],article=new Element();
 const task={...stored,prompt:'',provider:'toapis',model:NANO_BANANA_3,size:'1:1',uiSettings:{bananaTask:'svg_layering'},resultCount:2,
  savedImages:[...stored.savedImages,{index:1,size:10,type:'image/svg+xml'}]};
 const context=makeContext({article,task,apiKey:'',apiProfiles:[],images:new Map(),inputSnapshots:new Map(),document:{createElement:()=>new Element()},runtime:()=>({}),icon:()=>'',modelName:s=>s,running:()=>false,Date,loadImage:(job,index)=>loads.push(index),hasSavedImage:()=>true,continueConversation(){},downloadResultImage:async(id,index)=>downloads.push([id,index])});
 vm.runInContext(mediaHelpers+extract('const esc=','const defaults=')+extract('function renderVideoTurn','function download(')+'renderTurn(task,article)',context);
 assert.match(article.innerHTML,/可编辑分层 SVG/);
 assert.deepEqual(loads,[0]);
 await article.querySelector('[data-svg-download]').listeners.click();
 assert.deepEqual(downloads,[[task.id,1]]);
});
