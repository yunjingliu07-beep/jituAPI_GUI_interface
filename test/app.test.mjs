import {test} from 'node:test';import assert from 'node:assert/strict';
import {createHandler,sha,passwordHash,passwordMatches,validateParams,imageInfo,safeImageURL} from '../worker/core.js';
import {localDB} from '../scripts/d1-local.mjs';import {mockUpstream,mockBucket,PNG,seedInvitation} from './fixtures.mjs';
const origin='https://studio.example';
function app(){const db=localDB();const env={DB:db,API_VAULT_KEY:'1'.repeat(64),BUCKET:mockBucket(),RESEND_API_KEY:'test-only',EMAIL_FROM:'Studio <test@example.com>'};const h=createHandler({});let cookie='';return {env,db,async req(path,body,extra={}){const headers={origin,'cf-connecting-ip':'203.0.113.9',...extra.headers};if(cookie)headers.cookie=cookie;let payload=body;if(body!==undefined&&!(body instanceof FormData)){headers['Content-Type']='application/json';payload=JSON.stringify(body);}const req=new Request(origin+path,{method:extra.method||(body===undefined?'GET':'POST'),headers,body:payload});const res=await h.fetch(req,env,{});const set=res.headers.get('set-cookie');if(set)cookie=set.split(';')[0];return res;},setCookie(v){cookie=v;},getCookie(){return cookie;}};}
// General feature tests sign in to a pre-existing account; mail onboarding is tested separately.
async function login(a,email='alice@example.com'){
 if(!a.db.raw.prepare('SELECT id FROM users WHERE email=?').get(email))a.db.raw.prepare('INSERT INTO users(id,email,password_hash,created_at) VALUES(?,?,?,?)').run(crypto.randomUUID(),email,await passwordHash('test-password-123'),Math.floor(Date.now()/1000));
 return a.req('/api/auth/password/login',{email,password:'test-password-123'});
}
const invitations=new Map();
function inviteFor(a,email){const code=seedInvitation(a.db.raw);invitations.set(email.trim().toLowerCase(),code);return code;}
async function sendCode(a,mock,email,purpose='register'){
 const r=await a.req('/api/auth/code/send',{email,purpose,...(purpose==='register'?{inviteCode:inviteFor(a,email)}:{})});assert.equal(r.status,200,await r.text());
 return mock.mail.at(-1).text.match(/验证码：(\d{6})/)[1];
}
const credentials=(email,code,password='test-password-123')=>({email,code,password,confirmPassword:password,inviteCode:invitations.get(email.trim().toLowerCase())});

