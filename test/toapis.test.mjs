import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,sha} from '../worker/core.js';
import {localDB} from '../scripts/d1-local.mjs';
import {MAGI_2_5,NANO_BANANA_3,TOAPIS_MODELS,toapisModels} from '../public/providers.js';
import {mockBucket,PNG} from './fixtures.mjs';

const origin='https://studio.example';
const toapis='https://api.toapis.cn';
const key='sk-provider-test-secret';

async function setup(t,fetchUpstream){
 const db=localDB(),handler=createHandler({}),env={DB:db,BUCKET:mockBucket(),API_VAULT_KEY:'a'.repeat(64)};
 const token='c'.repeat(64);
 db.raw.prepare('INSERT INTO users(id,email,created_at) VALUES (?,?,1)').run('owner','studio@example.com');
 db.raw.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run(await sha(token),'owner',Math.floor(Date.now()/1000)+3600);
 const nativeFetch=globalThis.fetch;
 globalThis.fetch=fetchUpstream;
 t.after(()=>{globalThis.fetch=nativeFetch;db.raw.close();});
 const request=(path,{body,profileId,provider,mark,headers={}}={})=>{
  const multipart=body instanceof FormData;
  return handler.fetch(new Request(origin+path,{
   method:body?'POST':'GET',
   headers:{Origin:origin,Cookie:'__Host-jitu='+token,...(body&&!multipart?{'Content-Type':'application/json'}:{}),
    ...(profileId?{'X-API-Profile':profileId}:{}),...(provider?{'X-API-Provider':provider}:{}),...(mark?{'Idempotency-Key':mark}:{}),...headers},
   body:body&&!multipart?JSON.stringify(body):body
  }),env,{});
 };
 async function save(provider,secret=key){
  const response=await request('/api/api-profiles',{body:{name:provider,key:secret,provider}});
  const result=await response.json();
  assert.equal(response.status,201,JSON.stringify(result));
  assert.equal(result.profile.provider,provider);
  assert(!JSON.stringify(result).includes(secret));
  return result.profile.id;
 }
 return {db,request,save};
}

test('ToAPIs text routes all three models through the selected Key and rejects unsupported attachments',async t=>{
 const calls=[];
 const {save,request}=await setup(t,(url,opts)=>{
  assert.equal(url,toapis+'/v1/chat/completions');
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  const payload=JSON.parse(opts.body);
  assert.deepEqual(payload.messages,[{role:'user',content:'改写这个提示词'}]);
  assert.equal(payload[TOAPIS_MODELS[payload.model].tokenParameter],2048);
  assert.equal(payload.temperature,undefined);
  calls.push(payload.model);
  return Response.json({choices:[{message:{content:'替换后的节点文本'}}]});
 });
 const jitu=await save('jitu'),profileId=await save('toapis');
 assert.notEqual(jitu,profileId);
 for(const model of toapisModels('text')){
  const response=await request('/api/text-generate',{profileId,body:{model,prompt:'改写这个提示词'}});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{text:'替换后的节点文本'});
 }
 assert.equal((await request('/api/text-generate',{profileId:jitu,body:{model:calls[0],prompt:'测试'}})).status,422);
 assert.equal((await request('/api/text-generate',{profileId,body:{model:calls[0],prompt:'测试',frames:['not-allowed']}})).status,422);
 assert.deepEqual(calls,toapisModels('text'));
});

test('canvas generation rejects models from other node types before calling a provider',async t=>{
 let upstreamCalls=0;
 const {db,save,request}=await setup(t,()=>{
  upstreamCalls++;
  throw Error('Unexpected upstream call');
 });
 const jitu=await save('jitu'),profileId=await save('toapis');
 const image={mode:'text',prompt:'画一只猫',n:1,size:'1024x1024'};
 const video={prompt:'拍一只猫',seconds:'4',aspect_ratio:'16:9'};
 const text={prompt:'描述一只猫'};
 const mark=crypto.randomUUID();
 for(const model of ['gpt-6.2-sol','muse-video','not-in-catalog']){
  assert.equal((await request('/api/tasks',{profileId:jitu,mark,body:{...image,model}})).status,422);
 }
 for(const [path,body,otherKinds] of [
  ['/api/tasks',image,['text','video']],
  ['/api/tasks/videos',video,['text','image']],
  ['/api/text-generate',text,['image','video']]
 ]){
  for(const model of otherKinds.flatMap(toapisModels)){
   const response=await request(path,{profileId,mark,body:{...body,model}});
   assert.equal(response.status,path==='/api/text-generate'?422:400,`${path} accepted ${model}`);
  }
 }
 assert.equal(upstreamCalls,0);
 assert.equal(db.raw.prepare('SELECT COUNT(*) AS count FROM tasks').get().count,0);
});

