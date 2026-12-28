import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHandler,sha,syncPendingResults} from '../worker/core.js';
import {localDB} from '../scripts/d1-local.mjs';
import {PNG,mockBucket} from './fixtures.mjs';
import {applyModel} from '../public/providers.js';
import {jituVideoRequest,jituVideoSeconds} from '../public/jitu-video.js';

const origin='https://studio.example';
const key='sk-jitu-video-test-original';
const videoInput={model:'muse-video',prompt:'A toy train rolls by',seconds:'4'};
const createPath='/api/tasks/videos';

test('Jitu resolution and ratio are independent, including when reusing older drafts',()=>{
 const settings={videoModel:'muse2.0',videoSeconds:'30',videoRatio:'9:16',videoJituResolution:'1080p'};
 assert.deepEqual(jituVideoRequest(settings),{duration:30,aspect_ratio:'9:16',resolution:'1080p'});
 assert.deepEqual(jituVideoRequest({...settings,videoRatio:'1:1',videoJituResolution:'800p'}),{duration:30,aspect_ratio:'1:1',resolution:'800p'});
 assert.deepEqual(jituVideoRequest({...settings,videoJituResolution:'1920×1080',videoSize:'1920x1080'}),jituVideoRequest(settings));
 assert.deepEqual(jituVideoRequest({...settings,videoJituResolution:'',videoSize:'1080x1920'}),jituVideoRequest(settings));
 assert.deepEqual(jituVideoRequest({...settings,videoJituResolution:'',videoSize:'9:16'}),{duration:30,aspect_ratio:'9:16'});
 assert.throws(()=>jituVideoRequest({...settings,videoJituResolution:'801p'}),/分辨率/);
});

test('Jitu video duration supports automatic, endpoints and per-model limits',()=>{
 const settings={videoModel:'muse2.0',videoSeconds:'30'};
 assert.equal(jituVideoSeconds({...settings,videoSeconds:''}),0);
 assert.equal(jituVideoSeconds({...settings,videoSeconds:'1'}),1);
 assert.equal(jituVideoSeconds(settings),30);
 assert.equal(jituVideoSeconds({...settings,videoModel:'muse-video',videoSeconds:'10'}),10);
 for(const value of ['31','2.5','-1','1e1'])assert.throws(()=>jituVideoSeconds({...settings,videoSeconds:value}),/1–30 秒/);
 assert.throws(()=>jituVideoSeconds({...settings,videoModel:'muse-video-flash',videoSeconds:'11'}),/1–10 秒/);
});

async function setup(t,upstream) {
 const db=localDB(),bucket=mockBucket(),handler=createHandler({});
 const env={DB:db,BUCKET:bucket,API_VAULT_KEY:'a'.repeat(64)};
 const userId=crypto.randomUUID(),token='c'.repeat(64);
 db.raw.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,1)').run(userId,'video@example.com');
 db.raw.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(await sha(token),userId,Math.floor(Date.now()/1000)+86400);
 const fetch=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>upstream(String(url),opts);
 t.after(()=>{globalThis.fetch=fetch;db.raw.close();});
 const request=(path,{body,headers={},cookie='__Host-jitu='+token,method=body?'POST':'GET'}={})=>{
  const multipart=body instanceof FormData;
  return handler.fetch(new Request(origin+path,{method,
   headers:{origin,cookie,...(body&&!multipart?{'Content-Type':'application/json'}:{}),...headers},
   body:body?(multipart?body:JSON.stringify(body)):undefined}),env,{});
 };
 const create=(body=videoInput,{idem=crypto.randomUUID(),profileId}={})=>
  request(createPath,{body,headers:{'Idempotency-Key':idem,...(profileId?{'X-API-Profile':profileId}:{'X-Jitu-Key':key})}});
 const saveProfile=async(profileKey=key)=>{
  const res=await request('/api/api-profiles',{body:{name:'Video API',key:profileKey}});
  assert.equal(res.status,201);
  return (await res.json()).profile.id;
 };
 return {create,request,saveProfile,db,env,bucket};
}