const params={mode:'text',model:'gpt-image-2.5-flare',prompt:'一只戴围巾的小猫',size:'1024x1024',n:1};
const keyHeaders={'x-jitu-key':'sk-jitu-test-only-key'};
test('password hash uses salt and verifies without storing plaintext',async()=>{const h=await passwordHash('correct horse battery');assert(!h.includes('correct'));assert(await passwordMatches('correct horse battery',h));assert(!await passwordMatches('wrong',h));assert.notEqual(h,await passwordHash('correct horse battery'));});
test('parameter, file and image URL validation',()=>{assert.equal(validateParams(params).n,1);for(const p of [{...params,n:0},{...params,size:'4K'},{...params,prompt:''},{...params,mode:'unknown'}])assert.throws(()=>validateParams(p));assert.equal(imageInfo(PNG).width,1);assert.throws(()=>imageInfo(Buffer.from('not image')));for(const u of ['http://127.0.0.1/x','https://169.254.169.254/x','https://localhost/x','https://host.internal/x','file:///etc/passwd','https://user:pass@example.com/x'])assert.throws(()=>safeImageURL(u));assert.equal(safeImageURL('https://images.example.com/a.png').hostname,'images.example.com');});
test('registration requires a delivered code and cannot overwrite existing accounts',async()=>{
 const mock=mockUpstream(),a=app();
 try{
  assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com'))).status,400);
  assert.equal(a.db.raw.prepare('SELECT COUNT(*) AS n FROM users').get().n,0);
  const code=await sendCode(a,mock,' NEW@Example.com ');
  assert.equal(mock.mail[0].to[0],'new@example.com');assert.match(mock.mail[0].subject,/注册/);
  assert.notEqual(a.db.raw.prepare('SELECT code_hash FROM email_codes').get().code_hash,await sha(code));
  let r=await a.req('/api/auth/password/register',credentials('new@example.com',code));assert.equal(r.status,201);assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
  const id=a.db.raw.prepare('SELECT id FROM users WHERE email=?').get('new@example.com').id;
  assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com',code,'takeover-password'))).status,409);
  assert.equal(a.db.raw.prepare('SELECT id FROM users WHERE email=?').get('new@example.com').id,id);
  assert.equal(a.db.raw.prepare('SELECT COUNT(*) AS n FROM email_codes').get().n,0);
  await a.req('/api/auth/logout',{});assert.equal((await (await a.req('/api/me')).json()).user,null);
  assert.equal((await a.req('/api/auth/password/login',credentials('new@example.com',null,'wrong-password'))).status,401);
  assert.equal((await a.req('/api/auth/password/login',credentials('new@example.com'))).status,200);
 }finally{mock.restore();a.db.raw.close();}
});
test('missing mail config fails closed while existing password login remains available',async()=>{
 const a=app();try{
  await login(a);delete a.env.RESEND_API_KEY;
  const config=await (await a.req('/api/config')).json();assert.equal(config.emailCodeEnabled,false);assert.equal(config.registrationEnabled,false);
  assert.equal((await a.req('/api/auth/code/send',{email:'new@example.com',purpose:'register'})).status,503);
  assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com','123456'))).status,503);
  assert.equal((await a.req('/api/auth/password/reset',credentials('alice@example.com','123456'))).status,503);
  assert.equal((await a.req('/api/auth/password/login',credentials('alice@example.com'))).status,200);
  for(const route of ['/api/auth/code/login','/api/auth/owner'])assert.equal((await a.req(route,{})).status,403);
 }finally{a.db.raw.close();}
});
test('reset codes are purpose-bound, single-use and invalidate every previous session',async()=>{
 const mock=mockUpstream(),a=app();try{
  await login(a);const old=a.getCookie();await login(a);const second=a.getCookie();
  const code=await sendCode(a,mock,'alice@example.com','reset');assert.match(mock.mail.at(-1).subject,/重设/);
  // A reset code cannot register another account or validate another email.
  assert.equal((await a.req('/api/auth/password/register',credentials('other@example.com',code))).status,400);
  let r=await a.req('/api/auth/password/reset',credentials('alice@example.com',code,'replacement-password'));assert.equal(r.status,200);assert.equal((await r.json()).ok,true);
  for(const cookie of [old,second]){a.setCookie(cookie);assert.equal((await (await a.req('/api/me')).json()).user,null);}
  assert.equal((await a.req('/api/auth/password/reset',credentials('alice@example.com',code,'another-password'))).status,400);
  assert.equal((await a.req('/api/auth/password/login',credentials('alice@example.com'))).status,401);
  assert.equal((await a.req('/api/auth/password/login',credentials('alice@example.com',null,'replacement-password'))).status,200);
 }finally{mock.restore();a.db.raw.close();}
});
test('a concurrent reset cannot be bypassed by an old-password login already in progress',async()=>{
 const a=app();try{
  await login(a);const replacement=await passwordHash('replacement-password');
  const original=a.env.DB;
  // Simulate the reset completing after login reads the old password, before its session write.
  a.env.DB={prepare(sql){const q=original.prepare(sql);if(sql.includes('INSERT INTO sessions')){const bind=q.bind;q.bind=(...args)=>{original.raw.prepare('UPDATE users SET password_hash=?').run(replacement);return bind(...args);};}return q;}};
  assert.equal((await a.req('/api/auth/password/login',credentials('alice@example.com'))).status,401);
 }finally{a.db.raw.close();}
});
test('expired, wrong-purpose, superseded and exhausted codes are rejected; resends are limited',async()=>{
 const mock=mockUpstream(),a=app();try{
  const code=await sendCode(a,mock,'new@example.com');
  assert.equal((await a.req('/api/auth/code/send',{email:'new@example.com',purpose:'register',inviteCode:invitations.get('new@example.com')})).status,429);assert.equal(mock.mail.length,1);
  assert.equal((await a.req('/api/auth/password/reset',credentials('new@example.com',code))).status,400);
  a.db.raw.prepare('UPDATE email_codes SET expires_at=1').run();
  assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com',code))).status,400);
  a.db.raw.prepare('DELETE FROM rate_limits').run();
  const fresh=await sendCode(a,mock,'new@example.com');
  a.db.raw.prepare('DELETE FROM rate_limits').run();
  const latest=await sendCode(a,mock,'new@example.com');
  assert.equal(a.db.raw.prepare('SELECT COUNT(*) AS n FROM email_codes').get().n,1);
  if(fresh!==latest)assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com',fresh))).status,400);
  const wrong=latest==='000000'?'000001':'000000';
  for(let i=0;i<5;i++){a.db.raw.prepare("DELETE FROM rate_limits WHERE key LIKE 'register-%'").run();assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com',wrong))).status,400);}
  a.db.raw.prepare("DELETE FROM rate_limits WHERE key LIKE 'register-%'").run();
  assert.equal((await a.req('/api/auth/password/register',credentials('new@example.com',latest))).status,400);
 }finally{mock.restore();a.db.raw.close();}
});
test('reset lookup is generic and mail failures do not leave usable codes or expose upstream errors',async()=>{
 const a=app(),nativeFetch=globalThis.fetch;try{
  const generic=await a.req('/api/auth/code/send',{email:'missing@example.com',purpose:'reset'});assert.equal(generic.status,200);assert.equal(a.db.raw.prepare('SELECT COUNT(*) AS n FROM email_codes').get().n,0);
  globalThis.fetch=async()=>Response.json({message:'secret-provider-error'},{status:403});
  const failed=await a.req('/api/auth/code/send',{email:'new@example.com',purpose:'register',inviteCode:inviteFor(a,'new@example.com')});assert.equal(failed.status,502);assert(!JSON.stringify(await failed.json()).includes('secret-provider-error'));
  assert.equal(a.db.raw.prepare('SELECT COUNT(*) AS n FROM email_codes').get().n,0);
 }finally{globalThis.fetch=nativeFetch;a.db.raw.close();}
});
test('sending to a second recipient does not delete a first delivery still in progress',async()=>{
 const a=app(),nativeFetch=globalThis.fetch,letters=[];
 let releaseFirst,notifyFirst;const firstStarted=new Promise(resolve=>notifyFirst=resolve);
 globalThis.fetch=async(_url,opts)=>{const mail=JSON.parse(opts.body);letters.push(mail);if(mail.to[0]==='first@example.com'){notifyFirst();await new Promise(resolve=>releaseFirst=resolve);}return Response.json({id:'mail-test'});};
 try{
  const first=a.req('/api/auth/code/send',{email:'first@example.com',purpose:'register',inviteCode:inviteFor(a,'first@example.com')});
  await firstStarted;
  assert.equal((await a.req('/api/auth/code/send',{email:'second@example.com',purpose:'register',inviteCode:inviteFor(a,'second@example.com')})).status,200);
  releaseFirst();assert.equal((await first).status,200);
  for(const mail of letters){const code=mail.text.match(/验证码：(\d{6})/)[1];assert.equal((await a.req('/api/auth/password/register',credentials(mail.to[0],code))).status,201);}
 }finally{releaseFirst?.();globalThis.fetch=nativeFetch;a.db.raw.close();}
});
test('a code can be consumed by at most one concurrent registration',async()=>{
 const mock=mockUpstream(),a=app();try{
  const code=await sendCode(a,mock,'race@example.com');
  const responses=await Promise.all([a.req('/api/auth/password/register',credentials('race@example.com',code)),a.req('/api/auth/password/register',credentials('race@example.com',code))]);
  assert.equal(responses.filter(r=>r.status===201).length,1);
  assert.equal(a.db.raw.prepare("SELECT COUNT(*) AS n FROM users WHERE role<>'owner'").get().n,1);
 }finally{mock.restore();a.db.raw.close();}
});
test('registration validates password and confirmation; CSRF and unauthenticated access blocked',async()=>{
 const a=app();try{for(const fields of [{email:'bad',password:'test-password-123',confirmPassword:'test-password-123'},{email:'new@example.com',password:'short',confirmPassword:'short'},{email:'new@example.com',password:'test-password-123',confirmPassword:'different-password'}])assert.equal((await a.req('/api/auth/password/register',fields)).status,400);
 assert.equal((await a.req('/api/tasks')).status,401);assert.equal((await a.req('/api/auth/password/set',{password:'new-password-123',confirmPassword:'new-password-123'})).status,401);
 assert.equal((await a.req('/api/auth/password/register',{email:'a@b.com',password:'test-password-123',confirmPassword:'test-password-123'},{headers:{origin:'https://evil.example'}})).status,403);
 }finally{a.db.raw.close();}
});
test('password change verifies current password and invalidates other sessions',async()=>{
 const a=app();try{await login(a);const firstCookie=a.getCookie();await a.req('/api/auth/password/login',{email:'alice@example.com',password:'test-password-123'});const secondCookie=a.getCookie();a.setCookie(firstCookie);
 // A previously verified email session must not bypass the current password check.
 a.db.raw.prepare('UPDATE sessions SET verified_at=?').run(Math.floor(Date.now()/1000));
 let r=await a.req('/api/auth/password/set',{password:'new-password-123',confirmPassword:'new-password-123'});assert.equal(r.status,400);
 r=await a.req('/api/auth/password/set',{password:'new-password-123',confirmPassword:'new-password-123',currentPassword:'wrong'});assert.equal(r.status,403);
 r=await a.req('/api/auth/password/set',{password:'new-password-123',confirmPassword:'mismatch',currentPassword:'test-password-123'});assert.equal(r.status,400);
 r=await a.req('/api/auth/password/set',{password:'new-password-123',confirmPassword:'new-password-123',currentPassword:'test-password-123'});assert.equal(r.status,200);const newCookie=a.getCookie();
 for(const old of [firstCookie,secondCookie]){a.setCookie(old);assert.equal((await (await a.req('/api/me')).json()).user,null);}
 a.setCookie(newCookie);assert.equal((await (await a.req('/api/me')).json()).user.email,'alice@example.com');
 assert.equal((await a.req('/api/auth/password/login',{email:'alice@example.com',password:'test-password-123'})).status,401);
 assert.equal((await a.req('/api/auth/password/login',{email:'alice@example.com',password:'new-password-123'})).status,200);
 }finally{a.db.raw.close();}
});
test('legacy passwordless accounts need an existing authenticated session to set a password',async()=>{
 const a=app();try{const token='a'.repeat(64),t=Math.floor(Date.now()/1000);a.db.raw.prepare('INSERT INTO users (id,email,created_at) VALUES (?,?,?)').run('legacy-user','legacy@example.com',t);
 assert.equal((await login(a,'legacy@example.com')).status,401);
 assert.equal((await a.req('/api/auth/password/register',{email:'legacy@example.com',password:'takeover-password',confirmPassword:'takeover-password'})).status,409);
 a.db.raw.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,verified_at) VALUES (?,?,?,0)').run(await sha(token),'legacy-user',t+1000);a.setCookie('__Host-jitu='+token);
 assert.equal((await a.req('/api/auth/password/set',{password:'first-password-123',confirmPassword:'first-password-123'})).status,200);
 assert.equal(a.db.raw.prepare('SELECT id FROM users WHERE email=?').get('legacy@example.com').id,'legacy-user');
 assert.equal((await a.req('/api/auth/password/login',{email:'legacy@example.com',password:'first-password-123'})).status,200);
 }finally{a.db.raw.close();}
});
test('generation, idempotency, polling, private history and binary download',async()=>{const mock=mockUpstream(),a=app();try{await login(a);const idem=crypto.randomUUID();let r=await a.req('/api/tasks',params,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(r.status,202);const task=(await r.json()).task;assert.equal(task.status,'queued');r=await a.req('/api/tasks',params,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(r.status,200);assert.equal(mock.jobs.size,1);r=await a.req('/api/tasks',{...params,prompt:'different'},{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(r.status,409);r=await a.req(`/api/tasks/${task.id}`,undefined,{headers:keyHeaders});assert.equal((await r.json()).task.status,'running');r=await a.req(`/api/tasks/${task.id}`,undefined,{headers:keyHeaders});assert.equal((await r.json()).task.status,'succeeded');r=await a.req(`/api/tasks/${task.id}/images/0`,undefined,{headers:keyHeaders});assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.match(r.headers.get('content-disposition'),/attachment/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),PNG);assert.equal((await (await a.req('/api/tasks')).json()).tasks.length,1);await login(a,'bob@example.com');assert.equal((await (await a.req('/api/tasks')).json()).tasks.length,0);assert.equal((await a.req(`/api/tasks/${task.id}`,undefined,{headers:keyHeaders})).status,404);}finally{mock.restore();a.db.raw.close();}});
test('reference files forwarded as multipart; masks checked server-side',async()=>{const mock=mockUpstream(),a=app();try{await login(a);function form(mask=false){const f=new FormData();for(const [k,v] of Object.entries({...params,mode:mask?'mask':'edit'}))f.set(k,String(v));f.set('image',new File([PNG],'reference.png',{type:'image/png'}));if(mask)f.set('mask',new File([PNG],'mask.png',{type:'image/png'}));return f;}let r=await a.req('/api/tasks',form(),{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});assert.equal(r.status,202);assert(mock.calls.at(-1).opts.body instanceof FormData);assert.equal(mock.calls.at(-1).opts.body.get('async'),'true');r=await a.req('/api/tasks',form(true),{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});assert.equal(r.status,202);const bad=form(true);const larger=Buffer.from(PNG);larger.writeUInt32BE(2,16);bad.set('mask',new File([larger],'mask.png',{type:'image/png'}));r=await a.req('/api/tasks',bad,{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});assert.equal(r.status,400);assert.match((await r.json()).error,/完全相同/);const fake=form();fake.set('image',new File(['not png'],'fake.png',{type:'image/png'}));assert.equal((await a.req('/api/tasks',fake,{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}})).status,400);}finally{mock.restore();a.db.raw.close();}});

test('a filename cited in the prompt is preserved in the upstream attachment',async()=>{
 const mock=mockUpstream(),a=app();
 try{
  await login(a);
  const form=new FormData(),name='花朵.png',prompt='参考花朵.png的配色绘制插画';
  for(const [key,value] of Object.entries({...params,mode:'edit',prompt}))form.set(key,String(value));
  form.append('image[]',new File([PNG],name,{type:'image/png'}));
  form.append('image[]',new File([PNG],'uncited.png',{type:'image/png'}));
  const response=await a.req('/api/tasks',form,{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});
  assert.equal(response.status,202);
  const forwarded=mock.calls.at(-1).opts.body;
  assert.equal(forwarded.get('prompt'),prompt);
  assert.deepEqual(forwarded.getAll('image[]').map(file=>file.name),[name,'reference-1.png']);
 }finally{mock.restore();a.db.raw.close();}
});

test('independent conversations preserve settings, legacy history and account isolation',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const conversationId=crypto.randomUUID(),secondId=crypto.randomUUID();const settings={ratio:'custom',customRatioWidth:7,customRatioHeight:5,resolution:2048,count:1,model:params.model,mode:'text'};
 const post=async(cid,prompt)=>{const res=await a.req('/api/tasks',{...params,conversationId:cid,prompt,size:'2048x1464',uiSettings:settings},{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});assert.equal(res.status,202);return (await res.json()).task};
 const first=await post(conversationId,'第一轮');await post(secondId,'另一个会话');await post(conversationId,'第二轮');assert.equal(mock.jobs.size,3);assert.equal(first.conversationId,conversationId);assert.deepEqual(first.uiSettings,settings);
 let list=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(list.filter(t=>t.conversationId===conversationId).length,2);
 const conversations=(await (await a.req('/api/conversations')).json()).conversations;assert.equal(conversations.length,2);assert.deepEqual(conversations.find(c=>c.id===conversationId).settings,settings);
 const rename=await createHandler({}).fetch(new Request(origin+'/api/conversations/'+conversationId,{method:'PATCH',headers:{origin,cookie:a.getCookie(),'Content-Type':'application/json'},body:JSON.stringify({title:'重命名后的会话'})}),a.env,{});assert.equal(rename.status,200);
 // Old records keep their own ID as a virtual conversation until continued.
 const legacyId=crypto.randomUUID();a.db.raw.prepare('UPDATE tasks SET conversation_id=NULL WHERE id=?').run(first.id);a.db.raw.prepare('UPDATE tasks SET id=? WHERE id=?').run(legacyId,first.id);
 list=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(list.find(t=>t.id===legacyId).conversationId,legacyId);await post(legacyId,'接着旧作品创作');assert.equal(a.db.raw.prepare('SELECT conversation_id FROM tasks WHERE id=?').get(legacyId).conversation_id,legacyId);
 await login(a,'other@example.com');assert.equal((await (await a.req('/api/conversations')).json()).conversations.length,0);assert.equal((await a.req('/api/tasks',{...params,conversationId},{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}})).status,404);
 }finally{mock.restore();a.db.raw.close()}
});