test('Nano Banana 3 sends the documented tasks and preserves full raster and vector results',async t=>{
 const host='https://images.example',calls=[],uploaded=[];
 const svg='<svg xmlns="http://www.w3.org/2000/svg"><g id="layer"/></svg>';
 const {db,request,save}=await setup(t,(url,opts)=>{
  if(url===host+'/preview.png')return new Response(PNG,{headers:{'content-type':'image/png'}});
  if(url===host+'/layers.svg')return new Response(svg,{headers:{'content-type':'image/svg+xml'}});
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  if(url===toapis+'/v1/uploads/images'){
   const reference=host+'/'+encodeURIComponent(opts.body.get('file').name);
   uploaded.push(reference);
   return Response.json({success:true,data:{url:reference}});
  }
  if(url===toapis+'/v1/images/generations'&&opts.method==='POST'){
   calls.push(JSON.parse(opts.body));
   return Response.json({id:`task_${calls.length}`,status:'pending'},{status:202});
  }
  const index=Number(url.match(/\/generations\/task_(\d+)$/)?.[1])-1;
  const job=calls[index];assert(job);
  const preview={url:host+'/preview.png',output_format:'png'};
  const data=job.task==='svg_layering'?[{url:host+'/layers.svg',output_format:'svg'},preview]:Array(job.task==='layer'?30:job.image_urls?.length||1).fill(preview);
  return Response.json({id:`task_${index+1}`,status:'completed',result:{data}});
 });
 const profileId=await save('toapis');
 async function submit(uiSettings,prompt,files=[],expected=202){
  const input={mode:files.length?'edit':'text',model:NANO_BANANA_3,prompt,size:'1:8',n:1,uiSettings:{ratio:'1:8',...uiSettings}};
  let body=input;
  if(files.length){
   body=new FormData();
   for(const [field,value] of Object.entries(input))body.set(field,field==='uiSettings'?JSON.stringify(value):String(value));
   for(const name of files)body.append('image',new File([PNG],name,{type:'image/png'}));
  }
  const response=await request('/api/workspaces/chat/tasks',{profileId,mark:crypto.randomUUID(),body,provider:'toapis'});
  const payload=await response.json();assert.equal(response.status,expected,JSON.stringify(payload));return payload.task;
 }
 async function complete(task){
  db.raw.exec('UPDATE tasks SET next_upstream_query=0');
  const response=await request('/api/workspaces/chat/tasks/'+task.id,{profileId});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));
  assert.equal(data.task.status,'succeeded');assert.equal(data.task.resultsSaved,true);
  return data.task;
 }
 const ordinary=await submit({resolution:8192,bananaBackground:'transparent',bananaGrounding:'web_image',bananaThinking:'high',bananaMediaResolution:'ultra_high',bananaFormat:'png'},'透明贴纸',['reference.png']);
 assert.deepEqual(calls[0],{model:NANO_BANANA_3,prompt:'透明贴纸',n:1,resolution:'8K',size:'1:8',background:'transparent',output_format:'png',metadata:{grounding:'web_image',thinkingConfig:{thinkingLevel:'high'},media_resolution:'ultra_high'},image_urls:[host+'/reference.png'],client_business_id:ordinary.idempotencyKey});
 assert.equal((await complete(ordinary)).uiSettings.bananaGrounding,'web_image');

 const layered=await submit({bananaTask:'layer',resolution:4096},'分为多个独立图层');
 assert.equal(calls[1].task,'layer');assert.equal(calls[1].resolution,'4K');
 assert.equal((await complete(layered)).resultCount,30);
 const lastLayer=await request(`/api/workspaces/chat/tasks/${layered.id}/images/29`);
 assert.deepEqual(Buffer.from(await lastLayer.arrayBuffer()),PNG);

 const vector=await submit({bananaTask:'svg_layering',resolution:2048,bananaThinking:'medium'},'', ['vector.png']);
 assert.equal(calls[2].task,'svg_layering');assert.equal(calls[2].prompt,undefined);
 assert.equal((await complete(vector)).savedImages[0].type,'image/png');
 const svgFile=await request(`/api/workspaces/chat/tasks/${vector.id}/images/1`);
 assert.equal(svgFile.headers.get('content-type'),'image/svg+xml');
 assert.match(svgFile.headers.get('content-disposition'),/^attachment;.*\.svg"$/);
 assert.match(svgFile.headers.get('content-security-policy'),/sandbox/);
 assert.equal(await svgFile.text(),svg);

 const upscale=await submit({bananaTask:'upscale',resolution:4096,bananaFormat:'jpeg'},'', ['first.png','second.png']);
 assert.deepEqual(calls[3],{model:NANO_BANANA_3,task:'upscale',resolution:'4K',n:1,output_format:'jpeg',image_urls:[host+'/first.png',host+'/second.png'],client_business_id:upscale.idempotencyKey});
 assert.equal((await complete(upscale)).resultCount,2);
 await submit({bananaTask:'upscale',resolution:1024},'', ['reference.png'],400);
 await submit({bananaTask:'upscale',resolution:8192},'', ['reference.png'],400);
 await submit({bananaTask:'upscale',resolution:4096},'多余的提示词', ['reference.png'],400);
 await submit({bananaTask:'svg_layering',resolution:4096},'不支持的分辨率', [],400);
 await submit({bananaBackground:'transparent',bananaFormat:'jpeg'},'透明 JPEG', [],400);
 assert.equal(calls.length,4);assert.equal(uploaded.length,4);
});

