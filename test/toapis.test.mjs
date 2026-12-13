import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler,sha} from '../worker/core.js';
import {localDB} from '../scripts/d1-local.mjs';
import {TOAPIS_MODELS,toapisModels} from '../public/providers.js';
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

test('ToAPIs text routes all three models through the selected Key and rejects attachments',async t=>{
 const calls=[];
 const {save,request}=await setup(t,(url,opts)=>{
  assert.equal(url,toapis+'/v1/chat/completions');
  assert.equal(opts.headers.Authorization,'Bearer '+key);
  const payload=JSON.parse(opts.body);
  assert.deepEqual(payload.messages,[{role:'user',content:'改写这个提示词'}]);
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
 assert.equal(posts.length,10);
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