test('documented errors retain HTTP status, API code, reason and redacted original message',async()=>{
 const {explainUpstreamError,DOCUMENTED_HTTP_ERRORS}=await import('../worker/core.js');
 for(const status of [400,401,402,403,404,409,410,413,415,502,503]){const info=explainUpstreamError({error:{code:'provider_specific_code',message:'detail sk-sensitive-secret'}},status);assert.equal(info.httpStatus,status);assert.equal(info.reason,DOCUMENTED_HTTP_ERRORS[status]);assert.equal(info.code,'provider_specific_code');assert.equal(info.unknownCode,true);assert(!info.upstreamMessage.includes('sk-sensitive-secret'));assert.equal(info.matchedBy,'http_status')}
 const code=explainUpstreamError({error:{code:'upstream_error',message:'生成失败',request_id:15}});assert.equal(code.matchedBy,'code');assert.match(code.reason,/费用已退回/);assert.equal(code.requestId,'15');
 const unknown=explainUpstreamError({error:{code:'new_vendor_code',message:'新的错误'}});assert.equal(unknown.matchedBy,null);assert.match(unknown.reason,/未收录/);assert.equal(unknown.upstreamMessage,'新的错误');assert.equal(explainUpstreamError({detail:'格式不正确'},400).upstreamMessage,'格式不正确');assert.doesNotThrow(()=>explainUpstreamError({error:{message:123}},400));
});