test('ToAPIs text uploads reference images, validates sampling settings and uses the model token field',async t=>{
 const base='https://media.example.com/';
 const calls=[];
 const {save,request}=await setup(t,(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  if(url===toapis+'/v1/uploads/images'){
   const file=opts.body.get('file');
   assert.equal(file.type,'image/png');
   calls.push(file.name);
   return Response.json({success:true,data:{url:base+file.name}});
  }
  assert.equal(url,toapis+'/v1/chat/completions');
  calls.push(JSON.parse(opts.body));
  return Response.json({choices:[{message:{content:'参考图分析结果'}}]});
 });
 const profileId=await save('toapis');
 const valid={model:'claude-opus-5-5',prompt:'对比这两张图',temperature:0,maxTokens:4096};
 const body=new FormData();
 for(const [field,value] of Object.entries(valid))body.set(field,String(value));
 for(const name of ['one.png','two.png'])body.append('image',new File([PNG],name,{type:'image/png'}));
 const result=await request('/api/text-generate',{profileId,body});
 assert.equal(result.status,200);
 assert.deepEqual(await result.json(),{text:'参考图分析结果'});
 assert.deepEqual(calls,[
  'one.png','two.png',
  {model:valid.model,messages:[{role:'user',content:[
   {type:'text',text:valid.prompt},
   {type:'image_url',image_url:{url:base+'one.png'}},
   {type:'image_url',image_url:{url:base+'two.png'}}
  ]}],stream:false,max_tokens:4096,temperature:0}
 ]);
 for(const invalid of [{temperature:1.1},{temperature:-0.1},{maxTokens:0},{maxTokens:1.5},{maxTokens:'2048'}]){
  const rejected=await request('/api/text-generate',{profileId,body:{...valid,...invalid}});
  assert.equal(rejected.status,422);
 }
 const fake=new FormData();
 fake.set('model',valid.model);
 fake.set('prompt',valid.prompt);
 fake.set('image',new File(['not an image'],'fake.png',{type:'image/png'}));
 assert.equal((await request('/api/text-generate',{profileId,body:fake})).status,400);
 assert.equal(calls.length,3);
 const gpt=await request('/api/text-generate',{profileId,body:{...valid,model:'gpt-6.2-sol',temperature:1.5,maxTokens:8192}});
 assert.equal(gpt.status,200);
 assert.equal(calls.at(-1).max_completion_tokens,8192);
 assert.equal(calls.at(-1).max_tokens,undefined);
 assert.equal(calls.at(-1).temperature,1.5);
});

