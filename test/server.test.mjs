import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {request as httpRequest} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {migrate,databaseFile} from '../server/database.mjs';
import {createServer} from '../server/index.mjs';
import {mockUpstream,PNG,seedInvitation} from './fixtures.mjs';

const origin='https://preview.example.com',vaultKey='a'.repeat(64);
async function launch(dataDir,mail,serverOrigin=origin){
 const server=await createServer({origin:serverOrigin,dataDir,vaultKey,resendApiKey:"test-only",emailFrom:"image meow <test@example.com>"});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base=`http://127.0.0.1:${server.address().port}`;
 let cookie='';
 return {server,async close(){const closed=once(server,'close');server.close();await closed;},async request(path,{body,method,headers={}}={}){
  if(path==='/api/auth/password/register'&&body?.email&&!body.code&&headers.origin!=='https://evil.example'){
   const seedDB=new DatabaseSync(databaseFile(dataDir));const inviteCode=seedInvitation(seedDB);seedDB.close();body={...body,inviteCode};
   const codeResponse=await this.request('/api/auth/code/send',{body:{email:body.email,purpose:'register',inviteCode}});assert.equal(codeResponse.status,200);body={...body,code:mail.mail.at(-1).text.match(/验证码：(\d{6})/)[1]};
  }
  const h={host:new URL(serverOrigin).host,origin:serverOrigin,'x-real-ip':'203.0.113.7',...(cookie?{cookie}:{}),...headers};
  if(body!==undefined&&!(body instanceof FormData)){h['Content-Type']='application/json';body=JSON.stringify(body);}
  const request=new Request(base+path,{method:method||(body===undefined?'GET':'POST'),headers:h,body});
  const bytes=body===undefined?undefined:Buffer.from(await request.arrayBuffer());
  const response=await new Promise((resolve,reject)=>{
   const upstream=httpRequest(base+path,{method:request.method,headers:Object.fromEntries(request.headers)},incoming=>{
    const chunks=[];incoming.on('data',chunk=>chunks.push(chunk));incoming.on('error',reject);
    incoming.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:incoming.statusCode,headers:incoming.headers})));
   });upstream.on('error',reject);upstream.end(bytes);
  });
  if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  return response;
 }};
}