test('submission and asynchronous failure details survive subsequent history reads',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);let res=await a.req('/api/tasks',{...params,prompt:'QA_FAIL_BALANCE'},{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});assert.equal(res.status,402);const failed=await res.json();assert.equal(failed.errorInfo.code,'insufficient_quota');assert.match(failed.errorInfo.reason,/余额不足/);
 let history=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(history[0].errorInfo.code,'insufficient_quota');assert.equal(history[0].errorInfo.httpStatus,402);
 res=await a.req('/api/tasks',{...params,prompt:'QA_ASYNC_FAIL'},{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});const task=(await res.json()).task;res=await a.req('/api/tasks/'+task.id,undefined,{headers:keyHeaders});const data=await res.json();assert.equal(data.task.status,'failed');assert.equal(data.task.errorInfo.code,'upstream_error');assert.equal(data.task.errorInfo.matchedBy,'code');
 history=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(history.find(t=>t.id===task.id).errorInfo.code,'upstream_error');
 }finally{mock.restore();a.db.raw.close()}
});

test('ratio to pixel conversion supports 9:16, custom proportions and rejects unusable dimensions',async()=>{
 const {requestedSize}=await import('../public/parameters.js');assert.equal(requestedSize({ratio:'9:16',resolution:2048}).size,'1152x2048');assert.equal(requestedSize({ratio:'custom',customRatioWidth:7,customRatioHeight:5,resolution:2048}).size,'2048x1464');assert.equal(requestedSize({ratio:'custom',customRatioWidth:1.5,customRatioHeight:1,resolution:4096}).size,'4096x2728');
 for(const [w,h] of [[0,1],[-1,1],[NaN,1],[1,Infinity],[10000,1]])assert.throws(()=>requestedSize({ratio:'custom',customRatioWidth:w,customRatioHeight:h,resolution:1024}));
});