test('ToAPIs submits all media models and routes original task queries and downloads after a key switch',async t=>{
 const jobs=new Map(),posts=[];
 const mediaHost='https://media.example.com';
 const {save,request,db}=await setup(t,(url,opts)=>{
  if(url.startsWith(mediaHost)){
   assert.equal(opts.headers?.Authorization,undefined);
   if(url.endsWith('.mp4')){
    assert.equal(opts.headers.Range,'bytes=0-3');
    return new Response('clip',{status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':'bytes 0-3/8'}});
   }
   return new Response(PNG,{headers:{'Content-Type':'image/png'}});
  }
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  assert.equal(opts.redirect,'error');
  if(url.endsWith('/uploads/images')){
   assert.equal(opts.body.get('file').type,'image/png');
   return Response.json({success:true,data:{url:mediaHost+'/reference.png'}});
  }
  if(opts.method==='POST'){
   const body=JSON.parse(opts.body),id='task_'+(posts.length+1);
   posts.push({body,url});
   jobs.set(id,body);
   return Response.json({id,status:'pending'},{status:202});
  }
  const id=url.split('/').at(-1),job=jobs.get(id);
  assert(job,'query must use the original task ID');
  const kind=TOAPIS_MODELS[job.model].kind;
  assert.equal(url,toapis+(job.model==='midjourney'?'/v1/midjourney/':'/v1/'+(kind==='video'?'videos':'images')+'/generations/')+id);
  return Response.json({
   id,status:'completed',expires_at:Math.floor(Date.now()/1000)+86400,billing:{status:'settled',credits:'1.50',cost_usd:'0.02'},
   ...(job.model==='midjourney'?{grid_image_url:mediaHost+'/grid.png'}:{result:{data:[{url:mediaHost+(kind==='video'?'/clip.mp4':'/image.png')}]}})
  });
 });
 const profileId=await save('toapis'),other=await save('jitu','sk-other-provider-key');
 const expiredQuery=()=>db.raw.exec('UPDATE tasks SET next_upstream_query=0');
 for(const [index,model] of toapisModels('image').entries()){
  const spec=TOAPIS_MODELS[model],mark=crypto.randomUUID();
  const input={mode:index===0?'edit':'text',model,prompt:'测试图片',size:'1:1',n:1,uiSettings:{ratio:'1:1',resolution:spec.resolutions[0]||1024}};
  let body=input;
  if(index===0){
   body=new FormData();
   for(const [field,value] of Object.entries(input))body.set(field,field==='uiSettings'?JSON.stringify(value):String(value));
   body.set('image',new File([PNG],'reference.png',{type:'image/png'}));
  }
  const options={profileId,mark,body,provider:'toapis'};
  const response=await request('/api/tasks',options),payload=await response.json();
  assert.equal(response.status,202,JSON.stringify(payload));
  const {task}=payload;
  assert.equal(task.provider,'toapis');
  assert.equal((await request('/api/tasks',options)).status,200);
  assert.equal((await request('/api/tasks',{...options,profileId:other})).status,422);
  const posted=posts.at(-1);
  assert.equal(posted.url,toapis+(model==='midjourney'?'/v1/midjourney/generations/imagine':'/v1/images/generations'));
  if(index===0)assert.deepEqual(posted.body.reference_images,[mediaHost+'/reference.png']);
  if(model==='doubao-seedream-5-5')assert.equal(posted.body.aspect_ratio,'1:1');
  expiredQuery();
  const success=await (await request('/api/tasks/'+task.id,{profileId:other})).json();
  assert.equal(success.task.status,'succeeded');
  assert.equal(success.task.billing.credits,'1.50');
  assert.equal(success.task.resultsSaved,true);
  const download=await request('/api/tasks/'+task.id+'/images/0');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),PNG);
 }
 for(const model of toapisModels('video')){
  const spec=TOAPIS_MODELS[model];
  const body={model,prompt:'测试视频',seconds:String(spec.minSeconds),aspect_ratio:'16:9',uiSettings:{videoResolution:spec.resolutions[0]}};
  const response=await request('/api/tasks/videos',{body,profileId,mark:crypto.randomUUID(),provider:'toapis'});
  const payload=await response.json();
  assert.equal(response.status,202,JSON.stringify(payload));
  assert.equal(posts.at(-1).body.duration,spec.minSeconds);
  assert.equal(posts.at(-1).body.resolution,spec.resolutions[0]);
  if(model==='magi-2')assert.equal(posts.at(-1).body.video_generation_mode,'text_to_video');
  expiredQuery();
  const success=await (await request('/api/tasks/'+payload.task.id,{profileId:other})).json();
  assert.equal(success.task.status,'succeeded');
  const download=await request('/api/tasks/'+payload.task.id+'/video',{headers:{Range:'bytes=0-3'}});
  assert.equal(download.status,206);
  assert.equal(await download.text(),'clip');
 }
 assert.equal(posts.length,toapisModels('image').length+toapisModels('video').length);
});