test('Jitu receives signed image links in order and can read only the selected files',async t=>{
 const requests=[];
 const app=await setup(t,(url,options)=>{
  assert.equal(url,'https://www.jituapi.cn/v1/videos');
  requests.push(JSON.parse(options.body));
  return Response.json({id:`video-${requests.length}`,status:'completed'},{status:202});
 });
 app.env.JITU_VIDEO_REFERENCE_ORIGIN=origin;
 const external='https://images.example/external.png';
 const form=new FormData();
 for(const [key,value] of Object.entries({model:'muse2.0',prompt:'[图1] [图2]',duration:20,resolution:'1080p',aspect_ratio:'16:9',images:JSON.stringify([external])}))form.set(key,String(value));
 form.set('image',new File([PNG],'original.png',{type:'image/png'}));
 const response=await app.create(form);
 assert.equal(response.status,202);
 const {task}=await response.json();
 const [signed,second]=requests[0].images;
 assert.equal(second,external);
 assert.deepEqual({...requests[0],images:undefined},{model:'muse2.0',prompt:'[图1] [图2]',duration:20,resolution:'1080p',aspect_ratio:'16:9',images:undefined});
 const url=new URL(signed);
 assert.equal(url.origin,origin);
 assert.ok(url.pathname.endsWith('/0.png'));
 assert.ok(!JSON.stringify(task).includes(url.searchParams.get('signature')));
 const download=await app.request(url.pathname+url.search,{cookie:''});
 assert.equal(download.status,200);
 assert.equal(download.headers.get('cache-control'),'private, no-store');
 assert.equal(download.headers.get('content-type'),'image/png');
 assert.deepEqual(Buffer.from(await download.arrayBuffer()),PNG);
 const head=await app.request(url.pathname+url.search,{cookie:'',method:'HEAD'});
 assert.equal(head.status,200);
 assert.equal(head.headers.get('content-length'),String(PNG.length));
 assert.equal(await head.text(),'');
 assert.equal((await app.request(url.pathname,{cookie:''})).status,404);
 assert.equal((await app.request(url.pathname.replace('/0.png','/1.png')+url.search,{cookie:''})).status,404);

 form.set('image',JSON.stringify({path:`/api/tasks/${task.id}/references/0`,name:task.references[0].name}));
 const reuse=await app.create(form);
 assert.equal(reuse.status,202);
 assert.equal((await reuse.json()).task.references[0].name,'original.png');
 const reusedURL=new URL(requests[1].images[0]);
 assert.notEqual(reusedURL.pathname,url.pathname);
 assert.equal(requests[1].images[1],external);
 const reused=await app.request(reusedURL.pathname+reusedURL.search,{cookie:''});
 assert.deepEqual(Buffer.from(await reused.arrayBuffer()),PNG);

 const expiry=Number(url.searchParams.get('expires'));
 t.mock.method(Date,'now',()=>expiry*1000);
 assert.equal((await app.request(url.pathname+url.search,{cookie:''})).status,404);
});

test('video uses the original key and streams private Range responses',async t=>{
 const mediaPath='/api/tasks/';
 let contentExpired=false,checks=0,submittedId;
 const app=await setup(t,(url,opts)=>{
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  assert.equal(opts.redirect,'error');
  if(url.endsWith('/v1/videos')){
   assert.equal(opts.method,'POST');
   assert.equal(opts.headers['Idempotency-Key'],submittedId);
   assert.deepEqual(JSON.parse(opts.body),{model:videoInput.model,prompt:videoInput.prompt,duration:4,aspect_ratio:'16:9'});
   return Response.json({id:'video-123'},{status:202});
  }
  if(url.endsWith('/v1/videos/video-123')){
   checks++;
   return Response.json({status:checks===1?'processing':'completed',charged:0.12});
  }
  assert(url.endsWith('/v1/videos/video-123/content'));
  if(contentExpired)return new Response(null,{status:410});
  if(opts.headers.Range){
   assert.equal(opts.headers.Range,'bytes=0-3');
   return new Response('abcd',{status:206,headers:{'Content-Type':'video/mp4','Content-Length':'4','Accept-Ranges':'bytes','Content-Range':'bytes 0-3/8'}});
  }
  return new Response('abcdefgh',{headers:{'Content-Type':'application/octet-stream','Content-Length':'8'}});
 });
 const profileId=await app.saveProfile(),otherProfile=await app.saveProfile('sk-jitu-video-test-different');
 submittedId=crypto.randomUUID();
 let response=await app.create(videoInput,{profileId,idem:submittedId});
 assert.equal(response.status,202);
 const {task}=await response.json(),taskPath=mediaPath+task.id;
 assert.equal(task.status,'queued');
 assert.equal(task.uiSettings.videoSeconds,4);
 assert.equal(task.size,'16:9');
 assert.equal((await app.request(taskPath+'/video')).status,409);
 const past=Math.floor(Date.now()/1000)-60;
 app.db.raw.prepare('UPDATE tasks SET created_at=?,updated_at=? WHERE id=?').run(past,past,task.id);
 assert.deepEqual(await syncPendingResults(app.env),{checked:1});
 const completed=await (await app.request(taskPath,{headers:{'X-API-Profile':otherProfile}})).json();
 assert.equal(completed.task.status,'succeeded');
 assert.equal(completed.task.charged,0.12);
 assert.equal((await app.request(taskPath+'/images/0')).status,404);
 assert.equal((await app.request(taskPath+'/video',{cookie:''})).status,401);
 response=await app.request(taskPath+'/video',{headers:{Range:'bytes=0-3'}});
 assert.equal(response.status,206);
 assert.equal(response.headers.get('content-range'),'bytes 0-3/8');
 assert.equal(response.headers.get('content-type'),'video/mp4');
 assert.match(response.headers.get('content-disposition'),/^inline/);
 assert.equal(await response.text(),'abcd');
 response=await app.request(taskPath+'/video?download');
 assert.match(response.headers.get('content-disposition'),/^attachment.*\.mp4/);
 assert.equal(await response.text(),'abcdefgh');
 contentExpired=true;
 assert.equal((await app.request(taskPath+'/video')).status,410);
 assert.equal((await (await app.request(taskPath)).json()).task.status,'expired');
});