test('original references and mask are saved before generation and restored with owner-only access',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const f=new FormData();for(const [k,v]of Object.entries({...params,mode:'mask'}))f.set(k,String(v));f.append('image[]',new File([PNG],'original-one.png',{type:'image/png'}));f.append('image[]',new File([PNG],'original-two.png',{type:'image/png'}));f.set('mask',new File([PNG],'original-mask.png',{type:'image/png'}));const idem=crypto.randomUUID();
 let res=await a.req('/api/tasks',f,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(res.status,202);const task=(await res.json()).task;assert.equal(task.references.length,3);assert.deepEqual(task.references.map(r=>r.kind),['image','image','mask']);assert.deepEqual(task.references.map(r=>r.name),['original-one.png','original-two.png','original-mask.png']);assert.equal(a.env.BUCKET.objects.size,3);assert(!JSON.stringify(task.references).includes('references/'));assert(!JSON.stringify(task.references).includes('key'));
 const ownerCookie=a.getCookie();for(let i=0;i<3;i++){res=await a.req(`/api/tasks/${task.id}/references/${i}`);assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'image/png');assert.equal(res.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await res.arrayBuffer()),PNG)}
 // An original remains available independently of the upstream result's 12-hour retention.
 a.db.raw.prepare('UPDATE tasks SET created_at=? WHERE id=?').run(1,task.id);assert.equal((await a.req(`/api/tasks/${task.id}/references/0`)).status,200);
 const history=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(history[0].references[2].kind,'mask');
 assert.equal((await a.req(`/api/tasks/${task.id}/references/17`)).status,404);
 await login(a,'reference-other@example.com');assert.equal((await a.req(`/api/tasks/${task.id}/references/0`)).status,404);a.setCookie('');assert.equal((await a.req(`/api/tasks/${task.id}/references/0`)).status,401);a.setCookie(ownerCookie);
 // Same submission does not create extra reference objects or upstream jobs.
 res=await a.req('/api/tasks',f,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(res.status,200);assert.equal(a.env.BUCKET.objects.size,3);assert.equal(mock.jobs.size,1);
 }finally{mock.restore();a.db.raw.close()}
});