test('MAGI-2.5 sends flat fields for each explicit mode and rejects invalid combinations before uploading',async t=>{
 const posts=[],uploads=[],host='https://media.example.com';
 const {save,request}=await setup(t,(url,options)=>{
  assert.equal(options.headers.Authorization,'Bearer '+key);
  if(url===toapis+'/v1/uploads/images'){
   const name=options.body.get('file').name;
   uploads.push(name);
   return Response.json({data:{url:host+'/'+name}});
  }
  assert.equal(url,toapis+'/v1/videos/generations');
  posts.push(JSON.parse(options.body));
  return Response.json({id:'magi-'+posts.length,object:'generation.task',status:'queued'});
 });
 const profileId=await save('toapis');
 const submit=async (body,status=202)=>{
  const mark=crypto.randomUUID();
  const response=await request('/api/tasks/videos',{body,profileId,mark,provider:'toapis'});
  const result=await response.json();
  assert.equal(response.status,status,JSON.stringify(result));
  if(status===202)assert.equal(posts.at(-1).client_business_id,mark);
  return result;
 };
 const base={model:MAGI_2_5,prompt:'  测试视频  '};
 const payload=()=>{const {client_business_id,...fields}=posts.at(-1);return fields;};
 const defaults={model:MAGI_2_5,prompt:'测试视频',duration:5,aspect_ratio:'16:9',resolution:'1080p',generate_audio:true};
 await submit({...base,uiSettings:{magiSeed:'0'}});
 assert.deepEqual(payload(),{...defaults,video_generation_mode:'text_to_video',seed:0});

 function frames(mode,extras={}){
  const form=new FormData();
  form.set('model',MAGI_2_5);form.set('prompt',base.prompt);form.set('seconds','30');
  form.set('uiSettings',JSON.stringify({videoInputMode:mode,magiGenerateAudio:false,...extras}));
  form.append('image',new File([PNG],'first.png',{type:'image/png'}));
  return form;
 }
 await submit(frames('first'));
 assert.deepEqual(payload(),{...defaults,duration:30,generate_audio:false,video_generation_mode:'first_frame_image_to_video',image_urls:[host+'/first.png']});
 await submit(frames('both',{magiImageLinks:host+'/last.png'}));
 assert.deepEqual(payload(),{...defaults,duration:30,generate_audio:false,video_generation_mode:'first_frame_image_to_video',image_urls:[host+'/first.png'],last_frame_url:host+'/last.png'});

 const reference={videoInputMode:'reference',magiImageLinks:host+'/scene.webp',magiVideoLinks:host+'/motion.mp4',magiAudioLinks:host+'/voice.wav'};
 await submit({...base,seconds:'4',aspect_ratio:'21:9',uiSettings:reference});
 assert.deepEqual(payload(),{...defaults,duration:4,aspect_ratio:'21:9',video_generation_mode:'reference_to_video',image_urls:[reference.magiImageLinks],video_urls:[reference.magiVideoLinks],audio_urls:[reference.magiAudioLinks]});
 const longPrompt='🎞'.repeat(15000);
 await submit({...base,prompt:` ${longPrompt} `});
 assert.equal(payload().prompt,longPrompt);

 for(const invalid of [
  frames('text'),frames('both'),frames('first',{videoRatio:'21:9'}),frames('first',{magiAudioLinks:reference.magiAudioLinks}),
  {...base,prompt:' ',uiSettings:reference},{...base,prompt:longPrompt+'x'},
  {...base,uiSettings:{videoInputMode:'reference'}},{...base,uiSettings:{...reference,magiImageLinks:'http://127.0.0.1/image.png'}},
  {...base,uiSettings:{...reference,magiVideoLinks:Array(11).fill(reference.magiVideoLinks).join('\n')}},
  {...base,uiSettings:{magiSeed:-1}},{...base,uiSettings:{magiSeed:2147483648}},{...base,seconds:'31'},{...base,uiSettings:{videoResolution:'720p'}}
 ])await submit(invalid,400);
 assert.equal(posts.length,5);
 assert.deepEqual(uploads,['first.png','first.png']);
});