test('production hosts share accounts and API profiles while isolating workspace history and media',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'meow-workspaces-'));
 const home='https://imagemeow.top',chat='https://chat.imagemeow.top',canvas='https://canvas.imagemeow.top';
 const mock=mockUpstream();
 migrate(dir);
 const app=await launch(dir,mock,home);
 const at=(url,extra={})=>({host:new URL(url).host,origin:url,...extra});
 try{
  for(const url of [home,chat,canvas]){
   assert.equal((await app.request('/healthz',{headers:at(url)})).status,200);
  }
  const homePage=await (await app.request('/')).text();
  assert.match(homePage,/<h2>对话生图<\/h2>/);
  assert.match(homePage,/<h2>无限画布<\/h2>/);
  assert.doesNotMatch(homePage,/选择你的工作区|创作记录各自保存/);
  assert(homePage.includes('href="'+chat+'"'));
  assert(homePage.includes('href="'+canvas+'"'));
  const chatPage=await (await app.request('/',{headers:at(chat)})).text();
  assert.match(chatPage,/data-workspace="chat"/);
  assert.match(chatPage,/class="chat-scroll"/);
  assert.match(chatPage,/class="composer-zone">/);
  assert.doesNotMatch(chatPage,/id="studio"|\/canvas.css/);
  assert(!chatPage.includes('{{'));
  const canvasPage=await (await app.request('/',{headers:at(canvas)})).text();
  assert.match(canvasPage,/data-workspace="canvas"/);
  assert.match(canvasPage,/id="studio"/);
  assert.match(canvasPage,/class="composer-zone" hidden/);
  assert.doesNotMatch(canvasPage,/class="chat-scroll"/);
  const redirect=await app.request('/chat?ref=home');
  assert.equal(redirect.status,302);
  assert.equal(redirect.headers.get('location'),chat+'/?ref=home');
  assert.equal((await app.request('/',{headers:at('https://other.imagemeow.top')})).status,421);

  const account={email:'shared@example.com',password:'workspaces-test-password',confirmPassword:'workspaces-test-password'};
  assert.equal((await app.request('/api/auth/password/register',{body:account})).status,201);
  const chatLogin=await app.request('/api/auth/password/login',{body:account,headers:at(chat,{cookie:''})});
  assert.equal(chatLogin.status,200);
  assert.match(chatLogin.headers.get('set-cookie'),/^__Host-jitu=/);
  assert.doesNotMatch(chatLogin.headers.get('set-cookie'),/Domain=/i);
  const chatCookie=chatLogin.headers.get('set-cookie').split(';')[0];
  assert.equal((await app.request('/api/conversations',{headers:at(canvas,{cookie:''})})).status,401);
  const canvasLogin=await app.request('/api/auth/password/login',{body:account,headers:at(canvas,{cookie:''})});
  assert.equal(canvasLogin.status,200);
  const headersFor={chat:at(chat,{cookie:chatCookie}),canvas:at(canvas,{cookie:canvasLogin.headers.get('set-cookie').split(';')[0]})};
  const request=(workspace,path,options={})=>app.request(path,{...options,headers:{...headersFor[workspace],...options.headers}});

  const profileResponse=await request('chat','/api/api-profiles',{body:{name:'Common provider',key:'sk-shared-workspace-provider'}});
  assert.equal(profileResponse.status,201);
  const profile=(await profileResponse.json()).profile;
  const profiles=await (await request('canvas','/api/api-profiles')).json();
  assert(profiles.profiles.some(item=>item.id===profile.id));

  const conversationIds={chat:crypto.randomUUID(),canvas:crypto.randomUUID()};
  const tasks={};
  for(const [workspace,id] of Object.entries(conversationIds)){
   const collection=workspace==='chat'?'/api/workspaces/chat':'/api';
   assert.equal((await request(workspace,collection+'/conversations',{body:{id,title:workspace}})).status,201);
   const body=new FormData();
   for(const [key,value] of Object.entries({conversationId:id,mode:'edit',model:'gpt-image-2.5-flare',prompt:workspace,size:'1024x1024',n:1}))body.set(key,String(value));
   body.set('image',new File([PNG],'reference.png',{type:'image/png'}));
   const headers={'x-api-profile':profile.id,'idempotency-key':crypto.randomUUID()};
   const submission=await request(workspace,collection+'/tasks',{body,headers});
   const submitted=await submission.json();
   assert.equal(submission.status,202,JSON.stringify(submitted));
   tasks[workspace]={id:submitted.task.id,body,headers};
  }
  for(const workspace of ['chat','canvas']){
   const other=workspace==='chat'?'canvas':'chat';
   const own=conversationIds[workspace],foreign=conversationIds[other];
   const ids=await (await request(workspace,'/api/conversations')).json();
   assert.deepEqual(ids.conversations.map(item=>item.id),[own]);
   const history=await (await request(workspace,'/api/tasks')).json();
   assert.deepEqual(history.tasks.map(item=>item.id),[tasks[workspace].id]);
   assert.equal((await request(workspace,'/api/conversations',{body:{id:foreign,title:'Other workspace'}})).status,404);
   assert.equal((await request(workspace,'/api/conversations/'+foreign,{method:'PATCH',body:{pinned:true}})).status,404);
   assert.equal((await request(workspace,'/api/conversations/'+foreign,{method:'DELETE'})).status,404);
   const prefix='/api/tasks/'+tasks[other].id;
   for(const path of [prefix,prefix+'/references/0',prefix+'/images/0',prefix+'/video']){
    assert.equal((await request(workspace,path)).status,404);
   }
   assert.equal((await request(workspace,'/api/tasks',{body:tasks[other].body,headers:tasks[other].headers})).status,404);
   const original=await request(workspace,'/api/tasks/'+tasks[workspace].id+'/references/0');
   assert.equal(original.status,200);
   assert.deepEqual(Buffer.from(await original.arrayBuffer()),PNG);
  }
  assert.equal((await request('canvas','/api/workspaces/chat/tasks')).status,404);
  assert.equal((await request('chat','/api/canvas/'+conversationIds.canvas)).status,404);
  assert.equal((await request('canvas','/api/canvas/'+conversationIds.chat)).status,404);
  assert.equal((await request('canvas','/api/conversations/'+conversationIds.canvas,{method:'PATCH',body:{title:'Incorrect origin'},headers:{origin:chat}})).status,403);
  assert.equal((await request('chat','/api/conversations/'+conversationIds.chat,{method:'DELETE'})).status,200);
  assert.deepEqual(await (await request('chat','/api/tasks')).json(),{tasks:[]});
  assert.equal((await (await request('canvas','/api/tasks')).json()).tasks[0].id,tasks.canvas.id);
 }finally{await app.close();mock.restore();await rm(dir,{recursive:true,force:true});}
});