test('reference storage failure prevents paid upstream calls and preserves the original submission for retry',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const f=new FormData();for(const [k,v]of Object.entries({...params,mode:'edit'}))f.set(k,String(v));f.set('image',new File([PNG],'reference.png',{type:'image/png'}));const idem=crypto.randomUUID();a.env.BUCKET={async put(){throw new Error('storage unavailable')}};
 let res=await a.req('/api/tasks',f,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(res.status,503);assert.match((await res.json()).error,/尚未提交生图请求/);assert.equal(mock.calls.length,0);let history=(await (await a.req('/api/tasks')).json()).tasks;assert.equal(history[0].status,'unknown');assert.equal(history[0].references.length,0);
 a.env.BUCKET=mockBucket();res=await a.req('/api/tasks',f,{headers:{...keyHeaders,'idempotency-key':idem}});assert.equal(res.status,202);const task=(await res.json()).task;assert.equal(task.references.length,1);assert.equal(mock.jobs.size,1);
 }finally{mock.restore();a.db.raw.close()}
});

test('API profiles encrypt secrets, persist selection and use the original API after switching',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const add=async(name,key)=>{const r=await a.req('/api/api-profiles',{name,key});assert.equal(r.status,201);const data=await r.json();assert(!JSON.stringify(data).includes(key));return data.profile};const keyA='sk-jitu-profile-a-only',keyB='sk-jitu-profile-b-only';const first=await add('主 API',keyA);const second=await add('备用 API',keyB);
 const stored=a.db.raw.prepare('SELECT encrypted_key FROM api_profiles WHERE id=?').get(first.id).encrypted_key;assert(!stored.includes(keyA));assert.match(stored,/^[a-f0-9]{24}:[a-f0-9]+$/);
 const listed=await (await a.req('/api/api-profiles')).json();assert.equal(listed.profiles.length,2);assert.equal(listed.selectedId,second.id);assert(!JSON.stringify(listed).includes(keyA));assert(!JSON.stringify(listed).includes('encrypted_key'));assert(!JSON.stringify(listed).includes('key_hash'));
 let r=await a.req('/api/tasks',params,{headers:{'x-api-profile':first.id,'idempotency-key':crypto.randomUUID()}});assert.equal(r.status,202);const task=(await r.json()).task;assert.equal(task.apiProfileId,first.id);assert.equal(mock.calls.at(-1).opts.headers.Authorization,'Bearer '+keyA);
 r=await a.req('/api/tasks/'+task.id,undefined,{headers:{'x-api-profile':second.id}});assert.equal(r.status,200);assert.equal(mock.calls.at(-1).opts.headers.Authorization,'Bearer '+keyA);
 await a.req('/api/api-profiles/'+first.id,undefined,{method:'DELETE'});r=await a.req('/api/tasks/'+task.id,undefined,{headers:{'x-api-profile':second.id}});assert.equal(r.status,422);await add('重新添加原 API',keyA);r=await a.req('/api/tasks/'+task.id,undefined,{headers:{'x-api-profile':second.id}});assert.equal(r.status,200);assert.equal(mock.calls.at(-1).opts.headers.Authorization,'Bearer '+keyA);
 await login(a,'profiles-other@example.com');assert.equal((await (await a.req('/api/api-profiles')).json()).profiles.length,0);assert.equal((await a.req('/api/api-profiles/'+second.id,{})).status,404);assert.equal((await a.req('/api/api-profiles/'+second.id,undefined,{method:'DELETE'})).status,404);assert.equal((await a.req('/api/tasks',params,{headers:{'x-api-profile':second.id,'idempotency-key':crypto.randomUUID()}})).status,422);
 }finally{mock.restore();a.db.raw.close()}
});

test('onboarding is remembered per account and encrypted API data cannot be read with another vault key',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);assert.equal((await (await a.req('/api/me')).json()).user.onboardingCompleted,false);assert.equal((await a.req('/api/onboarding/complete',{})).status,200);assert.equal((await (await a.req('/api/me')).json()).user.onboardingCompleted,true);let r=await a.req('/api/api-profiles',{name:'test',key:'sk-jitu-encrypted-only'});const profile=(await r.json()).profile;a.env.API_VAULT_KEY='2'.repeat(64);r=await a.req('/api/models',undefined,{headers:{'x-api-profile':profile.id}});assert.equal(r.status,503);assert.equal(mock.calls.length,0);a.env.API_VAULT_KEY='1'.repeat(64);assert.equal((await a.req('/api/models',undefined,{headers:{'x-api-profile':profile.id}})).status,200);await login(a,'new-guide@example.com');assert.equal((await (await a.req('/api/me')).json()).user.onboardingCompleted,false);
 }finally{mock.restore();a.db.raw.close()}
});