test('ToAPIs Muse Video 2 sends ordered references and keyframes using its own request fields',async t=>{
 const posts=[],host='https://media.example.com',model='muse-video-2';
 const {save,request}=await setup(t,(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  if(url===toapis+'/v1/models?type=video')return Response.json({data:[{id:model}]});
  if(url.startsWith(toapis+'/v1/uploads/')){
   return Response.json({success:true,data:{url:host+'/'+opts.body.get('file').name}});
  }
  assert.equal(url,toapis+'/v1/videos/generations');
  posts.push(JSON.parse(opts.body));
  return Response.json({id:'muse-'+posts.length,status:'pending'},{status:202});
 });
 const profileId=await save('toapis');
 const available=await (await request('/api/models?type=video',{profileId})).json();
 assert.deepEqual(available.models,[{id:model}]);
 const submit=body=>request('/api/tasks/videos',{body,profileId,provider:'toapis',mark:crypto.randomUUID()});
 function form(mode,count,withMedia=false,seconds=30,resolution='720p'){
  const data=new FormData();
  data.set('model',model);
  data.set('prompt','让画面从山谷移向远处的城市');
  data.set('seconds',String(seconds));
  data.set('aspect_ratio','16:9');
  data.set('uiSettings',JSON.stringify({videoResolution:resolution,videoInputMode:mode}));
  for(let i=1;i<=count;i++)data.append('image',new File([PNG],`reference-${i}.png`,{type:'image/png'}));
  if(withMedia){
   data.append('video',new File(['clip'],'clip.mp4',{type:'video/mp4'}));
   data.append('audio',new File(['audio'],'sound.wav',{type:'audio/wav'}));
  }
  return data;
 }
 const result=await submit(form('reference',20,true));
 assert.equal(result.status,202);
 assert.equal((await result.json()).task.references.length,22);
 const {model:sentModel,duration,resolution,aspect_ratio,image_urls,video_urls,audio_urls,image_with_roles}=posts[0];
 assert.deepEqual({sentModel,duration,resolution,aspect_ratio},{sentModel:model,duration:30,resolution:'720p',aspect_ratio:'16:9'});
 assert.deepEqual(image_urls,Array.from({length:20},(_,i)=>`${host}/reference-${i+1}.png`));
 assert.deepEqual(video_urls,[host+'/clip.mp4']);
 assert.deepEqual(audio_urls,[host+'/sound.wav']);
 assert.equal(image_with_roles,undefined);
 for(const [mode,count] of [['first',1],['both',2]]){
  assert.equal((await submit(form(mode,count))).status,202);
  const payload=posts.at(-1);
  assert.equal(payload.first_frame_image,host+'/reference-1.png');
  assert.equal(payload.last_frame_image,count===2?host+'/reference-2.png':undefined);
  assert.equal(payload.image_urls,undefined);
 }
 for(const invalid of [form('reference',21),form('last',1),form('reference',0,false,31),form('reference',0,false,4,'1080p')]){
  assert.equal((await submit(invalid)).status,400);
 }
 assert.equal(posts.length,3);
});