test('self-host migration upgrades an existing database without replacing account records',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'meow-migration-'));
 try{
  const db=new DatabaseSync(databaseFile(dir));
  db.exec(await readFile(new URL('../drizzle/0000_studio.sql',import.meta.url),'utf8'));
  db.prepare('INSERT INTO users(id,email,password_hash,created_at) VALUES (?,?,?,?)').run('original-account','old@example.com','original-hash',1);
  db.exec(await readFile(new URL('../drizzle/0001_conversations.sql',import.meta.url),'utf8'));
  db.exec("INSERT INTO conversations(id,user_id,title,created_at,updated_at) VALUES('original-conversation','original-account','Original title',1,1)");
  db.exec("INSERT INTO tasks(id,user_id,idempotency_key,fingerprint,mode,prompt,model,size,count,status,created_at,updated_at,conversation_id) VALUES ('original-task','original-account','original-idempotency','fingerprint','text','Original prompt','model','1024x1024',1,'failed',1,1,'original-conversation')");
  db.close();
  migrate(dir);migrate(dir);
  const upgraded=new DatabaseSync(databaseFile(dir));
  assert.equal(upgraded.prepare('SELECT password_hash FROM users WHERE id=?').get('original-account').password_hash,'original-hash');
  const original=upgraded.prepare('SELECT title,workspace FROM conversations WHERE id=?').get('original-conversation');
  assert.deepEqual({...original},{title:'Original title',workspace:'canvas'});
  assert.equal(upgraded.prepare('SELECT conversation_id FROM tasks WHERE id=?').get('original-task').conversation_id,'original-conversation');
  assert(upgraded.prepare('PRAGMA table_info(tasks)').all().some(c=>c.name==='api_key_hash'));
  assert(upgraded.prepare('PRAGMA table_info(conversations)').all().some(c=>c.name==='pinned'));
  assert(upgraded.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='last_seen_release'));
  assert(upgraded.prepare('PRAGMA table_info(tasks)').all().some(c=>c.name==='references_ready'));
  assert.equal(upgraded.prepare('SELECT limit_bytes FROM account_storage WHERE user_id=?').get('original-account').limit_bytes,3000000000);
  assert.equal(upgraded.prepare('SELECT role FROM users').get().role,'member');
  assert.equal(upgraded.prepare('SELECT COUNT(*) AS n FROM registration_invitations').get().n,0);
  upgraded.close();
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('self-host origin checks work behind Nginx and forwarded headers cannot bypass host or rate checks',async()=>{
 const mock=mockUpstream(),dir=await mkdtemp(join(tmpdir(),'meow-proxy-'));migrate(dir);const app=await launch(dir,mock);
 try{
  assert.equal((await app.request('/healthz')).status,200);
  const page=await (await app.request('/canvas')).text();assert.match(page,/id="activity-open" hidden/);assert.match(page,/id="activity-dialog"/);
  const activityAsset=await app.request('/activity.js');assert.equal(activityAsset.status,200);assert.match(await activityAsset.text(),/mountActivity/);
  assert.equal((await app.request('/',{headers:{host:'evil.example'}})).status,421);
  assert.equal((await app.request('/api/auth/password/register',{body:{},headers:{origin:'https://evil.example'}})).status,403);
  const body={email:'proxy@example.com',password:'test-password-123',confirmPassword:'test-password-123'};
  let r=await app.request('/api/auth/password/register',{body,headers:{'x-forwarded-proto':'http','x-forwarded-host':'evil.example','cf-connecting-ip':'10.1.2.3'}});
  assert.equal(r.status,201);assert.match(r.headers.get('set-cookie'),/Secure/);
  assert.equal((await (await app.request('/api/me')).json()).user.email,body.email);
  const db=new DatabaseSync(databaseFile(dir));
  assert(db.prepare('SELECT key FROM rate_limits WHERE key=?').get('register-ip:203.0.113.7'));
  assert(!db.prepare('SELECT key FROM rate_limits WHERE key=?').get('register-ip:10.1.2.3'));db.close();
  assert.equal((await app.request('/server.env')).status,404);
  assert.equal((await app.request('/studio.sqlite')).status,404);
  assert.equal((await app.request('/references/anything')).status,404);
 }finally{await app.close();mock.restore();await rm(dir,{recursive:true,force:true});}
});