test('video accepts the previous client inputs and forwards the documented JSON fields',async t=>{
 const image=await readFile(new URL('../public/site-icon.png',import.meta.url));
 const requests=[];
 const app=await setup(t,(url,opts)=>{
  assert(url.endsWith('/v1/videos'));
  requests.push(JSON.parse(opts.body));
  return Response.json({id:'video-'+requests.length},{status:202});
 });
 const link='https://images.example/train.png';
 const created=await app.create({...videoInput,model:'muse-video-cdn',seconds:'10',aspect_ratio:'9:16',input_reference:link});
 assert.equal(created.status,202);
 const {task}=await created.json();
 assert.equal(task.uiSettings.videoReferenceURL,link);
 assert.deepEqual(requests[0],{model:'muse-video-cdn',prompt:videoInput.prompt,duration:10,aspect_ratio:'9:16',images:[link]});
 const upload=(bytes)=>{
  const form=new FormData();
  for(const [name,value] of Object.entries(videoInput))form.set(name,value);
  form.set('image',new Blob([bytes],{type:'image/png'}),'train.png');
  return form;
 };
 const result=await app.create(upload(image));
 assert.equal(result.status,202);
 const uploaded=(await result.json()).task;
 assert.equal(uploaded.references.length,1);
 assert.equal(app.bucket.objects.size,1);
 assert.deepEqual(requests[1].images,['data:image/png;base64,'+image.toString('base64')]);
 const reference=await app.request('/api/tasks/'+uploaded.id+'/references/0');
 assert.deepEqual(Buffer.from(await reference.arrayBuffer()),image);
 for(const invalid of [
  {...videoInput,duration:4.5},{...videoInput,seconds:'11'},{...videoInput,aspect_ratio:'0:1'},
  {...videoInput,model:'gpt-image-2.6'},{...videoInput,input_reference:[link]},
  {...videoInput,input_reference:'https://images.example:8443/train.png'},upload(Buffer.from('not a PNG'))
 ])assert.equal((await app.create(invalid)).status,400);
 assert.equal(requests.length,2);
});