test('conversation pinning, renaming and deletion persist without resurrecting removed history',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const cid=crypto.randomUUID();const form=new FormData();for(const [k,v]of Object.entries({...params,mode:'edit',conversationId:cid}))form.set(k,String(v));form.set('image',new File([PNG],'delete-reference.png',{type:'image/png'}));let r=await a.req('/api/tasks',form,{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}});const task=(await r.json()).task;assert.equal(a.env.BUCKET.objects.size,1);
 r=await a.req('/api/conversations/'+cid,{pinned:true},{method:'PATCH'});assert.equal(r.status,200);r=await a.req('/api/conversations/'+cid,{title:'置顶的创作'},{method:'PATCH'});assert.equal(r.status,200);let list=(await (await a.req('/api/conversations')).json()).conversations;assert.equal(list[0].pinned,true);assert.equal(list[0].title,'置顶的创作');const owner=a.getCookie();
 await login(a,'menu-other@example.com');assert.equal((await a.req('/api/conversations/'+cid,{pinned:true},{method:'PATCH'})).status,404);assert.equal((await a.req('/api/conversations/'+cid,undefined,{method:'DELETE'})).status,404);a.setCookie(owner);
 r=await a.req('/api/conversations/'+cid,undefined,{method:'DELETE'});assert.equal(r.status,200);assert.equal(a.env.BUCKET.objects.size,0);assert.equal((await (await a.req('/api/conversations')).json()).conversations.length,0);assert.equal((await (await a.req('/api/tasks')).json()).tasks.length,0);assert.equal((await a.req('/api/tasks/'+task.id,undefined,{headers:keyHeaders})).status,404);assert.equal((await a.req(`/api/tasks/${task.id}/references/0`)).status,404);assert.equal((await a.req('/api/tasks',{...params,conversationId:cid},{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}})).status,404);assert.equal((await a.req('/api/conversations/'+cid,{title:'试图恢复'},{method:'PATCH'})).status,404);
 const empty=crypto.randomUUID();assert.equal((await a.req('/api/conversations',{id:empty,title:'空会话',pinned:true})).status,201);list=(await (await a.req('/api/conversations')).json()).conversations;assert.equal(list[0].pinned,true);
 }finally{mock.restore();a.db.raw.close()}
});

test('failed reference cleanup keeps deleted conversations inaccessible and retries on list refresh',async()=>{
 const mock=mockUpstream(),a=app();try{await login(a);const form=new FormData();for(const[k,v]of Object.entries({...params,mode:'edit'}))form.set(k,String(v));form.set('image',new File([PNG],'cleanup.png',{type:'image/png'}));const task=(await (await a.req('/api/tasks',form,{headers:{...keyHeaders,'idempotency-key':crypto.randomUUID()}})).json()).task;const remove=a.env.BUCKET.delete;a.env.BUCKET.delete=async()=>{throw Error('temporary storage failure')};const r=await a.req('/api/conversations/'+task.conversationId,undefined,{method:'DELETE'});assert.equal((await r.json()).cleanupPending,true);assert.equal((await a.req('/api/tasks/'+task.id,undefined,{headers:keyHeaders})).status,404);a.env.BUCKET.delete=remove;await a.req('/api/conversations');assert.equal(a.env.BUCKET.objects.size,0);assert.equal(a.db.raw.prepare('SELECT count(*) as n FROM tasks').get().n,0);
 }finally{mock.restore();a.db.raw.close()}
});

test('canvas uploads, layout patches, ownership, quota and deletion',async()=>{
 const a=app();await login(a);
 const id=crypto.randomUUID(),assetId=crypto.randomUUID(),path='/api/canvas/'+id;
 assert.equal((await a.req('/api/conversations',{id,title:'Canvas'})).status,201);
 const form=new FormData();form.set('file',new File([PNG],'local.png',{type:'image/png'}));form.set('x','-20');form.set('y','35');
 assert.equal((await a.req(path+'/'+assetId,form)).status,201);
 assert.equal((await a.req(path+'/'+assetId,form)).status,200);
 const key='asset:'+assetId,box={x:30,y:0,w:260,hidden:false};
 assert.equal((await a.req(path,{[key]:box},{method:'PATCH'})).status,200);
 assert.equal((await a.req(path,{view:{x:-20,y:40,zoom:.5}},{method:'PATCH'})).status,200);
 const board=await (await a.req(path)).json();
 assert.deepEqual(board.layout[key],box);assert.equal(board.assets.length,1);assert.equal(board.assets[0].x,-20);
 assert.deepEqual(Buffer.from(await (await a.req(path+'/'+assetId)).arrayBuffer()),PNG);
 const ownerCookie=a.getCookie();await login(a,'other@example.com');
 assert.equal((await a.req(path)).status,404);assert.equal((await a.req(path+'/'+assetId)).status,404);
 assert.equal((await a.req(path,{keys:[key]},{method:'DELETE'})).status,404);
 a.setCookie(ownerCookie);
 const deleted=await a.req(path,{keys:[key]},{method:'DELETE'});
 assert.equal(deleted.status,200);
 assert.deepEqual((await deleted.json()).layout[key],{deleted:true,hidden:true});
 assert.equal(a.env.BUCKET.objects.size,0);
 assert.equal((await a.req(path+'/'+assetId,form)).status,404);
 assert.deepEqual((await (await a.req(path)).json()).assets,[]);
 assert.equal((await a.req('/api/conversations/'+id,undefined,{method:'DELETE'})).status,200);
 assert.equal(a.env.BUCKET.objects.size,0);
 assert.equal((await a.req(path+'/'+assetId)).status,404);
});