test('self-host persists encrypted API profiles, conversations and private reference images across restart',async()=>{
 const mock=mockUpstream(),dir=await mkdtemp(join(tmpdir(),'meow-durable-'));migrate(dir);let app=await launch(dir,mock);
 try{
  const account={email:'durable@example.com',password:'test-password-123',confirmPassword:'test-password-123'};
  assert.equal((await app.request('/api/auth/password/register',{body:account})).status,201);
  const roleDB=new DatabaseSync(databaseFile(dir));roleDB.prepare("UPDATE users SET role='admin' WHERE email=?").run(account.email);roleDB.close();
  const inviteResponse=await app.request('/api/admin/invites',{body:{count:2}});assert.equal(inviteResponse.status,201);const invites=(await inviteResponse.json()).invitations;
  let r=await app.request('/api/api-profiles',{body:{name:'我的 API',key:'sk-jitu-self-host-test'}});
  assert.equal(r.status,201);const profile=(await r.json()).profile;
  const form=new FormData(),conversationId=crypto.randomUUID();
  for(const [k,v] of Object.entries({mode:'edit',model:'gpt-image-2.5-flare',prompt:'一只小猫',size:'1024x1024',n:1,conversationId}))form.set(k,String(v));
  form.set('image',new File([PNG],'cat.png',{type:'image/png'}));
  r=await app.request('/api/tasks',{body:form,headers:{'x-api-profile':profile.id,'idempotency-key':crypto.randomUUID()}});
  assert.equal(r.status,202);const task=(await r.json()).task;
  assert.equal(mock.jobs.size,1);
  const release=(await (await app.request('/api/updates')).json()).current.version;
  assert.equal((await app.request('/api/updates/seen',{body:{version:release}})).status,200);
  await app.close();migrate(dir);app=await launch(dir,mock);
  assert.equal((await app.request('/api/auth/password/login',{body:account})).status,200);
  const me=(await (await app.request('/api/me')).json()).user;assert.equal(me.lastSeenRelease,release);assert.equal(me.role,'admin');
  const savedInvites=await (await app.request('/api/admin/invites')).json();assert.equal(savedInvites.total,2);assert(savedInvites.invitations.some(i=>i.id===invites[0].id));
  assert.equal((await app.request('/api/auth/code/send',{body:{email:'invited-after-restart@example.com',purpose:'register',inviteCode:invites[0].code}})).status,200);
  const storage=await (await app.request('/api/storage')).json();assert(storage.usedBytes>0);assert.equal(storage.limitBytes,3000000000);
  const profiles=await (await app.request('/api/api-profiles')).json();
  assert.equal(profiles.profiles[0].id,profile.id);assert(!JSON.stringify(profiles).includes('sk-jitu-self-host-test'));
  const conversations=await (await app.request('/api/conversations')).json();
  assert(conversations.conversations.some(c=>c.id===conversationId));
  r=await app.request(`/api/tasks/${task.id}/references/0`);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);
  const header={'x-api-profile':profile.id};
  await app.request(`/api/tasks/${task.id}`,{headers:header});
  r=await app.request(`/api/tasks/${task.id}`,{headers:header});assert.equal((await r.json()).task.status,'succeeded');
  r=await app.request(`/api/tasks/${task.id}/images/0`,{headers:header});assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);
  const generatedDB=new DatabaseSync(databaseFile(dir));
  const generated=generatedDB.prepare('SELECT result_files,results_ready FROM tasks WHERE id=?').get(task.id);
  assert.equal(generated.results_ready,1);const files=JSON.parse(generated.result_files);
  assert(files[0].key.startsWith('generated/'));assert.deepEqual(await readFile(join(dir,files[0].key)),PNG);
  generatedDB.prepare('UPDATE tasks SET created_at=1 WHERE id=?').run(task.id);generatedDB.close();
  assert.equal((await app.request('/api/api-profiles/'+profile.id,{method:'DELETE'})).status,200);
  await app.close();migrate(dir);app=await launch(dir,mock);
  assert.equal((await app.request('/api/auth/password/login',{body:account})).status,200);
  const callsBeforeLocalRead=mock.calls.length;
  r=await app.request(`/api/tasks/${task.id}/images/0`);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);
  assert.equal((await (await app.request('/api/tasks/'+task.id)).json()).task.status,'succeeded');
  assert.equal(mock.calls.length,callsBeforeLocalRead);
  const other={email:'other@example.com',password:'other-password-123',confirmPassword:'other-password-123'};
  await app.request('/api/auth/password/register',{body:other});
  assert.equal((await app.request(`/api/tasks/${task.id}/references/0`)).status,404);
 }finally{await app.close();mock.restore();await rm(dir,{recursive:true,force:true});}
});

test('Tencent single origin opens the picker and links both workspaces back home',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'meow-picker-'));
 const host='https://imagemeow.yoband.cn';
 migrate(dir);
 const app=await launch(dir,null,host);
 try{
  for(const path of ['/','/index.html','/workspaces']){
   const page=await (await app.request(path)).text();
   assert(page.includes('href="/chat"')&&page.includes('href="/canvas"'));
   assert(page.includes('rel="canonical" href="'+host+'/"'));
  }
  for(const mode of ['chat','canvas']){
   const page=await (await app.request('/'+mode)).text();
   assert(page.includes('data-workspace="'+mode+'"'));
   assert(page.includes('class="workspace-home" href="/"'));
   assert(page.includes('rel="canonical" href="'+host+'/'+mode+'"'));
  }
 }finally{await app.close();await rm(dir,{recursive:true,force:true});}
});