test('late ToAPIs video and image replies cannot reopen timed out tasks',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1800000000000});
 const pendingQueries=[];
 let submitted=0,startQueries;
 const bothQueriesStarted=new Promise(resolve=>{startQueries=resolve;});
 const {save,request,db}=await setup(t,(url,options)=>{
  if(options.method==='POST')return Response.json({id:'task-'+(++submitted),status:'pending'});
  return new Promise(resolve=>{
   pendingQueries.push(()=>resolve(Response.json({id:url.split('/').at(-1),status:'completed',result:{data:[{url:'https://media.example/result'}]}})));
   if(pendingQueries.length===2)startQueries();
  });
 });
 const profileId=await save('toapis');
 const image={mode:'text',model:'gpt-image-2.6-sunburst',prompt:'A train',size:'1:1',n:1,uiSettings:{ratio:'1:1',resolution:1024}};
 const model=toapisModels('video')[0],spec=TOAPIS_MODELS[model];
 const video={model,prompt:'A train rolls by',seconds:String(spec.minSeconds),aspect_ratio:'16:9',uiSettings:{videoResolution:spec.resolutions[0]}};
 const tasks=[];
 for(const [path,body] of [['/api/tasks',image],['/api/tasks/videos',video]]){
  const response=await request(path,{profileId,provider:'toapis',mark:crypto.randomUUID(),body});
  assert.equal(response.status,202);
  tasks.push((await response.json()).task);
 }
 t.mock.timers.setTime(Date.now()+1199000);
 const reads=tasks.map(task=>request('/api/tasks/'+task.id,{profileId}));
 await Promise.race([bothQueriesStarted,...reads.map(read=>read.then(response=>assert.fail('Returned before polling: '+response.status)))]);
 t.mock.timers.setTime(Date.now()+1000);
 pendingQueries.forEach(release=>release());
 for(const read of reads){
  const {task,result}=await (await read).json();
  assert.equal(task.status,'timed_out');
  assert.equal(result,undefined);
  assert.equal(db.raw.prepare('SELECT status FROM tasks WHERE id=?').get(task.id).status,'timed_out');
 }
});

test('an ambiguous ToAPIs submit is recovered by business ID without a duplicate paid request',async t=>{
 let calls=0,queried=0;
 const mark=crypto.randomUUID();
 const {save,request,db}=await setup(t,(url,opts)=>{
  if(opts.method==='POST'){
   calls++;
   assert.equal(JSON.parse(opts.body).client_business_id,mark);
   throw Error('connection closed after provider accepted');
  }
  assert.equal(url,toapis+'/v1/images/generations/'+mark);
  queried++;
  if(queried===1)return Response.json({error:{code:'rate_limit_exceeded'}},{status:429,headers:{'Retry-After':'60'}});
  return Response.json({status:'in_progress',id:'recovered-toapis-task'});
 });
 const profileId=await save('toapis');
 const body={mode:'text',model:'gpt-image-2.6-sunburst',prompt:'恢复原任务',size:'1:1',n:1,uiSettings:{ratio:'1:1',resolution:1024}};
 const submission={profileId,mark,body,provider:'toapis'};
 const original=await (await request('/api/tasks',submission)).json();
 assert.equal(original.task.status,'unknown');
 assert.equal((await request('/api/tasks',submission)).status,200);
 const path='/api/tasks/'+original.task.id;
 db.raw.exec('UPDATE tasks SET next_upstream_query=0');
 assert.equal((await request(path,{profileId})).status,429);
 assert(db.raw.prepare('SELECT next_upstream_query AS next FROM tasks').get().next>=Math.floor(Date.now()/1000)+59);
 assert.equal((await request(path,{profileId})).status,200);
 assert.equal(queried,1);
 db.raw.exec('UPDATE tasks SET next_upstream_query=0');
 const recovered=await (await request(path,{profileId})).json();
 assert.equal(recovered.task.upstreamId,'recovered-toapis-task');
 assert.equal(recovered.task.status,'running');
 assert.equal(calls,1);
});