test('canvas persists selected media versions and independently stored text revisions',async()=>{
 const a=app();
 try{
  await login(a);
  const id=crypto.randomUUID(),request=crypto.randomUUID(),versionId=crypto.randomUUID();
  const path='/api/canvas/'+id,image='node:'+crypto.randomUUID(),text='node:'+crypto.randomUUID();
  const revision='version:'+versionId,oldTask='task:'+request;
  const frame={x:30,y:40,w:320},ref={key:image,media:{url:'/api/tasks/'+crypto.randomUUID()+'/images/2',type:'image/png',name:'参考图'}};
  assert.equal((await a.req('/api/conversations',{id,title:'画布版本'})).status,201);
  const layout={
   [image]:{...frame,kind:'image',title:'图片',prompt:'当前图片',inputs:[],versionId:request+':2'},
   [text]:{...frame,kind:'text',title:'文本',prompt:'当前正文',inputs:[image],versionId},
   [revision]:{...frame,hidden:true,historyOwner:text,kind:'text',title:'文本',prompt:'历史正文',generationPrompt:'历史提示词',inputs:[image],textReferences:[ref],settings:{textModel:'gpt-6.2-sol',textMaxTokens:40}},
   [oldTask]:{...frame,hidden:true,historyOwner:image}
  };
  assert.equal((await a.req(path,layout,{method:'PATCH'})).status,200);
  const saved=(await (await a.req(path)).json()).layout;
  assert.equal(saved[image].versionId,request+':2');
  assert.equal(saved[text].versionId,versionId);
  assert.deepEqual(saved[revision],layout[revision]);
  assert.deepEqual(saved[oldTask],layout[oldTask]);
  const removed=await a.req(path,{keys:[text]},{method:'DELETE'});
  assert.equal(removed.status,200);
  assert.deepEqual((await removed.json()).layout[revision],{deleted:true,hidden:true});
  assert.equal((await (await a.req(path)).json()).layout[image].versionId,request+':2');
 }finally{a.db.raw.close();}
});

test('saved canvas workflows preserve node references and are private to their owner',async()=>{
 const a=app();await login(a);
 const created=await a.req('/api/canvas-library',{title:'参考生图到视频',kind:'workflow'});
 assert.equal(created.status,201);
 const {id}=await created.json(),path='/api/canvas/'+id;
 const text='node:'+crypto.randomUUID(),image='node:'+crypto.randomUUID(),video='node:'+crypto.randomUUID();
 const node=(kind,x,prompt,inputs)=>({kind,title:kind,x,y:20,w:320,prompt,inputs});
 const mention={key:image,name:'海报.png'};
 const notes={source:'ignored',...mention};
 const nodes={[text]:node('text',0,'蓝色背景',[]),[image]:node('image',380,'绘制海报',[text]),[video]:{...node('video',760,'以海报.png为首帧，镜头左移',[image]),mentions:[notes]}};
 assert.equal((await a.req(path,nodes,{method:'PATCH'})).status,200);
 const {layout}=await (await a.req(path)).json();
 assert.deepEqual(layout[image].inputs,[text]);
 assert.deepEqual(layout[video].inputs,[image]);
 assert.deepEqual(layout[video].mentions,[mention]);
 const result='node:'+crypto.randomUUID(),request=crypto.randomUUID();
 const resultNode={...node('image',1150,'重新绘制海报',[text]),generatedFrom:image,request};
 assert.equal((await a.req(path,{[result]:resultNode},{method:'PATCH'})).status,200);
 const updated=(await (await a.req(path)).json()).layout;
 assert.deepEqual(updated[result],{...resultNode,hidden:false});
 assert.deepEqual(updated[image],layout[image]);
 const edited={...layout[video],prompt:'镜头左移'};
 assert.equal((await a.req(path,{[video]:edited},{method:'PATCH'})).status,200);
 assert.equal((await (await a.req(path)).json()).layout[video].mentions,undefined);
 assert.equal(layout[text].prompt,'蓝色背景');
 assert.deepEqual((await (await a.req('/api/canvas-library')).json()).items,[{id,title:'参考生图到视频',kind:'workflow'}]);
 assert.deepEqual((await (await a.req('/api/conversations')).json()).conversations,[]);
 const cookie=a.getCookie();await login(a,'other@example.com');
 assert.deepEqual((await (await a.req('/api/canvas-library')).json()).items,[]);
 assert.equal((await a.req(path)).status,404);
 a.setCookie(cookie);
 assert.equal((await a.req('/api/conversations/'+id,undefined,{method:'DELETE'})).status,200);
 assert.deepEqual((await (await a.req('/api/canvas-library')).json()).items,[]);
});