test('Muse 2.0 uses the documented duration and images fields and downloads through the private proxy',async t=>{
 const model='muse2.0',upstreamId='video_muse2',requests=[];
 const image=await readFile(new URL('../public/site-icon.png',import.meta.url));
 const app=await setup(t,(url,opts)=>{
  if(url.endsWith('/v1/videos')){
   requests.push(JSON.parse(opts.body));
   return Response.json({id:upstreamId,request_id:12345,status:'queued'},{status:202});
  }
  if(url.endsWith('/v1/videos/'+upstreamId))return Response.json({status:'completed'});
  assert(url.endsWith('/v1/videos/'+upstreamId+'/content?delivery=file'));
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  assert.equal(opts.headers.Range,'bytes=0-3');
  return new Response('abcd',{status:206,headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-3/8'}});
 });
 const input={...videoInput,model,seconds:'30',aspect_ratio:'3:2'};
 const link='https://images.example/train.png';
 const created=await app.create({...input,input_reference:link});
 assert.equal(created.status,202);
 const {task}=await created.json();
 assert.equal(task.upstreamId,upstreamId);
 assert.equal(task.uiSettings.videoSeconds,30);
 assert.equal(task.uiSettings.videoReferenceURL,link);
 assert.deepEqual(requests[0],{model,prompt:input.prompt,duration:30,aspect_ratio:'3:2',images:[link]});
 const taskPath='/api/tasks/'+task.id,headers={'X-Jitu-Key':key};
 assert.equal((await (await app.request(taskPath,{headers})).json()).task.status,'succeeded');
 const video=await app.request(taskPath+'/video?download',{headers:{...headers,Range:'bytes=0-3'}});
 assert.equal(video.status,206);
 assert.equal(await video.text(),'abcd');

 const upload=new FormData();
 for(const [name,value] of Object.entries({...input,seconds:'1'}))upload.set(name,value);
 upload.set('image',new Blob([image],{type:'image/png'}),'train.png');
 const uploaded=await app.create(upload);
 assert.equal(uploaded.status,202);
 assert.equal((await uploaded.json()).task.references.length,1);
 assert.deepEqual(requests[1],{model,prompt:input.prompt,duration:1,aspect_ratio:'3:2',images:['data:image/png;base64,'+image.toString('base64')]});
 assert.equal((await app.create(input)).status,202);
 assert.deepEqual(requests[2],{model,prompt:input.prompt,duration:30,aspect_ratio:'3:2'});

 for(const invalid of [{seconds:'-1'},{seconds:'31'},{seconds:'3.5'},{prompt:'猫'.repeat(4001)},{aspect_ratio:'21:0'}]){
  assert.equal((await app.create({...input,...invalid})).status,400);
 }
 assert.equal(requests.length,3);
 const settings={videoSeconds:30,videoRatio:'3:2'};
 assert.equal(applyModel(settings,'video','jitu',model).videoSeconds,30);
 assert.equal(applyModel(settings,'video','jitu',model).videoRatio,'3:2');
 assert.equal(applyModel(settings,'video','jitu','muse-video').videoSeconds,10);
 assert.equal(applyModel(settings,'video','jitu','muse-video').videoRatio,'3:2');
});

test('Muse Flash forwards all media groups and delivery settings, and validates them before submitting',async t=>{
 const requests=[];
 const app=await setup(t,(url,opts)=>{
  assert(url.endsWith('/v1/videos'));
  requests.push(JSON.parse(opts.body));
  return Response.json({id:'video-flash-'+requests.length},{status:202});
 });
 const documentURL='https://media.example/notes.pdf';
 const fields={model:'muse-video-flash',prompt:'[图1] [图2] [视频1] [音频1] [文档1] [文档2]',duration:0,
  aspect_ratio:'9:16',resolution:'1080p',size:'1080×1920',extra:'固定机位',timeout:90,files:[documentURL]};
 const image=await readFile(new URL('../public/site-icon.png',import.meta.url));
 const form=new FormData();
 for(const [name,value] of Object.entries(fields))form.set(name,Array.isArray(value)?JSON.stringify(value):String(value));
 form.append('image',new File([image],'opening.png',{type:'image/png'}));
 form.append('image',new File(['GIF89a'],'ending.gif',{type:'image/gif'}));
 form.append('video',new File(['clip'],'shot.mov',{type:'video/quicktime'}));
 form.append('audio',new File(['sound'],'sound.opus',{type:'application/octet-stream'}));
 form.append('file',new File(['%PDF-1.7'],'script.pdf',{type:'application/pdf'}));
 const res=await app.create(form);
 assert.equal(res.status,202);
 const {task}=await res.json();
 assert.deepEqual(task.references.map(ref=>[ref.kind,ref.name]),[
  ['image','opening.png'],['image','ending.gif'],['video','shot.mov'],['audio','sound.opus'],['file','script.pdf']
 ]);
 assert.equal(task.uiSettings.videoSeconds,0);
 assert.equal(task.uiSettings.videoSize,'1080x1920');
 assert.equal(task.uiSettings.videoJituResolution,'1080p');
 assert.equal(task.uiSettings.videoTimeout,90);
 assert.equal(task.uiSettings.videoFileLinks,documentURL);
 assert.deepEqual(requests[0],{...fields,size:'1080x1920',
  images:['data:image/png;base64,'+image.toString('base64'),'data:image/gif;base64,'+btoa('GIF89a')],
  videos:['data:video/quicktime;base64,'+btoa('clip')],audios:['data:audio/opus;base64,'+btoa('sound')],
  files:['data:application/pdf;base64,'+btoa('%PDF-1.7'),documentURL]
 });
 const reference=await app.request('/api/tasks/'+task.id+'/references/4');
 assert.equal(reference.headers.get('content-type'),'application/pdf');
 assert.equal(await reference.text(),'%PDF-1.7');
 assert.equal((await app.create({prompt:'Only the prompt is required'})).status,202);
 assert.deepEqual(requests[1],{model:'muse-video',prompt:'Only the prompt is required'});
 assert.equal((await app.create({prompt:'Use the original direction',aspect_ratio:'竖屏',size:'20x40',resolution:'HD',timeout:0})).status,202);
 assert.deepEqual(requests[2],{model:'muse-video',prompt:'Use the original direction',aspect_ratio:'竖屏',size:'20x40',resolution:'HD',timeout:0});
 for(const invalid of [
  {duration:11},{timeout:-1},{prompt:'猫'.repeat(4001)},{aspect_ratio:'16:9'},{resolution:'720p'},
  {size:'4096x4096'},{size:'1081x1920'},{size:'1080x1920',resolution:'721p'},
  {audios:'https://media.example/sound.wav'},{videos:['http://media.example/shot.mov']},{files:['https://127.0.0.1/file.pdf']}
 ])assert.equal((await app.create({...fields,...invalid})).status,400);
 assert.equal(requests.length,3);
});

test('concurrent and ambiguous video submissions never submit the same paid request twice',async t=>{
 let submitted=0,release,entered;
 const started=new Promise(resolve=>{entered=resolve;});
 const app=await setup(t,async(url)=>{
  assert(url.endsWith('/v1/videos'));
  submitted++;
  entered();
  await new Promise(resolve=>{release=resolve;});
  throw new Error('upstream disconnected');
 });
 const idem=crypto.randomUUID();
 const first=app.create(videoInput,{idem});
 await Promise.race([started,first.then(response=>assert.fail('Video request returned before calling upstream: '+response.status))]);
 try{
  const duplicate=await app.create(videoInput,{idem});
  assert.equal(duplicate.status,200);
  assert.equal((await duplicate.json()).task.status,'unknown');
 }finally{release();}
 const result=(await (await first).json()).task;
 assert.equal(result.status,'unknown');
 assert.match(result.error,/预占/);
 assert.equal((await (await app.create(videoInput,{idem})).json()).task.id,result.id);
 assert.equal((await app.create({...videoInput,seconds:'8'},{idem})).status,409);
 assert.equal(submitted,1);
});

test('an unconfirmed Muse 2.0 submission expires and permits a new video in the same conversation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1800000000000});
 let submissions=0;
 const app=await setup(t,(url,opts)=>{
  assert(url.endsWith('/v1/videos'));
  assert.equal(opts.method,'POST');
  if(++submissions===1)throw new Error('upstream disconnected');
  return Response.json({id:'next-video',status:'queued'});
 });
 const input={model:'muse2.0',prompt:'A toy train rolls by',duration:4};
 const idem=crypto.randomUUID();
 const {task}=await (await app.create(input,{idem})).json();
 assert.equal(task.status,'unknown');
 assert.equal(task.upstreamId,null);
 const taskPath='/api/tasks/'+task.id;

 t.mock.timers.setTime(Date.now()+1199000);
 assert.equal((await (await app.request(taskPath)).json()).task.status,'unknown');
 t.mock.timers.setTime(Date.now()+1000);
 const expired=(await (await app.request(taskPath)).json()).task;
 assert.equal(expired.status,'timed_out');
 assert.match(expired.error,/视频生成超时/);
 assert.equal(expired.idempotencyKey,idem);
 const activity=app.db.raw.prepare('SELECT outcome,task_status FROM api_activity WHERE task_id=?').get(task.id);
 assert.equal(activity.outcome,'unknown');
 assert.equal(activity.task_status,'timed_out');
 assert.equal((await (await app.create(input,{idem})).json()).task.status,'timed_out');
 assert.equal(submissions,1);

 const next=await app.create({...input,conversationId:task.conversationId,prompt:'The train goes uphill'});
 assert.equal(next.status,202);
 const {task:nextTask}=await next.json();
 assert.equal(nextTask.conversationId,task.conversationId);
 assert.equal(nextTask.upstreamId,'next-video');
 assert.equal(submissions,2);
});
