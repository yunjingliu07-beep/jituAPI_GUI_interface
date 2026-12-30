import {DEFAULT_TEXT_MAX_TOKENS,JITU_IMAGE_MODELS,JITU_VIDEO_REFERENCE_FIELDS,JITU_VIDEO_UPLOAD_LIMIT,MAGI_2_5,MAGI_LINK_FIELDS,MAGI_LINK_LIMIT,MAGI_SEED_MAX,MAGI_VIDEO_MODES,NANO_BANANA_3,TEXT_IMAGE_LIMIT,TEXT_NODE_CONTENT_LIMIT,imageResolutionValue,jituReferenceFormat,jituVideoDelivery,jituVideoModel,magiVideoLinks,magiVideoMediaError,nanoBananaOptions,nanoBananaResolutions,nanoBananaTasks,toapisModel,videoRatiosForMode} from '../public/providers.js';
const TOAPIS = 'https://api.toapis.cn';
const UPSTREAM = 'https://www.jituapi.cn';
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const LIMIT = 50 * 1024 * 1024;
const RESULT_IMAGE_LIMIT = 64 * 1024 * 1024;
const VIDEO_STATUSES = {queued:'queued',pending:'queued',running:'running',processing:'running',in_progress:'running',completed:'succeeded',succeeded:'succeeded',failed:'failed',cancelled:'failed',canceled:'failed',expired:'expired',unknown:'unknown'};
const VIDEO_UNKNOWN = '即图尚未确认这次视频提交，费用可能仍处于预占状态。请在即图控制台核对，避免重复提交。';
// 即图 documents a 90-minute delivery deadline after acceptance.
const JITU_VIDEO_REFERENCE_TTL = 95 * 60;
const jituVideoReferencePath = /^\/api\/jitu-video-references\/([a-f0-9-]{36})\/(\d{1,2})\.([a-z]+)$/;
const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);
const uid = () => crypto.randomUUID();
export class AppError extends Error { constructor(message, status = 400, details = null) { super(message); this.status = status; this.details = details; } }
const assert = (condition, message, status = 400) => { if (!condition) throw new AppError(message, status); };
const hex = b => [...new Uint8Array(b)].map(v => v.toString(16).padStart(2, '0')).join('');
const unhex = s => new Uint8Array(s.match(/../g).map(v => parseInt(v, 16)));
export const sha = async text => hex(await crypto.subtle.digest('SHA-256', typeof text === 'string' ? enc.encode(text) : text));
function randomToken(bytes = 32) { return hex(crypto.getRandomValues(new Uint8Array(bytes))); }
export async function passwordHash(password, salt = randomToken(16)) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return `pbkdf2:100000:${salt}:${hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: 100000 }, key, 256))}`;
}
export async function passwordMatches(password, stored) {
  if (!stored || !/^pbkdf2:100000:[a-f0-9]{32}:[a-f0-9]{64}$/.test(stored)) return false;
  const computed = await passwordHash(password, stored.split(':')[2]);
  let result = 0; for (let i = 0; i < computed.length; i++) result |= computed.charCodeAt(i) ^ stored.charCodeAt(i);
  return result === 0;
}
function validatePassword(p) { assert(typeof p === 'string' && p.length >= 10 && p.length <= 128, '密码请使用 10 至 128 个字符。'); }
export function validEmail(raw) { const email = String(raw || '').trim().toLowerCase(); assert(email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), '请填写有效的邮箱地址。'); return email; }
function safeMessage(value, fallback) { const s = typeof value === 'string' ? value : value?.message; return typeof s==='string'&&s ? s.replace(/sk-[A-Za-z0-9_-]+/g, '[密钥已隐藏]').replace(/https?:\/\/[^\s/"'<>]+\/api\/jitu-video-references\/[^\s"'<>]+/g, '[参考图链接已隐藏]').slice(0, 600) : fallback; }
function json(data, status = 200, headers = {}) { return new Response(JSON.stringify(data), {status, headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}}); }
async function bodyJSON(req, max = 16384) { assert(Number(req.headers.get('content-length') || 0) <= max,'提交内容过大。',413); const text = await new Response(limitedBody(req.body,max)).text(); assert(enc.encode(text).length <= max,'提交内容过大。',413); try { return JSON.parse(text); } catch { throw new AppError('提交内容无法读取，请刷新页面重试。'); } }
function limitedBody(body,max) { if(!body)return null;let bytes=0;return body.pipeThrough(new TransformStream({transform(chunk,controller){bytes+=chunk.byteLength;if(bytes>max)throw new AppError('提交内容过大，请减少图片或文字。',413);controller.enqueue(chunk);}})); }
const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();
async function rate(db, key, maximum, seconds) {
  const t = now(); const row = await one(db, 'INSERT INTO rate_limits (key,count,reset_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<=? THEN ? ELSE reset_at END RETURNING count,reset_at', key, t+seconds, t, t, t+seconds);
  assert(row.count <= maximum, `操作太频繁，请在 ${Math.max(1,row.reset_at-t)} 秒后重试。`,429);
}
function mailReady(env) { return !!(env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()); }
function requireMail(env) { assert(mailReady(env),'邮件服务尚未配置完成，请稍后重试。',503); }
async function codeHash(env,id,email,purpose,code) {
  const key=await crypto.subtle.importKey('raw',unhex(env.API_VAULT_KEY||''),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify([id,email,purpose,code]))));
}
function newEmailCode() {
  // Rejection sampling keeps all six-digit codes equally likely.
  const values=new Uint32Array(1);do{crypto.getRandomValues(values);}while(values[0]>=4294000000);
  return String(values[0]%1000000).padStart(6,'0');
}
async function sendEmailCode(env,email,purpose,ip) {
  requireMail(env);assert(/^[a-f0-9]{64}$/.test(env.API_VAULT_KEY||''),'账号服务尚未就绪，请稍后重试。',503);
  await rate(env.DB,`mail-ip:${ip}`,20,3600);
  await rate(env.DB,`mail-hour:${await sha(email)}`,5,3600);
  await rate(env.DB,`mail-cooldown:${await sha(email)}`,1,60);
  const account=await one(env.DB,'SELECT id FROM users WHERE email=?',email);
  const result={ok:true,message:'如果该邮箱符合条件，验证码将发送到邮箱，请检查收件箱和垃圾邮件。',retryAfter:60};
  if((purpose==='register'&&account)||(purpose==='reset'&&!account))return result;
  const id=uid(),code=newEmailCode(),t=now();
  await run(env.DB,'DELETE FROM email_codes WHERE (email=? AND purpose=?) OR (expires_at>0 AND expires_at<=?) OR (expires_at=0 AND created_at<?)',email,purpose,t,t-120);
  await run(env.DB,'INSERT INTO email_codes (id,email,purpose,code_hash,expires_at,created_at) VALUES (?,?,?,?,0,?)',id,email,purpose,await codeHash(env,id,email,purpose,code),t);
  const action=purpose==='register'?'注册账号':'重设密码';
  try {
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`email-code/${id}`},body:JSON.stringify({from:env.EMAIL_FROM,to:[email],subject:`image meow · ${action}验证码`,text:`你正在${action}。\n\n验证码：${code}\n\n验证码 10 分钟内有效，仅可使用一次。请勿向任何人透露。重新发送后，旧验证码失效。若非本人操作，请忽略此邮件。`,html:`<div lang="zh-CN"><h2>image meow · ${action}</h2><p>你的验证码：</p><p style="font-size:32px;letter-spacing:6px;font-weight:bold">${code}</p><p>10 分钟内有效，仅可使用一次。请勿向任何人透露。</p><p>重新发送后，旧验证码失效。若非本人操作，请忽略此邮件。</p></div>`}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    if(!response.ok||typeof data.id!=='string'||!data.id)throw new Error('Mail rejected');
    await run(env.DB,'UPDATE email_codes SET expires_at=? WHERE id=?',now()+600,id);
  } catch {
    await run(env.DB,'DELETE FROM email_codes WHERE id=?',id);
    throw new AppError('验证码暂时无法发送，请稍后重试；若持续失败，请联系站长检查邮件服务。',502);
  }
  return result;
}
async function consumeEmailCode(env,email,purpose,code,ip) {
  requireMail(env);assert(typeof code==='string'&&/^\d{6}$/.test(code),'请输入邮件中的 6 位验证码。');
  await rate(env.DB,`code-check-ip:${ip}`,30,900);
  const row=await one(env.DB,'UPDATE email_codes SET attempts=attempts+1 WHERE id=(SELECT id FROM email_codes WHERE email=? AND purpose=? ORDER BY created_at DESC LIMIT 1) AND expires_at>? AND attempts<5 RETURNING *',email,purpose,now());
  assert(row,'验证码无效、已过期或尝试次数过多，请重新获取。');
  const consumed=await one(env.DB,'DELETE FROM email_codes WHERE id=? AND code_hash=? AND expires_at>? AND attempts<=5 RETURNING id',row.id,await codeHash(env,row.id,email,purpose,code),now());
  assert(consumed,'验证码不正确或已失效，请检查邮件。');
}
async function getSession(req, db) {
  const token = (req.headers.get('cookie') || '').match(/(?:^|;\s*)__Host-jitu=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return null;
  return one(db,'SELECT users.id,users.email,users.password_hash,users.onboarding_completed_at,users.selected_api_id,users.last_seen_release,users.role,sessions.verified_at,sessions.token_hash FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?',await sha(token),now());
}
async function sessionResponse(db, user, status = 200) {
  const token = randomToken(); const t = now();
  // Recheck the password version atomically: an in-flight old-password login must not
  // create a surviving session after a concurrent password reset has completed.
  const session=await one(db,'INSERT INTO sessions (token_hash,user_id,expires_at,verified_at) SELECT ?,id,?,0 FROM users WHERE id=? AND password_hash IS ? RETURNING token_hash',await sha(token),t+604800,user.id,user.password_hash||null);
  assert(session,'密码已更改，请使用新密码重新登录。',401);
  return json({user:publicUser(user)},status,{'Set-Cookie':`__Host-jitu=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=604800`});
}
function publicUser(user){return {email:user.email,role:user.role||'member',hasPassword:!!user.password_hash,onboardingCompleted:!!user.onboarding_completed_at,lastSeenRelease:user.last_seen_release||null};}
function validateAPIKey(raw){const key=String(raw||'').trim();assert(key.length>=12&&key.length<=512&&/^[\x21-\x7e]+$/.test(key),'请填写完整有效的 API 密钥。',422);return key;}
function keyFrom(req){return validateAPIKey(req.headers.get('x-jitu-key'));}
async function vaultKey(env){assert(/^[a-f0-9]{64}$/.test(env.API_VAULT_KEY||''),'API 密钥存储尚未就绪，请稍后重试。',503);return crypto.subtle.importKey('raw',unhex(env.API_VAULT_KEY),'AES-GCM',false,['encrypt','decrypt']);}
export async function encryptAPIKey(env,userId,profileId,key){const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(userId+':'+profileId)},await vaultKey(env),enc.encode(key));return hex(iv)+':'+hex(encrypted);}
async function decryptAPIKey(env,profile){try{const [iv,cipher]=profile.encrypted_key.split(':');const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(iv),additionalData:enc.encode(profile.user_id+':'+profile.id)},await vaultKey(env),unhex(cipher));return new TextDecoder().decode(bytes);}catch(e){if(e instanceof AppError)throw e;throw new AppError('这把 API 密钥暂时无法读取，请移除后重新添加。',503);}}
function publicAPIProfile(p){return {id:p.id,name:p.name,keyHint:p.key_hint,createdAt:p.created_at,provider:p.provider};}
function profileHash(provider,key){return sha(provider==='toapis'?'toapis:'+key:key);}
async function requestKey(req,env,user){
 const id=req.headers.get('x-api-profile');
 if(!id)return {key:keyFrom(req),profileId:null,provider:'jitu'};
 const profile=await one(env.DB,'SELECT * FROM api_profiles WHERE id=? AND user_id=?',id,user.id);
 assert(profile,'请选择当前账号中可用的 API。',422);
 return {key:await decryptAPIKey(env,profile),profileId:profile.id,provider:profile.provider};
}
async function taskKey(req,env,user,task){
 if(task.api_profile_id){
  const profile=await one(env.DB,'SELECT * FROM api_profiles WHERE id=? AND user_id=? AND provider=?',task.api_profile_id,user.id,task.provider);
  if(profile)return decryptAPIKey(env,profile);
 }
 if(task.api_key_hash){
  const profile=await one(env.DB,'SELECT * FROM api_profiles WHERE user_id=? AND provider=? AND key_hash=?',user.id,task.provider,task.api_key_hash);
  if(profile)return decryptAPIKey(env,profile);
 }
 const selected=await requestKey(req,env,user);
 assert(selected.provider===task.provider&&(!task.api_key_hash||await profileHash(selected.provider,selected.key)===task.api_key_hash),'这次任务需要原来的 API，请重新添加原密钥后查询。',422);
 return selected.key;
}
const taskConversationJoin='LEFT JOIN conversations c ON c.id=COALESCE(t.conversation_id,t.id) AND c.user_id=t.user_id';
const taskWorkspace="COALESCE(c.workspace,'canvas')";
async function visibleTask(env,user,id,workspace=null){
 const task=await one(env.DB,`SELECT t.* FROM tasks t ${taskConversationJoin}
   WHERE t.id=? AND t.user_id=? AND c.deleted_at IS NULL AND (? IS NULL OR ${taskWorkspace}=?)`,id,user.id,workspace,workspace);
 assert(task,'找不到这次创作记录。',404);
 return task;
}
const canvasKey=(owner,board,id)=>`canvas/${owner}/${board}/${id}`;
const graphKey=/^(?:asset|task|ref|node|version):[a-zA-Z0-9:-]{1,100}$/;
const mediaPath=/^\/api\/(?:canvas\/[a-f0-9-]{36}\/[a-f0-9-]{36}|tasks\/[a-f0-9-]{36}\/(?:images\/\d+|references\/\d+|video))$/;
function graphNodeData(value){
 const kinds=['image','text','video','audio','file','script','group'];
 assert(kinds.includes(value.kind)&&typeof value.title==='string'&&value.title.length<=180,'节点类型或名称无效');
 const promptLimit=value.kind==='text'?TEXT_NODE_CONTENT_LIMIT:value.kind==='video'?toapisModel(MAGI_2_5,'video').promptLimit*2:10000;
 assert(typeof value.prompt==='string'&&value.prompt.length<=promptLimit,'节点文字过长');
 const links=value.inputs||[];
 assert(Array.isArray(links)&&links.length<=80&&links.every(key=>typeof key==='string'&&graphKey.test(key)),'节点连接无效');
 const data={kind:value.kind,title:value.title,prompt:value.prompt,inputs:[...new Set(links)]};
 if(value.kind==='text'&&value.generationPrompt!=null){
  assert(typeof value.generationPrompt==='string'&&value.generationPrompt.length<=10000,'生成提示词过长。');
  data.generationPrompt=value.generationPrompt;
 }
 if(value.kind==='text'&&value.textReferences!=null){
  assert(Array.isArray(value.textReferences)&&value.textReferences.length<=TEXT_IMAGE_LIMIT,'文本历史参考图数量无效');
  data.textReferences=value.textReferences.map(ref=>{
   const media=ref?.media;
   assert(graphKey.test(ref?.key)&&mediaPath.test(media?.url)&&TYPES.has(media?.type),'文本历史参考图无效');
   return {key:ref.key,media:{url:media.url,type:media.type,name:String(media.name||'参考图').slice(0,180)}};
  });
 }
 if(value.kind==='image'&&value.textContent!=null){
  assert(typeof value.textContent==='string'&&value.textContent.length<=TEXT_NODE_CONTENT_LIMIT,'节点文字过长。');
  data.textContent=value.textContent;
 }
 if(value.customWidth===true&&['image','video','text'].includes(value.kind))data.customWidth=true;
 if(value.mentions!=null){
  assert(Array.isArray(value.mentions)&&value.mentions.length<=80&&value.mentions.every(item=>typeof item?.key==='string'&&graphKey.test(item.key)&&typeof item.name==='string'&&item.name.length>0&&item.name.length<=180),'画布引用无效');
  const prompt=value.kind==='text'?value.generationPrompt||'':value.prompt;
  const mentions=value.mentions.filter(item=>prompt.includes(item.name));
  if(mentions.length)data.mentions=[...new Map(mentions.map(({key,name,start})=>{
   const offset=Number.isInteger(start)&&start>=0&&prompt.startsWith(name,start)?start:null;
   return [JSON.stringify([key,name,offset]),offset==null?{key,name}:{key,name,start:offset}];
  })).values()];
 }
 if(value.group){assert(/^node:[a-f0-9-]{36}$/.test(value.group),'分组无效');data.group=value.group;}
 if(value.generatedFrom){
  assert(typeof value.generatedFrom==='string'&&graphKey.test(value.generatedFrom),'生成来源无效');
  data.generatedFrom=value.generatedFrom;
 }
 if(value.request){assert(/^[a-f0-9-]{36}$/.test(value.request),'任务编号无效');data.request=value.request;}
 if(value.kind==='video'&&value.videoVersion){
  assert(/^[a-f0-9-]{36}$/.test(value.videoVersion),'视频版本编号无效');data.videoVersion=value.videoVersion;
 }
 if(value.versionId!=null){
  assert(/^[a-f0-9-]{36}(?::(?:[0-9]|[12][0-9]))?$/.test(value.versionId),'节点版本编号无效');data.versionId=value.versionId;
 }
 if(value.kind==='image'&&value.generationMask!=null){
  assert(/^ref:[a-f0-9-]{36}:\d{1,2}$/.test(value.generationMask),'历史遮罩编号无效');data.generationMask=value.generationMask;
 }
 if(value.media){
  assert(mediaPath.test(value.media.url)&&(['image','video','audio'].includes(String(value.media.type).split('/')[0])||jituReferenceFormat({type:value.media.type})?.kind==='file'),'素材地址无效');
  data.media={url:value.media.url,type:String(value.media.type).slice(0,80),name:String(value.media.name||value.title).slice(0,180)};
 }
 if(value.settings)data.settings=JSON.parse(cleanSettings(value.settings));
 if(value.shots){
  assert(Array.isArray(value.shots)&&value.shots.length<=200,'分镜数量超限');
  data.shots=value.shots.map(s=>({text:String(s?.text||'').slice(0,5000),motion:String(s?.motion||'').slice(0,2000),seconds:Math.min(10,Math.max(1,Number(s?.seconds)||4))}));
 }
 return data;
}
async function nodeAssist(req,env,user){
 const token=String(req.headers.get('X-Node-Provider-Key')||'');
 assert(/^sk-[!-~]{10,508}$/.test(token),'请输入单独的 OpenAI API 密钥。',422);
 await rate(env.DB,'node-assist:'+user.id,15,60);
 const {kind,prompt,frames=[]}=await bodyJSON(req,5*1024*1024);
 assert(['speech','text','script','analysis'].includes(kind)&&typeof prompt==='string'&&prompt.trim()&&prompt.length<=30000,'请输入有效的生成内容。',422);
 assert(Array.isArray(frames)&&frames.length<=10&&frames.every(f=>typeof f==='string'&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(f)),'输入画面格式无效。',422);
 const speech=kind==='speech';
 const body=speech?{model:'tts-1',voice:'alloy',input:prompt,response_format:'mp3'}:{model:'gpt-4o-mini',messages:[{role:'user',content:[{type:'text',text:prompt},...frames.map(url=>({type:'image_url',image_url:{url}}))]}]};
 const response=await fetch('https://api.openai.com/v1/'+(speech?'audio/speech':'chat/completions'),{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(100000)});
 if(!response.ok)throw new AppError('OpenAI 未完成请求（HTTP '+response.status+'），请检查专用密钥、额度与模型权限。',422);
 if(speech)return new Response(response.body,{headers:{'Content-Type':'audio/mpeg','Cache-Control':'no-store'}});
 const out=await response.json();const text=out.choices?.[0]?.message?.content;assert(typeof text==='string'&&text.trim(),'模型未返回文本。',502);return json({text});
}
async function canvasLibrary(req,env,user){
 if(req.method==='GET'){
  const items=await env.DB.prepare("SELECT id,title,json_extract(canvas_layout,'$.library') AS kind FROM conversations WHERE user_id=? AND deleted_at IS NULL AND json_extract(canvas_layout,'$.library') IS NOT NULL ORDER BY updated_at DESC").bind(user.id).all();
  return json({items:items.results});
 }
 assert(req.method==='POST','不支持的操作',405);
 const data=await bodyJSON(req);assert(['asset','workflow'].includes(data.kind)&&typeof data.title==='string'&&data.title.trim()&&data.title.length<=60,'名称或类型无效。');
 const id=uid();return withStorageLock(env,user,async check=>{
  await enforceStorage(env,user,null,1024,check);
  await run(env.DB,'INSERT INTO conversations(id,user_id,title,canvas_layout,created_at,updated_at) VALUES(?,?,?,?,?,?)',id,user.id,data.title.trim(),JSON.stringify({library:data.kind}),now(),now());return json({id},201);
 });
}

async function cleanCanvasFiles(env,user,check){
 const rows=await env.DB.prepare('SELECT bucket,object_key FROM canvas_file_deletions WHERE user_id=?').bind(user.id).all();
 try{
  for(const kind of ['canvas','results']){
   const keys=rows.results.filter(row=>row.bucket===kind).map(row=>row.object_key);
   if(!keys.length)continue;
   const bucket=kind==='results'?resultsBucket(env):env.BUCKET;
   if(!bucket)return false;
   for(let offset=0;offset<keys.length;offset+=100){
    const batch=keys.slice(offset,offset+100);
    await check();await bucket.delete(batch);
    await run(env.DB,'DELETE FROM canvas_file_deletions WHERE user_id=? AND bucket=? AND object_key IN (SELECT value FROM json_each(?))',user.id,kind,JSON.stringify(batch));
   }
  }
  return true;
 }catch{return false;}
}

async function deleteCanvasNodes(req,env,user,id,layout,check){
 const {keys}=await bodyJSON(req,256*1024);
 assert(Array.isArray(keys)&&keys.length>0&&keys.every(key=>typeof key==='string'&&graphKey.test(key)),'请选择要删除的节点。');
 const nodes=new Set(keys),assets=new Set(),affected=new Map();
 const files={canvas:new Set(),results:new Set()},removedTaskIds=[],updatedTasks=[],deletedURLs=new Set();
 const rows=await env.DB.prepare('SELECT * FROM tasks WHERE user_id=? AND (conversation_id=? OR (conversation_id IS NULL AND id=?))').bind(user.id,id,id).all();
 const byId=new Map(rows.results.map(row=>[row.id,row]));
 for(const row of rows.results)if(row.idempotency_key)byId.set(row.idempotency_key,row);
 const uploads=await env.DB.prepare('SELECT id FROM canvas_assets WHERE user_id=? AND conversation_id=?').bind(user.id,id).all();
 const uploadIds=new Set(uploads.results.map(row=>row.id));
 const ownMediaPrefix='/api/canvas/'+id+'/';
 const deletedAssetLinks=new Set();
 for(const [key,entry] of Object.entries(layout)){
  if(key.startsWith('version:')&&nodes.has(entry.historyOwner))nodes.add(key);
 }
 function taskChange(row){
  if(!affected.has(row.id))affected.set(row.id,{task:row,images:new Set(),refs:new Set()});
  return affected.get(row.id);
 }
 for(const key of nodes){
  const [kind,uid,position]=key.split(':');
  const entry=layout[key],index=Number(position??0);
  if(kind==='asset'&&uploadIds.has(uid))assets.add(uid);
  if(entry?.media?.url?.startsWith(ownMediaPrefix))deletedAssetLinks.add(entry.media.url.slice(ownMediaPrefix.length));
  if(kind==='ref'){
   const task=byId.get(uid);
   if(task&&Number.isInteger(index)&&index>=0)taskChange(task).refs.add(index);
   if(!entry?.request)continue;
  }
  const task=byId.get(entry?.request||(kind==='task'?uid:undefined));
  // A submission may still be in flight when its canvas node is deleted.
  if(!task&&entry?.request)nodes.add('node:'+entry.request);
  if(task){
   const update=taskChange(task);
   if(task.mode==='video'||task.status!=='succeeded')update.whole=true;
   else if(Number.isInteger(index)&&index>=0&&index<(task.result_count||task.count))update.images.add(index);
  }
 }
 // Pasted nodes can own a hidden upload. Its bytes are shared only by other live aliases.
 for(const assetId of deletedAssetLinks){
  if(!uploadIds.has(assetId)||!layout['asset:'+assetId]?.hidden)continue;
  if(!Object.entries(layout).some(([key,node])=>!nodes.has(key)&&(!node.hidden||key.startsWith('version:')&&node.historyOwner)&&node.media?.url===ownMediaPrefix+assetId)){
   assets.add(assetId);nodes.add('asset:'+assetId);
  }
 }
 for(const assetId of assets){
  files.canvas.add(canvasKey(user.id,id,assetId));
  deletedURLs.add(ownMediaPrefix+assetId);
 }
 const statements=[];
 for(const {task,images,refs,whole} of affected.values()){
  const identifier=task.idempotency_key||task.id;
  const taskURL='/api/tasks/'+task.id;
  const count=task.result_count||task.count;
  const mask=[...images].reduce((value,index)=>value|(1<<index),task.deleted_result_mask);
  const removeTask=whole||(images.size>0&&mask===(1<<count)-1);
  const sourceRefs=taskReferences(task),sourceImages=taskResults(task);
  if(removeTask){
   removedTaskIds.push(task.id);
   nodes.add('task:'+identifier);
   if(task.idempotency_key)nodes.add('node:'+task.idempotency_key);
   for(const [key,node] of Object.entries(layout))if(node.request===task.idempotency_key&&task.idempotency_key)nodes.add(key);
   for(let index=1;index<count;index++)nodes.add('task:'+identifier+':'+index);
   if(task.mode==='video')deletedURLs.add(taskURL+'/video');
   for(let index=0;index<count;index++)deletedURLs.add(taskURL+'/images/'+index);
   statements.push(env.DB.prepare('DELETE FROM tasks WHERE id=? AND user_id=?').bind(task.id,user.id));
  }
  for(const ref of sourceRefs){
   if(!removeTask&&!refs.has(ref.index))continue;
   assert(ref.key.startsWith(`references/${user.id}/${task.id}/`),'图片归属信息不正确。',503);
   files.canvas.add(ref.key);deletedURLs.add(taskURL+'/references/'+ref.index);nodes.add('ref:'+task.id+':'+ref.index);
  }
  for(const image of sourceImages){
   if(!removeTask&&!images.has(image.index))continue;
   assert(image.key.startsWith(`generated/${user.id}/${task.id}/`),'图片归属信息不正确。',503);
   files.results.add(image.key);
  }
  for(const index of images)deletedURLs.add(taskURL+'/images/'+index);
  if(removeTask)continue;
  const references=sourceRefs.filter(ref=>!refs.has(ref.index));
  const results=sourceImages.filter(image=>!images.has(image.index));
  const ready=task.results_ready||Number(task.status==='succeeded'&&results.filter(image=>image.ready).length===resultIndices(task,mask).length);
  const changed={...task,reference_files:JSON.stringify(references),result_files:JSON.stringify(results),deleted_result_mask:mask,results_ready:ready};
  statements.push(env.DB.prepare('UPDATE tasks SET reference_files=?,result_files=?,deleted_result_mask=?,results_ready=? WHERE id=? AND user_id=?').bind(changed.reference_files,changed.result_files,mask,ready,task.id,user.id));
  updatedTasks.push(publicTask(changed));
 }

 const changedLayout=Object.create(null);
 for(const key of nodes){
  // Keep only the identifier so stale canvas saves cannot recreate a deleted node.
  changedLayout[key]=layout[key]={deleted:true,hidden:true};
 }
 for(const [key,node] of Object.entries(layout)){
  if(!node.kind||node.deleted)continue;
  const inputs=node.inputs.filter(input=>!nodes.has(input));
  const mentions=node.mentions?.filter(mention=>!nodes.has(mention.key));
  const group=nodes.has(node.group)?undefined:node.group;
  const origin=nodes.has(node.generatedFrom)?undefined:node.generatedFrom;
  const media=deletedURLs.has(node.media?.url)?undefined:node.media;
  const generationMask=nodes.has(node.generationMask)?undefined:node.generationMask;
  const textReferences=node.textReferences?.filter(ref=>!nodes.has(ref.key)&&!deletedURLs.has(ref.media.url));
  if(inputs.length!==node.inputs.length||mentions?.length!==node.mentions?.length||group!==node.group||origin!==node.generatedFrom||media!==node.media||generationMask!==node.generationMask||textReferences?.length!==node.textReferences?.length){
   changedLayout[key]=layout[key]={...node,inputs,mentions,group,generatedFrom:origin,media,generationMask,textReferences};
  }
 }
 if(assets.size)statements.push(env.DB.prepare('DELETE FROM canvas_assets WHERE user_id=? AND conversation_id=? AND id IN (SELECT value FROM json_each(?))').bind(user.id,id,JSON.stringify([...assets])));
 for(const [bucket,keys] of Object.entries(files)){
  if(keys.size)statements.push(env.DB.prepare('INSERT OR IGNORE INTO canvas_file_deletions (user_id,bucket,object_key) SELECT ?,?,value FROM json_each(?)').bind(user.id,bucket,JSON.stringify([...keys])));
 }
 statements.push(env.DB.prepare('UPDATE conversations SET canvas_layout=?,updated_at=? WHERE id=? AND user_id=?').bind(JSON.stringify(layout),now(),id,user.id));
 await check();await env.DB.batch(statements);
 const cleanupPending=!await cleanCanvasFiles(env,user,check);
 return json({layout:changedLayout,assetIds:[...assets],removedTaskIds,tasks:updatedTasks,cleanupPending});
}

const validCoordinate=n=>Number.isFinite(n)&&Math.abs(n)<=1e8;
async function handleCanvas(req,env,user,id,assetId){
 const findBoard=()=>one(env.DB,"SELECT canvas_layout FROM conversations WHERE user_id=? AND id=? AND deleted_at IS NULL AND workspace='canvas'",user.id,id);
 const board=await findBoard();
 if(!board){
  const legacy=await one(env.DB,'SELECT prompt FROM tasks WHERE user_id=? AND id=? AND conversation_id IS NULL',user.id,id);
  assert(legacy,'找不到这张画布。',404);
  await ensureConversation(env,user,'canvas',id,legacy.prompt);
 }
 const lookup=()=>one(env.DB,'SELECT id,name,type,size,x,y,ready FROM canvas_assets WHERE user_id=? AND conversation_id=? AND id=?',user.id,id,assetId);
 if(req.method==='GET'){
  if(!assetId){
   const assets=await env.DB.prepare('SELECT id,name,type,size,x,y FROM canvas_assets WHERE user_id=? AND conversation_id=? AND ready=1 ORDER BY rowid').bind(user.id,id).all();
   return json({layout:JSON.parse(board?.canvas_layout||'{}'),assets:assets.results});
  }
  const asset=await lookup();assert(asset?.ready,'素材不存在。',404);
  const headers={'Content-Type':asset.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'};
  if(asset.type.startsWith('application/'))headers['Content-Disposition']=`attachment; filename*=UTF-8''${encodeURIComponent(asset.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`;
  const range=req.headers.get('range');
  let offset=0,length=asset.size;
  if(range){
   const m=/^bytes=(\d*)-(\d*)$/.exec(range);
   if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+asset.size}});
   offset=m[1]?Number(m[1]):Math.max(0,asset.size-Number(m[2]));
   const end=m[1]&&m[2]?Math.min(Number(m[2]),asset.size-1):asset.size-1;
   if(offset>end||offset>=asset.size)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+asset.size}});
   length=end-offset+1;headers['Content-Range']=`bytes ${offset}-${end}/${asset.size}`;
  }
  const object=await env.BUCKET.get(canvasKey(user.id,id,assetId),range?{range:{offset,length}}:undefined);
  assert(object,'素材读取失败。',404);headers['Content-Length']=String(length);
  return new Response(object.body,{status:range?206:200,headers});
 }
 return withStorageLock(env,user,async check=>{
  const fresh=await findBoard();assert(fresh,'画布已移除。',404);
  if(!assetId&&req.method==='DELETE')return deleteCanvasNodes(req,env,user,id,Object.assign(Object.create(null),JSON.parse(fresh.canvas_layout||'{}')),check);
  if(!assetId&&req.method==='PATCH'){
   const patch=await bodyJSON(req,2*1024*1024);
   assert(patch&&typeof patch==='object'&&!Array.isArray(patch),'画布格式错误');
   const layout=Object.assign(Object.create(null),JSON.parse(fresh.canvas_layout||'{}'));
   for(const [key,v] of Object.entries(patch)){
    assert(key==='view'||graphKey.test(key),'无效素材');
    if(layout[key]?.deleted)continue;
    assert(v&&validCoordinate(v.x)&&validCoordinate(v.y),'坐标超出范围');
    if(key==='view'){assert(v.zoom>=0.05&&v.zoom<=5,'无效缩放');layout.view={x:v.x,y:v.y,zoom:v.zoom};}
    else{
     assert(Number.isFinite(v.w)&&v.w>=80&&v.w<=2000,'无效尺寸');
     const data=v.kind?graphNodeData(v):{};
     if(data.inputs)data.inputs=data.inputs.filter(input=>!layout[input]?.deleted);
     if(data.mentions)data.mentions=data.mentions.filter(mention=>!layout[mention.key]?.deleted);
     if(data.textReferences)data.textReferences=data.textReferences.filter(ref=>!layout[ref.key]?.deleted);
     for(const field of ['group','generatedFrom'])if(layout[data[field]]?.deleted)delete data[field];
     if(v.videoOwner!=null){
      assert(/^task:[a-f0-9-]{36}$/.test(key)&&/^node:[a-f0-9-]{36}$/.test(v.videoOwner),'视频版本归属无效');
      data.videoOwner=v.videoOwner;
     }
     if(v.historyOwner!=null){
      const ownerPattern=key.startsWith('version:')?/^(?:node|asset):[a-f0-9-]{36}$/:/^(?:node|task):[a-f0-9-]{36}$/;
      assert(/^(?:task|version):[a-f0-9-]{36}$/.test(key)&&ownerPattern.test(v.historyOwner),'节点版本归属无效');
      if(key.startsWith('version:'))assert(['text','script','audio'].includes(data.kind)&&v.hidden===true,'历史版本格式无效');
      data.historyOwner=v.historyOwner;
     }
     layout[key]={x:v.x,y:v.y,w:v.w,hidden:v.hidden===true,...data};
    }
   }
   const data=JSON.stringify(layout);assert(data.length<=2e6,'当前画布已满，请新建画布。',413);
   await enforceStorage(env,user,id,Math.max(0,data.length-(fresh.canvas_layout||'').length),check);
   await run(env.DB,'UPDATE conversations SET canvas_layout=?,updated_at=? WHERE id=? AND user_id=?',data,now(),id,user.id);
   return json({ok:true});
  }
  assert(assetId&&req.method==='POST','不支持的操作',405);
  assert(!JSON.parse(fresh.canvas_layout||'{}')['asset:'+assetId]?.deleted,'素材已删除。',404);
  const existing=await lookup();if(existing?.ready)return json({asset:existing});
  const max=40*1024*1024;
  const form=await new Response(limitedBody(req.body,max+8192),{headers:req.headers}).formData();
  const file=form.get('file'),x=Number(form.get('x')),y=Number(form.get('y'));
  assert(file?.size>0&&file.size<=max&&validCoordinate(x)&&validCoordinate(y),'文件大小或坐标无效。');
  if(TYPES.has(file.type))await checkFile(file);
  else{
   const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
   const signature=String.fromCharCode(...bytes);
   const sound=(file.type==='audio/mpeg'&&(signature.startsWith('ID3')||bytes[0]===255&&(bytes[1]&224)===224))||(['audio/wav','audio/x-wav'].includes(file.type)&&signature.startsWith('RIFF')&&signature.endsWith('WAVE'))||(file.type==='audio/ogg'&&signature.startsWith('OggS'))||(['audio/mp4','audio/x-m4a'].includes(file.type)&&signature.slice(4,8)==='ftyp')||(file.type==='audio/webm'&&[26,69,223,163].every((b,i)=>bytes[i]===b));
   const baseVideo=(file.type==='video/mp4'&&signature.slice(4,8)==='ftyp')||(file.type==='video/webm'&&[26,69,223,163].every((b,i)=>bytes[i]===b));
   const existingTypes=['audio/mpeg','audio/wav','audio/x-wav','audio/ogg','audio/mp4','audio/x-m4a','audio/webm','video/mp4','video/webm'];
   const otherFormat=!existingTypes.includes(file.type)&&jituReferenceFormat({type:file.type});
   assert(sound||baseVideo||otherFormat,'请选择支持的图片、视频、音频或文档。');
   if(otherFormat?.kind==='image')assert(file.size<=20*1024*1024,'每张图片不能超过 20 MiB。',413);
  }
  const usage=await storageUsage(env,user.id);
  assert(usage.bytes+file.size-(existing?.size||0)<=await accountStorageLimit(env,user),'个人空间不足，请先清理画布。',507);
  const key=canvasKey(user.id,id,assetId),name=file.name.slice(0,180);
  if(existing)assert(existing.size===file.size&&existing.type===file.type,'请重新拖入该素材。',409);
  else await run(env.DB,'INSERT INTO canvas_assets(id,conversation_id,user_id,name,type,size,x,y) VALUES(?,?,?,?,?,?,?,?)',assetId,id,user.id,name,file.type,file.size,x,y);
  try{
   await env.BUCKET.put(key,file,{httpMetadata:{contentType:file.type}});await check();
   await run(env.DB,'UPDATE canvas_assets SET ready=1 WHERE id=? AND user_id=?',assetId,user.id);
  }catch(error){
   await check();await env.BUCKET.delete(key);
   await run(env.DB,'DELETE FROM canvas_assets WHERE id=? AND user_id=? AND ready=0',assetId,user.id);
   throw error;
  }
  return json({asset:{id:assetId,name,type:file.type,size:file.size,x,y}},201);
 });
}

async function cleanDeletedConversation(env,user,id,check=async()=>{}){
 try{
  for(;;){
   const rows=await env.DB.prepare('SELECT * FROM tasks WHERE user_id=? AND (conversation_id=? OR (conversation_id IS NULL AND id=?)) LIMIT 100').bind(user.id,id,id).all();
   if(!rows.results.length)break;
   const keys=rows.results.flatMap(t=>taskReferences(t).map(r=>{assert(r.key.startsWith(`references/${user.id}/${t.id}/`),'图片归属信息不正确。',503);return r.key;}));
   if(keys.length){if(!env.BUCKET)return false;for(let i=0;i<keys.length;i+=100)await env.BUCKET.delete(keys.slice(i,i+100));}
   const generatedKeys=rows.results.flatMap(t=>taskResults(t).map(f=>{assert(f.key.startsWith(`generated/${user.id}/${t.id}/`),'图片归属信息不正确。',503);return f.key;}));
   if(generatedKeys.length){const bucket=resultsBucket(env);if(!bucket)return false;for(let i=0;i<generatedKeys.length;i+=100)await bucket.delete(generatedKeys.slice(i,i+100));}
   await check();
   await run(env.DB,`DELETE FROM tasks WHERE user_id=? AND id IN (${rows.results.map(()=>'?').join(',')})`,user.id,...rows.results.map(t=>t.id));
  }
  const media=await env.DB.prepare('SELECT id FROM canvas_assets WHERE user_id=? AND conversation_id=?').bind(user.id,id).all();
  for(const asset of media.results){await check();await env.BUCKET.delete(canvasKey(user.id,id,asset.id));await run(env.DB,'DELETE FROM canvas_assets WHERE id=? AND user_id=?',asset.id,user.id);}
  await run(env.DB,"UPDATE conversations SET canvas_layout=NULL,title='',settings=NULL WHERE id=? AND user_id=? AND deleted_at IS NOT NULL",id,user.id);
  return true;
 }catch{return false;}
}
const INVITATION_ERROR='邀请码无效、已使用、已过期或已撤销，请联系管理员获取新的邀请码。';
function invitationCode(raw){
 assert(typeof raw==='string'&&raw.length<=96,'请输入管理员提供的邀请码。');
 const code=raw.trim().toUpperCase().replace(/^MEOW[-\s]*/,'').replace(/[-\s]/g,'');
 assert(/^[A-F0-9]{32}$/.test(code),INVITATION_ERROR);return code;
}
async function usableInvitation(env,raw){
 const code=invitationCode(raw);
 const invitation=await one(env.DB,"SELECT i.id FROM registration_invitations i JOIN users issuer ON issuer.id=i.created_by WHERE i.code_hash=? AND i.used_by IS NULL AND i.revoked_at IS NULL AND i.expires_at>? AND issuer.role IN ('owner','admin')",await sha(code),now());
 assert(invitation,INVITATION_ERROR);return invitation;
}
function requireAdministrator(user){assert(['owner','admin'].includes(user.role),'此功能仅限管理员使用。',403);}
function requireOwner(user){assert(user.role==='owner','只有站长可以管理管理员。',403);}
function activityFilters(req,column){
 const params=new URL(req.url).searchParams,email=(params.get('email')||'').trim().toLowerCase(),raw=params.get('offset')||'0';
 assert(email.length<=254,'邮箱筛选最多 254 个字符。');assert(/^\d{1,7}$/.test(raw),'分页参数无效。');
 const where=[],args=[];if(email){where.push('instr(lower(email),?)>0');args.push(email);}
 const userId=params.get('userId');if(userId){assert(/^[a-f0-9-]{36}$/.test(userId),'账号筛选无效。');where.push((column==='created_at'?'id':'user_id')+'=?');args.push(userId);}
 let from=null,to=null;
 for(const name of ['from','to']){
  const value=params.get(name);if(!value)continue;
  assert(/^\d{4}-\d{2}-\d{2}$/.test(value),'日期格式应为 YYYY-MM-DD。');
  const utc=Date.parse(value+'T00:00:00Z');assert(Number.isFinite(utc)&&new Date(utc).toISOString().slice(0,10)===value,'日期无效。');
  const timestamp=utc/1000-28800;
  if(name==='from'){from=timestamp;where.push(`${column}>=?`);args.push(timestamp);}
  else{to=timestamp;where.push(`${column}<?`);args.push(timestamp+86400);}
 }
 assert(from===null||to===null||from<=to,'开始日期不能晚于结束日期。');
 return {where:where.length?' WHERE '+where.join(' AND '):'',args,offset:Number(raw)};
}
async function ownerActivity(req,env,user,path){
 assert(user.role==='owner','用户与调用记录仅限站长查看。',403);
 assert(req.method==='GET','此页面仅支持查询。',405);
 const users=path==='/api/admin/activity/users';assert(users||path==='/api/admin/activity/calls','没有找到这个管理功能。',404);
 const {where,args,offset}=activityFilters(req,users?'created_at':'started_at');
 const totalUsers=await one(env.DB,'SELECT COUNT(*) AS n FROM users');
 if(users){
  const count=await one(env.DB,`SELECT COUNT(*) AS n FROM users${where}`,...args);
  const rows=await env.DB.prepare(`SELECT id,email,role,created_at,
   (SELECT COUNT(DISTINCT a.task_id) FROM api_activity a WHERE a.user_id=users.id) AS task_count,
   (SELECT COUNT(*) FROM api_activity a WHERE a.user_id=users.id AND a.source='live') AS call_count,
   (SELECT MAX(a.started_at) FROM api_activity a WHERE a.user_id=users.id AND a.source='live') AS last_call_at
   FROM users${where} ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET ?`).bind(...args,offset).all();
  return json({totalUsers:totalUsers.n,total:count.n,offset,nextOffset:offset+rows.results.length<count.n?offset+rows.results.length:null,
   users:rows.results.map(u=>({id:u.id,email:u.email,role:u.role,createdAt:u.created_at,taskCount:u.task_count,callCount:u.call_count,lastCallAt:u.last_call_at}))});
 }
 const summary=await one(env.DB,`SELECT COUNT(*) AS records,COUNT(DISTINCT user_id) AS active_users,
  COUNT(DISTINCT task_id) AS tasks,COALESCE(SUM(CASE WHEN source='live' THEN 1 ELSE 0 END),0) AS calls FROM api_activity${where}`,...args);
 const rows=await env.DB.prepare(`SELECT id,task_id,email,started_at,responded_at,source,mode,model,requested_count,outcome,http_status,task_status,upstream_id FROM api_activity${where} ORDER BY started_at DESC,id DESC LIMIT 50 OFFSET ?`).bind(...args,offset).all();
 return json({totalUsers:totalUsers.n,total:summary.records,summary:{activeUsers:summary.active_users,tasks:summary.tasks,calls:summary.calls},offset,
  nextOffset:offset+rows.results.length<summary.records?offset+rows.results.length:null,
  calls:rows.results.map(a=>({id:a.id,taskId:a.task_id,email:a.email,startedAt:a.started_at,respondedAt:a.responded_at,source:a.source,mode:a.mode,model:a.model,requestedCount:a.requested_count,outcome:a.outcome,httpStatus:a.http_status,taskStatus:a.task_status,upstreamId:a.upstream_id}))});
}
function publicInvitation(i){
 return {id:i.id,hint:i.code_hint,label:i.label,createdAt:i.created_at,expiresAt:i.expires_at,createdBy:i.creator_email,usedBy:i.member_email||null,usedAt:i.used_at,revokedAt:i.revoked_at,status:i.used_by?'used':i.revoked_at?'revoked':i.expires_at<=now()?'expired':'available'};
}
async function invitationAdmin(req,env,user,path){
 requireAdministrator(user);
 if(path==='/api/admin/invites'&&req.method==='GET'){
  const raw=new URL(req.url).searchParams.get('offset')||'0';assert(/^\d{1,7}$/.test(raw),'分页参数无效。');const offset=Number(raw),scope=user.role==='owner'?'':' WHERE i.created_by=?',args=user.role==='owner'?[]:[user.id];
  const count=await one(env.DB,`SELECT COUNT(*) AS n FROM registration_invitations i${scope}`,...args);
  const rows=await env.DB.prepare(`SELECT i.*,issuer.email AS creator_email,member.email AS member_email FROM registration_invitations i JOIN users issuer ON issuer.id=i.created_by LEFT JOIN users member ON member.id=i.used_by${scope} ORDER BY i.created_at DESC,i.id DESC LIMIT 50 OFFSET ?`).bind(...args,offset).all();
  return json({invitations:rows.results.map(publicInvitation),total:count.n,offset,nextOffset:offset+rows.results.length<count.n?offset+rows.results.length:null});
 }
 if(path==='/api/admin/invites'&&req.method==='POST'){
  const input=await bodyJSON(req);assert(Number.isInteger(input.count)&&input.count>=1&&input.count<=20,'每次可生成 1 至 20 个邀请码。');
  const days=input.expiresInDays??7;assert([1,7,30].includes(days),'有效期请选择 1、7 或 30 天。');
  assert(input.label==null||(typeof input.label==='string'&&input.label.trim().length<=60),'备注最多填写 60 个字符。');
  await rate(env.DB,`invite-generate:${user.id}`,20,3600);
  const t=now(),expires=t+days*86400,items=[],statements=[];
  for(let i=0;i<input.count;i++){
   const raw=randomToken(16).toUpperCase(),code='MEOW-'+raw.match(/.{4}/g).join('-'),id=uid(),hint=`MEOW-${raw.slice(0,4)}-…-${raw.slice(-4)}`;
   statements.push(env.DB.prepare("INSERT INTO registration_invitations(id,code_hash,code_hint,label,created_by,created_at,expires_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND role IN ('owner','admin'))").bind(id,await sha(raw),hint,(input.label||'').trim(),user.id,t,expires,user.id));
   items.push({id,code,hint,expiresAt:expires});
  }
  const results=await env.DB.batch(statements);assert(results.every(r=>r.meta?.changes===1),'管理员权限已变更，请刷新页面。',403);
  return json({invitations:items},201);
 }
 const revoke=path.match(/^\/api\/admin\/invites\/([a-f0-9-]{36})\/revoke$/);
 if(revoke&&req.method==='POST'){
  const row=await one(env.DB,"UPDATE registration_invitations SET revoked_at=COALESCE(revoked_at,?) WHERE id=? AND used_by IS NULL AND (?='owner' OR created_by=?) AND EXISTS(SELECT 1 FROM users WHERE id=? AND role IN ('owner','admin')) RETURNING id",now(),revoke[1],user.role,user.id,user.id);
  assert(row,'找不到可撤销的邀请码；已使用的邀请码不能撤销。',404);return json({ok:true});
 }
 if(path==='/api/admin/members'&&req.method==='GET'){
  requireOwner(user);const rows=await env.DB.prepare("SELECT id,email,role,created_at FROM users WHERE role IN ('owner','admin') ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END,created_at,id").all();
  return json({members:rows.results.map(u=>({id:u.id,email:u.email,role:u.role,createdAt:u.created_at}))});
 }
 if(path==='/api/admin/members'&&req.method==='POST'){
  requireOwner(user);const input=await bodyJSON(req),email=validEmail(input.email);assert(['grant','revoke'].includes(input.action),'请选择添加或撤销管理员。');
  await rate(env.DB,`admin-members:${user.id}`,30,900);
  const member=await one(env.DB,'SELECT id,email,role FROM users WHERE email=?',email);assert(member,'该邮箱尚未注册，请先使用邀请码完成注册。',404);assert(member.role!=='owner','站长身份不能在网页中修改。',403);
  if(input.action==='grant')await run(env.DB,"UPDATE users SET role='admin' WHERE id=? AND role<>'owner'",member.id);
  else await env.DB.batch([
   env.DB.prepare("UPDATE users SET role='member' WHERE id=? AND role<>'owner'").bind(member.id),
   env.DB.prepare('UPDATE registration_invitations SET revoked_at=COALESCE(revoked_at,?) WHERE created_by=? AND used_by IS NULL').bind(now(),member.id)
  ]);
  return json({ok:true});
 }
 throw new AppError('没有找到这个管理功能。',404);
}

// GB uses decimal bytes; original inputs and archived outputs count toward each account.
export const USER_STORAGE_LIMIT = 3_000_000_000;
export const GENERATION_TIMEOUT_SECONDS = 20 * 60;
const ACTIVE_TASK_STATUSES = ['submitting','unknown','queued','running'];
const TIMEOUT_DETAILS = '20 分钟内未收到生成结果，工作室已结束这条任务。再次提交前，可在供应商后台核对原任务和扣费。';
export const GENERATION_TIMEOUT_MESSAGE = '生图超时。'+TIMEOUT_DETAILS;
const VIDEO_TIMEOUT_MESSAGE = '视频生成超时。'+TIMEOUT_DETAILS;
const generationDeadline = task => (task.created_at+GENERATION_TIMEOUT_SECONDS)*1000;
function generationRequestSignal(deadline){
 const remaining=deadline-Date.now();
 assert(remaining>0,'生成请求超过 20 分钟。',504);
 return AbortSignal.timeout(Math.min(90000,remaining));
}
export async function expireTimedOutTasks(env,userId=null) {
 const time=now();
 return run(env.DB,`UPDATE tasks SET status='timed_out',error=CASE WHEN mode='video' THEN ? ELSE ? END,updated_at=?
  WHERE status IN ('submitting','unknown','queued','running') AND created_at<=?${userId?' AND user_id=?':''}`,
  VIDEO_TIMEOUT_MESSAGE,GENERATION_TIMEOUT_MESSAGE,time,time-GENERATION_TIMEOUT_SECONDS,...(userId?[userId]:[]));
}
async function accountStorageLimit(env,user) {
 const state=await one(env.DB,'SELECT limit_bytes FROM account_storage WHERE user_id=?',user.id);
 return state?.limit_bytes||USER_STORAGE_LIMIT;
}
export const RELEASES = [{
 version:'2026.12.30.1',date:'2026-12-30',title:'新增 ToAPIs MAGI-2.5',
 changes:['聊天和画布支持 MAGI-2.5 文生视频、首尾帧和图片／视频／音频多模态参考，可生成 4–30 秒的 1080p 视频并选择同步声音。','选中媒体节点时，预览边框和高亮连线使用相同的颜色与粗细。']
},{
 version:'2026.12.28.5',date:'2026-12-28',title:'画布节点历史与连线高亮',
 changes:['图片与文本节点可在版本窗口查看和切换历史结果。批量生成的图片可逐张切换，文字修改和生成结果都可回看。','连线默认保持灰色并更纤细，选中节点时，连入和连出的线显示为主题绿。']
},{
 version:'2026.12.28.4',date:'2026-12-28',title:'ToAPIs Nano Banana 3 完整图像模式',
 changes:['对话和画布的 ToAPIs Nano Banana 3 支持最高 8K 的普通生图、参考图编辑、透明背景、位图分层、可编辑 SVG 和批量图像超分。','可配置搜索增强、思考强度、参考图解析精细度及输出文件格式，实际可选项随任务模式调整。']
},{
 version:'2026.12.28.3',date:'2026-12-28',title:'画布视频版本历史',
 changes:['视频框右上角显示生成版本数量。点击可查看历史并切换当前视频，同时恢复该次生成的提示词、已保存参考素材和参数。','能找到原生成节点的旧「视频作品」会合并到同一框的版本历史中。']
},{
 version:'2026.12.28.2',date:'2026-12-28',title:'修复参考图引用与画布结果回填',
 changes:['在画布生成编辑器中直接键入 @ 或全角 ＠ 可打开参考图菜单，中文输入法确认输入后也支持按文件名或节点标题筛选。','画布中的图片和视频生成框会就地显示新结果，再次生成也会更新同一个框。']
},{
 version:'2026.12.28.1',date:'2026-12-28',title:'即图视频参考图改用限时链接',
 changes:['聊天和画布提交即图视频时，参考图通过限时链接传给即图。重新编辑已保存的参考图，或从画布选取已上传的图片时，直接使用服务器已有的文件。']
},{
 version:'2026.12.27.6',date:'2026-12-27',title:'新增 ToAPIs Muse Video 2',
 changes:['聊天和画布的视频模型菜单新增 ToAPIs：Muse Video 2。支持 720p、4–30 秒视频，可使用提示词、参考素材、首帧或首尾帧。']
},{
 version:'2026.12.27.5',date:'2026-12-27',title:'统一生成任务的超时时间',
 changes:['即图和 ToAPIs 的图片、视频任务从创建起满 20 分钟仍未完成时，会停止查询并标记为超时。提交中、待核对、排队中和生成中的任务都适用。','超时记录会保留，同一个会话或画布可继续创作。']
},{
 version:'2026.12.27.4',date:'2026-12-27',title:'修复画布参考图引用',
 changes:['点击生成编辑器的 @ 按钮可查看当前全部参考图，即使提示词里已有 @ 和正文。','在提示词中键入 @ 后，仍可按文件名或节点标题筛选参考图。']
},{
 version:'2026.12.27.3',date:'2026-12-27',title:'简化即图视频参数',
 changes:['分辨率使用 720p、1080p、4K 等档位，画面方向由比例决定。','Muse 2.0 的时长可从 1–30 秒选择。画布生成编辑器的参数和操作按钮已对齐。']
},{
 version:'2026.12.27.2',date:'2026-12-27',title:'调整即图视频参数栏',
 changes:['分辨率和交付尺寸移到模型旁边，可选择 720p、1080p、4K 的横屏或竖屏尺寸，也可输入自定义宽高。','即图视频时长改为手动输入秒数；留空使用自动时长。']
},{
 version:'2026.12.27.1',date:'2026-12-27',title:'补齐即图 Muse 视频设置',
 changes:['新增 Muse Video Flash。四款即图视频模型均支持自动时长、自定义画幅、分辨率、交付尺寸、创作偏好和生成超时。','对话与画布支持为即图视频添加图片、视频、音频和文档参考。']
},{
 version:'2026.12.26.2',date:'2026-12-26',title:'修复画布节点保存',
 changes:['修复画布节点宽度异常时出现「无效尺寸」、导致视频无法提交的问题。']
},{
 version:'2026.12.26.1',date:'2026-12-26',title:'新增即图 Muse 2.0 视频模型',
 changes:['对话生图和无限画布的视频生成均可选择即图 Muse 2.0，支持 1–30 秒、七种常用画幅和单张参考图。标准渠道参考价为 ¥0.03/秒。']
},{
 version:'2026.12.21.1',date:'2026-12-21',title:'从首页选择创作方式',
 changes:['首页可直接选择对话生图或无限画布。在工作区顶部点击「切换工作区」即可返回首页。']
},{
 version:'2026.12.16.1',date:'2026-12-16',title:'按节点类型选择生成模型',
 changes:['文本、图片和视频节点只显示和调用对应类型的模型。切换模型时保留原节点类型。']
},{
 version:'2026.12.15.1',date:'2026-12-15',title:'文本节点支持参考图和生成参数',
 changes:['可上传本地参考图，或从画布选择图片，让 ToAPIs 文本模型结合图片和提示词生成正文。','文本节点可设置温度和最大输出 token 数，设置随画布保存。','图片生成编辑器可切换到文本模型，继续使用当前提示词和参考图。']
},{
 version:'2026.12.13.1',date:'2026-12-13',title:'添加 ToAPIs 创作渠道',
 changes:['添加 API 时可以选择即图或 ToAPIs，模型菜单显示对应供应商。','文本节点可在画布生成编辑器中使用 GPT 6.2 Sol、Claude Haiku 5.5 或 Claude Opus 5.5，生成结果直接更新当前节点。','新增 ToAPIs 的六款图片模型与四款视频模型。']
},{
 version:'2026.12.12.1',date:'2026-12-12',title:'在提示词中引用参考图',
 changes:['无限画布的生成编辑器仅在 @ 菜单中显示当前参考图，包括连入的图片和手动添加的参考图。','移除参考图后，提示词中对应的图片引用会保留为普通文字。']
},{
 version:'2026.12.09.1',date:'2026-12-09',title:'工作区入口更紧凑',
 changes:['缩小选择页的对话生图和无限画布入口卡片。']
},{
 version:'2026.12.08.1',date:'2026-12-08',title:'工作区选择页焕新',
 changes:['首页以两张居中的卡片展示对话生图和无限画布，手机上改为上下排列。']
},{
 version:'2026.12.07.8',date:'2026-12-07',title:'生成编辑器随画布缩放',
 changes:['滚轮缩放画布时，生成编辑器的外框、文字和控件与节点按相同倍率缩放。']
},{
 version:'2026.12.07.7',date:'2026-12-07',title:'更大的素材节点与更简洁的首页',
 changes:['放大画布上的默认图片和视频节点，100% 缩放时与原尺寸的生成编辑器等宽。','首页缩小对话生图和无限画布的入口卡片，移除工作区标题和底部说明。']
},{
 version:'2026.12.07.6',date:'2026-12-07',title:'快速删除画布节点与编辑器对齐',
 changes:['在画布上选中节点后，按 Backspace 可打开删除确认。','画布缩放为 100% 时，空白素材节点与下方的生成编辑器等宽。']
},{
 version:'2026.12.07.5',date:'2026-12-07',title:'画布原图下载更稳定',
 changes:['画布和历史作品下载会复用已加载的原图。未保存的原图可单独下载，传输中断后可再次点击下载。']
},{
 version:'2026.12.07.4',date:'2026-12-07',title:'独立的工作区历史',
 changes:['对话生图和无限画布分别保存历史。已有记录保留在无限画布，新建记录保存在创建它的工作区。','两个工作区仍使用同一个账号和 API 配置。']
},{
 version:'2026.12.07.3',date:'2026-12-07',title:'对话生图与无限画布',
 changes:['主站可以选择对话生图或无限画布，两种工作区使用同一账号、API 配置和创作记录。','对话生图可以在同一会话里逐轮生成和修改；画布继续支持素材、节点和工作流。']
},{
 version:'2026.12.07.2',date:'2026-12-07',title:'画布节点预览与编辑器排布',
 changes:['图片和视频空白节点使用独立预览框，生成编辑器默认打开在节点下方。','首个生成结果直接显示在发起生成的空白节点中。']
},{
 version:'2026.12.07.1',date:'2026-12-07',title:'生成编辑器比例图标',
 changes:['图片和视频的比例菜单显示对应宽高比的轮廓图标，自定义比例也有独立图标。']
},{
 version:'2026.12.06.5',date:'2026-12-06',title:'永久删除素材与行内参考图',
 changes:['删除节点前需要确认。已删除的节点和对应素材会从个人空间清理。','单击或右键单击作品，可从素材菜单下载。','在提示词中使用 @ 引用图片，编辑时会显示行内缩略图。']
},{
 version:'2026.12.06.4',date:'2026-12-06',title:'浮动生成编辑器与独立作品节点',
 changes:['扩大提示词区域，编辑器上方显示参考图缩略图。可拖动窗口，窗口也会随当前节点移动。','生成和重新生成的每份素材都会作为独立节点放在原节点旁边。选中素材后，可用右上角按钮直接下载。','画布连线改为浅灰色，添加菜单保留文本、图片和视频节点。']
},{
 version:'2026.12.06.3',date:'2026-12-06',title:'生成编辑器和节点连接',
 changes:['节点右侧加号垂直居中，单击可新建并连接，长按拖拽可继续连线。','生成编辑器将模型、比例、清晰度和张数收在底部。','输入 @ 可挑选画布图片，将文件名插入提示词并带上参考图。']
},{
 version:'2026.12.06.2',date:'2026-12-06',title:'清晰度标签和左侧菜单',
 changes:['生图选项和任务记录直接显示 2k、4k。','桌面端菜单移到左侧，手机端菜单从左侧滑出。']
},{
 version:'2026.12.06.1',date:'2026-12-06',title:'节点与工作流',
 changes:['双击画布添加节点，拖动连接点传入文字和参考图。','可将创作步骤打组、保存为工作流，并从工具栏复用素材与生成历史。']
},{
 version:'2026.12.05.1',date:'2026-12-05',title:'无限画布工作室',
 changes:['把图片和视频拖入画布，选择素材或视频帧搭配提示词生成图片。','在同一画布里排列素材、查看历史任务和继续编辑作品。']
},{
 version:'2026.12.01.1',date:'2026-12-01',title:'新增视频生成',
 changes:['支持 Muse Video 和 Muse Video CDN，可用提示词或一张参考图生成 4–10 秒横屏或竖屏视频。','视频可在会话内播放和下载。即图保留成片 24 小时，请及时下载。']
},{
 version:'2026.11.18.1',date:'2026-11-18',title:'新增 GPT Image 2.6 Flare 与 Sunburst 模型',
 changes:['可在模型列表中选择 gpt-image-2.6-flare 和 gpt-image-2.6-sunburst；支持的尺寸、张数与实际价格以即图对应模型详情为准。']
},{
 version:'2026.11.07.1',date:'2026-11-07',title:'新增 GPT Image 2.6 模型',
 changes:['可在模型列表中选择 gpt-image-2.6，沿用现有文生图、图生图和局部编辑的参数与提交方式。']
},{
 version:'2026.10.31.2',date:'2026-10-31',title:'个人存储空间提升至 3 GB',
 changes:['所有低于 3 GB 的账号配额提升至 3 GB，新账号默认获得 3 GB；原有 3 GB 或更高配额保持不变。']
},{
 version:'2026.10.31.1',date:'2026-10-31',title:'输入框与参考图预览优化',
 changes:['底部输入框宽度与输入区域高度放大 20%，小屏幕继续自适应可用宽度。','点击输入框上方的参考图缩略图即可放大查看原图和文件名，方便发送前核对；支持关闭按钮、Esc 和点击弹窗外关闭。']
},{
 version:'2026.10.26.2',date:'2026-10-26',title:'生成图片保存到个人空间',
 changes:['生图成功后自动将结果图片保存到服务器的个人空间，已保存的图片可跨设备查看和下载，不再受即图 12 小时有效期限制。','生成图片与聊天、参考图、遮罩共用账户容量；空间不足按会话创建时间清理最早会话，删除会话也会删除其中的图片。','显示图片保存状态，保存失败可重试；服务器使用账户已保存的原 API 在后台继续检查任务和保存结果，关闭网页后也能处理。']
},{
 version:'2026.10.26.1',date:'2026-10-26',title:'生图超时自动结束',
 changes:['生图提交后超过 20 分钟仍未返回结果，将显示「生图超时」并停止查询，排队和生成中的任务同样适用。','超时任务会作为已结束的创作保留，可重新生图，也可直接在当前会话继续创作；已有超时任务会自动检查并结束。']
},{
 version:'2026.10.21.1',date:'2026-10-21',title:'同一会话，连续创作',
 changes:['生图完成后，可直接在当前会话输入新需求并发送，继续下一轮创作；对话和图片按轮保留。','完成结果新增「继续创作」入口，点击即可回到输入框。生成期间可以先写下一轮需求，完成后继续发送。']
},{
 version:'2026.10.20.3',date:'2026-10-20',title:'统一爪印图标',
 changes:['网站图标、登录弹窗和助手回复头像统一替换为新的爪印图片。','更新浏览器 favicon，并让迁移暂停页也能显示新图标。']
},{
 version:'2026.10.20.2',date:'2026-10-20',title:'方框图标统一圆角',
 changes:['侧栏、图片、复制、叠层和比例图标统一使用圆角矩形，下载托盘改为圆角。','切换 API 弹窗的钥匙标识改为圆角 SVG，使不同设备上的外观保持一致。']
},{
 version:'2026.10.20.1',date:'2026-10-20',title:'品牌图案更新',
 changes:['首页中央的小猫替换为新的猫头图片。','侧栏左上角改用完整的 image meow 标志图片，移除原来的图标与文字组合。']
},{
 version:'2026.10.19.4',date:'2026-10-19',title:'更新日志弹窗样式优化',
 changes:['移除更新日志弹窗右上角「×」周围的绿色方框。']
},{
 version:'2026.10.19.3',date:'2026-10-19',title:'删除会话弹窗样式优化',
 changes:['移除删除会话确认弹窗右上角「×」周围的绿色方框。']
},{
 version:'2026.10.19.2',date:'2026-10-19',title:'邀请码注册与管理员管理',
 changes:['新账号注册需要管理员提供的一次性邀请码，并继续验证邮箱；已注册账号的登录和找回密码不受影响。','管理员可批量生成、复制和撤销自己创建的邀请码，支持 1、7 或 30 天有效期。','站长可添加或撤销其他已注册成员的管理员权限，并管理全站邀请码。撤销管理员后，其未使用的邀请码同时失效。']
},{
 version:'2026.10.19.1',date:'2026-10-19',title:'更新日志与个人存储空间',
 changes:['新增更新日志：每次版本更新后首次访问会显示更新内容，也可随时从侧栏查看。','每个账号提供 1 GB 聊天与上传素材空间，可在「我的账号」查看用量。','空间不足时自动清理最早的聊天及其参考图、遮罩，并保留清理通知；正在生成的会话暂不清理。','请及时下载生成结果；生图供应商的结果图片仍按原规则保留约 12 小时。']
}];
const storageText = field => `length(CAST(COALESCE(${field},'') AS BLOB))`;
const TASK_STORAGE_SQL = `4096+${['prompt','model','size','ui_settings','reference_files','result_files'].map(storageText).join('+')}+COALESCE((SELECT SUM(MAX(0,CAST(json_extract(value,'$.size') AS INTEGER))) FROM json_each(CASE WHEN json_valid(reference_files) THEN reference_files ELSE '[]' END)),0)+COALESCE((SELECT SUM(MAX(0,CAST(json_extract(value,'$.size') AS INTEGER))) FROM json_each(CASE WHEN json_valid(result_files) THEN result_files ELSE '[]' END)),0)`;
const CONVERSATION_STORAGE_SQL = `512+${storageText('title')}+ ${storageText('settings')}+${storageText('canvas_layout')}`;
export async function storageUsage(env,userId,conversationId=null) {
 const filter=conversationId?' AND (conversation_id=? OR (conversation_id IS NULL AND id=?))':'';
 const tasks=await one(env.DB,`SELECT COALESCE(SUM(${TASK_STORAGE_SQL}),0) AS bytes,COUNT(*) AS count FROM tasks WHERE user_id=?${filter}`,userId,...(conversationId?[conversationId,conversationId]:[]));
 const chats=await one(env.DB,`SELECT COALESCE(SUM(${CONVERSATION_STORAGE_SQL}),0) AS bytes FROM conversations WHERE user_id=?${conversationId?' AND id=?':''}`,userId,...(conversationId?[conversationId]:[]));
 const media=await one(env.DB,'SELECT COALESCE(SUM(size),0) AS bytes FROM canvas_assets WHERE user_id=?'+(conversationId?' AND conversation_id=?':''),userId,...(conversationId?[conversationId]:[]));
 return {bytes:Number(media.bytes)+Number(tasks.bytes)+Number(chats.bytes),tasks:Number(tasks.count)};
}
async function withStorageLock(env,user,action) {
 const token=uid(),time=Date.now();
 const row=await one(env.DB,'INSERT INTO account_storage(user_id,lease_token,lease_until,limit_bytes) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until WHERE account_storage.lease_until<=? RETURNING user_id',user.id,token,time+120000,USER_STORAGE_LIMIT,time);
 assert(row,'空间正在整理，请稍后重试；生图请求可使用「恢复原提交」。',429);
 let lost=false;
 const check=async()=>{assert(!lost,'空间整理已中断，请稍后重试。',503);const r=await one(env.DB,'SELECT lease_token FROM account_storage WHERE user_id=?',user.id);assert(r?.lease_token===token,'空间整理已中断，请稍后重试。',503);};
 const timer=setInterval(()=>{run(env.DB,'UPDATE account_storage SET lease_until=? WHERE user_id=? AND lease_token=?',Date.now()+120000,user.id,token).catch(()=>{lost=true;});},20000);
 try{return await action(check);}finally{clearInterval(timer);await run(env.DB,'UPDATE account_storage SET lease_token=NULL,lease_until=0 WHERE user_id=? AND lease_token=?',user.id,token);}
}
async function quotaRemoveConversation(env,user,id,check) {
 const summary=await storageUsage(env,user.id,id);await check();
 // The tombstone and persistent notification are committed together before removing files.
 await env.DB.batch([
  env.DB.prepare("INSERT INTO conversations(id,user_id,title,created_at,updated_at,deleted_at) VALUES(?,?,'',?,?,?) ON CONFLICT(id) DO UPDATE SET deleted_at=excluded.deleted_at,title='',settings=NULL WHERE conversations.user_id=excluded.user_id").bind(id,user.id,now(),now(),now()),
  env.DB.prepare('UPDATE account_storage SET notice_revision=notice_revision+1,notice_conversations=CASE WHEN notice_revision=acknowledged_revision THEN 1 ELSE notice_conversations+1 END,notice_tasks=CASE WHEN notice_revision=acknowledged_revision THEN ? ELSE notice_tasks+? END,notice_at=? WHERE user_id=?').bind(summary.tasks,summary.tasks,now(),user.id)
 ]);
 assert(await cleanDeletedConversation(env,user,id,check),'最早的聊天已移除，图片文件清理暂未完成，请稍后重试。',503);
}
export async function enforceStorage(env,user,protectedId=null,reserveBytes=0,check=async()=>{}) {
 // Retry incomplete physical deletes first. Never forget a file manifest before deletion succeeds.
 assert(await cleanCanvasFiles(env,user,check),'已删除素材的文件仍在清理，请稍后重试。',503);
 const pending=await env.DB.prepare('SELECT c.id FROM conversations c WHERE c.user_id=? AND c.deleted_at IS NOT NULL AND (EXISTS(SELECT 1 FROM canvas_assets a WHERE a.conversation_id=c.id) OR EXISTS(SELECT 1 FROM tasks t WHERE t.user_id=c.user_id AND (t.conversation_id=c.id OR (t.conversation_id IS NULL AND t.id=c.id))))').bind(user.id).all();
 for(const c of pending.results){await check();assert(await cleanDeletedConversation(env,user,c.id,check),'图片文件仍在清理，请稍后重试。',503);}
 const limit=await accountStorageLimit(env,user);
 let usage=await storageUsage(env,user.id);
 if(usage.bytes+reserveBytes<=limit)return usage;
 if(protectedId){const current=await storageUsage(env,user.id,protectedId);assert(current.bytes+reserveBytes<=limit,`当前会话已接近 ${limit/1_000_000_000} GB，请新建会话后再提交。`,507);}
 while(usage.bytes+reserveBytes>limit){
  const candidate=await one(env.DB,`SELECT id FROM (
   SELECT c.id,c.created_at FROM conversations c WHERE c.user_id=? AND c.deleted_at IS NULL AND c.id<>? AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.conversation_id=c.id AND t.user_id=c.user_id AND t.status IN ('submitting','unknown','queued','running') AND t.created_at>?)
   UNION ALL SELECT t.id,t.created_at FROM tasks t WHERE t.user_id=? AND t.conversation_id IS NULL AND t.id<>? AND NOT(t.status IN ('submitting','unknown','queued','running') AND t.created_at>?)
  ) ORDER BY created_at,id LIMIT 1`,user.id,protectedId||'',now()-43200,user.id,protectedId||'',now()-43200);
  assert(candidate,'空间已满，正在生成的会话暂不清理。请等待任务结束，或手动删除不需要的会话。',507);
  await quotaRemoveConversation(env,user,candidate.id,check);
  const next=await storageUsage(env,user.id);assert(next.bytes<usage.bytes,'空间暂时无法释放，请稍后重试。',503);usage=next;
 }
 return usage;
}
async function storageSnapshot(env,user) {
 const usage=await storageUsage(env,user.id),state=await one(env.DB,'SELECT * FROM account_storage WHERE user_id=?',user.id);
 const pending=await one(env.DB,'SELECT 1 AS found FROM canvas_file_deletions WHERE user_id=? UNION ALL SELECT 1 FROM conversations c JOIN tasks t ON (t.conversation_id=c.id OR (t.conversation_id IS NULL AND t.id=c.id)) AND t.user_id=c.user_id WHERE c.user_id=? AND c.deleted_at IS NOT NULL LIMIT 1',user.id,user.id);
 return {usedBytes:usage.bytes,limitBytes:await accountStorageLimit(env,user),pendingCleanup:!!pending,notice:state&&state.notice_revision>state.acknowledged_revision?{revision:state.notice_revision,conversations:state.notice_conversations,tasks:state.notice_tasks,createdAt:state.notice_at}:null};
}
export async function maintainAccountStorage(env,user) {
 return withStorageLock(env,user,async check=>{
  let cleanupError=null;try{await enforceStorage(env,user,null,0,check);}catch(e){if(!(e instanceof AppError))throw e;cleanupError=e.message;}
  return {...await storageSnapshot(env,user),cleanupError};
 });
}
export async function maintainExistingStorage(env) {
 await expireTimedOutTasks(env);
 let after='',failures=0;
 for(;;){const rows=await env.DB.prepare('SELECT id FROM users WHERE id>? ORDER BY id LIMIT 100').bind(after).all();if(!rows.results.length)break;
  for(const user of rows.results){try{const s=await maintainAccountStorage(env,user);if(s.cleanupError)failures++;}catch{failures++;}after=user.id;}
 }
 return {failures};
}
export function validateParams(p) {
  assert(['text','edit','mask'].includes(p.mode),'请选择正确的创作模式。');
  assert(typeof p.prompt==='string' && p.prompt.trim() && p.prompt.length<=10000,'请描述你想生成的画面，最多 10000 个字符。');
  assert(typeof p.model==='string' && /^[\w.:-]{1,150}$/.test(p.model),'请选择有效的模型。');
  assert(Number.isInteger(Number(p.n)) && Number(p.n)>=1 && Number(p.n)<=16,'生成数量应为 1 至 16 张，具体以模型支持为准。');
  assert(/^\d{2,4}x\d{2,4}$/.test(p.size),'请使用正确的图片尺寸。');
  const [w,h]=p.size.split('x').map(Number); assert(w>=64 && w<=8192 && h>=64 && h<=8192,'宽度和高度请设置在 64 至 8192 像素之间，具体以模型支持为准。');
  return {...p,prompt:p.prompt.trim(),n:Number(p.n)};
}
export function imageInfo(bytes) {
  const b=new Uint8Array(bytes);const view=new DataView(b.buffer,b.byteOffset,b.byteLength);
  if(b.length>=24 && b[0]===137 && b[1]===80 && b[2]===78 && b[3]===71 && b[4]===13 && b[5]===10 && b[6]===26 && b[7]===10) return {type:'image/png',width:view.getUint32(16),height:view.getUint32(20)};
  if(b.length>=12 && b[0]===255 && b[1]===216 && b[2]===255) {let i=2;while(i+8<b.length){if(b[i]!==255){i++;continue;}const m=b[i+1],len=view.getUint16(i+2);if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(m))return {type:'image/jpeg',height:view.getUint16(i+5),width:view.getUint16(i+7)};if(m===217||m===218||len<2)break;i+=2+len;}return {type:'image/jpeg'};}
  if(b.length>=16 && String.fromCharCode(...b.slice(0,4))==='RIFF' && String.fromCharCode(...b.slice(8,12))==='WEBP')return {type:'image/webp'};
  throw new AppError('文件内容不是有效的 PNG、JPG 或 WebP 图片，请换一张图片。');
}
async function checkFile(file, mask=false) {assert(file && typeof file.arrayBuffer==='function' && file.size>0,'请选择一张有效的图片。');assert(file.size<=20*1024*1024,'每张图片不能超过 20 MiB。',413);assert(TYPES.has(file.type) && (!mask||file.type==='image/png'),'参考图仅支持 PNG、JPG、WebP；遮罩必须是 PNG。');const content=await file.arrayBuffer();const info=imageInfo(content);assert(info.type===file.type,'图片格式与文件内容不匹配，请重新导出后上传。');return {info,hash:await sha(content)};}
async function upstream(path,key,options={}) {
  const video=path.startsWith('/v1/videos');
  try {return await fetch(UPSTREAM+path,{...options,...(video?{redirect:'error'}:{}),headers:{...options.headers,Authorization:`Bearer ${key}`},signal:options.signal||AbortSignal.timeout(90000)});} catch {if(video)throw new AppError('暂时无法连接即图视频服务，请稍后查询原任务。',504);throw new AppError('与生图服务的连接暂时中断。请求可能已被受理，请使用「恢复原提交」核对，避免重复扣费。',504);}
}
// Error meanings transcribed from the user-provided 即图调用文档.html (2026-10-18).
export const DOCUMENTED_HTTP_ERRORS = {
  400:'参数或尺寸未开放，或参数格式、图片格式、图片数量不正确；本次未扣费。',
  401:'API Key 无效或已作废，请重新连接有效密钥。',
  402:'账户余额不足，或当前 API 密钥的额度不足。',
  403:'密钥没有分组、没有该产品的可用线路，或线路已暂停；无可用线路时不会扣费。',
  404:'模型不存在、已下架，或当前 VIP / SVIP 渠道没有可用模型；查询任务时也可能是编号不存在或不属于当前账号。',
  409:'这个提交标记已用于不同内容。恢复原提交须保持原参数、图片和密钥；新的创作才使用新标记。',
  410:'原结果已过期或被清理，服务不会重新生成或再次扣费。',
  413:'单张参考图超过 20 MiB，或整个请求体超过 50 MiB；本次未扣费。',
  415:'图片编辑请求格式不受支持，请使用 application/json 或 multipart/form-data；本次未扣费。',
  502:'上游生成失败；按接口文档，本次未扣费，已预扣的失败任务会退回费用。',
  503:'上游渠道未配置或未启用。'
};
export function explainUpstreamError(data, httpStatus = null) {
  const raw=data?.error ?? data?.detail ?? data?.message ?? data;
  const code=typeof raw==='object' ? raw?.code ?? data?.code : data?.code;
  const type=typeof raw==='object' ? raw?.type : null;
  const message=safeMessage(raw,'服务未提供详细错误信息。');
  const normalized=code==null?null:safeMessage(String(code),'').slice(0,120);
  const documented=normalized==='upstream_error';
  const reason=documented?'上游生成失败，费用已退回。':DOCUMENTED_HTTP_ERRORS[httpStatus]||'接口返回了文档未收录的错误，请查看服务返回的信息，或联系 API 供应商核对。';
  return {code:normalized,type:type?safeMessage(String(type),'').slice(0,120):null,httpStatus,reason,upstreamMessage:message,
    requestId:(raw?.request_id??data?.request_id)==null?null:safeMessage(String(raw?.request_id??data?.request_id),'').slice(0,150),
    matchedBy:documented?'code':DOCUMENTED_HTTP_ERRORS[httpStatus]?'http_status':null,unknownCode:!!normalized&&!documented};
}
function storedError(error) {return error?.details?JSON.stringify(error.details):error.message;}
function readTaskError(raw) {if(!raw)return null;try{const d=JSON.parse(raw);if(d&&typeof d.reason==='string')return d;}catch{}return {reason:raw,code:null,httpStatus:null,upstreamMessage:null,matchedBy:null};}
function videoError(data,status=null) {
 const details=explainUpstreamError(data,status);
 if(status===400 || status===413 || status===415)details.reason='视频参数或参考图不符合要求。请检查时长、比例和图片格式。';
 else if(status===409)details.reason='请在即图核对原视频提交及费用状态。';
 else if(status===429 || status>=500)details.reason='即图视频服务暂时无法确认结果，请稍后核对原任务。';
 else if(!status)details.reason='即图返回视频生成失败。';
 return details;
}
async function upstreamJSON(response,video=false) {
  let data;try {data=await response.json();} catch {throw new AppError(video?'即图视频服务未返回可读取的结果，请稍后核对。':'生图服务暂时没有返回可读取的结果，请稍后再次查询。',502);}
  if(!response.ok){const details=(video?videoError:explainUpstreamError)(data,response.status);throw new AppError(details.reason,response.status===401?422:response.status,details);}
  return data;
}
function cleanSettings(raw) {
  if(raw==null)return null;
  assert(raw&&typeof raw==='object'&&!Array.isArray(raw),'创作设置格式不正确。');
  const settings={};
  for(const key of ['ratio','customRatioWidth','customRatioHeight','resolution','model','count','mode','videoModel','videoRatio','videoSeconds','imageProvider','videoProvider','videoResolution','videoInputMode','videoCustomRatio','videoJituResolution','videoSize','videoTimeout','textModel']) {
    if(raw[key]!=null){assert(['string','number'].includes(typeof raw[key])&&String(raw[key]).length<=150,'创作设置格式不正确。');settings[key]=raw[key];}
  }
  for(const key of Object.keys(nanoBananaOptions({}))){
   if(raw[key]==null)continue;
   assert(typeof raw[key]==='string'&&raw[key].length<=24,'Nano Banana 3 参数格式不正确。');
   settings[key]=raw[key];
  }
  for(const [key,limit] of [['videoExtra',4000],...Object.values(JITU_VIDEO_REFERENCE_FIELDS).map(({setting})=>[setting,4096])]){
   if(raw[key]==null)continue;
   assert(typeof raw[key]==='string'&&raw[key].length<=limit,'视频设置内容过长或格式不正确。');
   settings[key]=raw[key];
  }
  for(const key of Object.values(MAGI_LINK_FIELDS)){
   if(raw[key]==null)continue;
   assert(typeof raw[key]==='string'&&raw[key].length<=MAGI_LINK_LIMIT,'MAGI-2.5 素材链接内容过长或格式不正确。');
   settings[key]=raw[key];
  }
  if(raw.magiGenerateAudio!=null){
   assert(typeof raw.magiGenerateAudio==='boolean','同步声音设置格式不正确。');
   settings.magiGenerateAudio=raw.magiGenerateAudio;
  }
  if(raw.magiSeed!=null){
   assert(['string','number'].includes(typeof raw.magiSeed)&&String(raw.magiSeed).length<=10,'随机种子格式不正确。');
   settings.magiSeed=raw.magiSeed;
  }
  if(raw.textTemperature!=null){
   assert(Number.isFinite(raw.textTemperature)&&raw.textTemperature>=0&&raw.textTemperature<=2,'温度须在 0–2 之间。');
   settings.textTemperature=raw.textTemperature;
  }
  if(raw.textMaxTokens!=null){
   assert(Number.isSafeInteger(raw.textMaxTokens)&&raw.textMaxTokens>0,'最大输出 token 数须为正整数。');
   settings.textMaxTokens=raw.textMaxTokens;
  }
  return JSON.stringify(settings);
}
async function checkConversationTarget(env,user,workspace,id){
 assert(/^[a-f0-9-]{36}$/.test(id||''),'会话编号无效。');
 const conversation=await one(env.DB,'SELECT * FROM conversations WHERE id=?',id);
 if(conversation){
  assert(conversation.user_id===user.id&&!conversation.deleted_at&&conversation.workspace===workspace,'找不到这个生图会话。',404);
  return {conversation,legacy:null};
 }
 const legacy=await one(env.DB,'SELECT user_id,prompt,created_at FROM tasks WHERE id=? AND conversation_id IS NULL',id);
 assert(!legacy||(workspace==='canvas'&&legacy.user_id===user.id),'找不到这个生图会话。',404);
 return {conversation:null,legacy};
}
async function ensureConversation(env,user,workspace,id,title,settings=null) {
 const {conversation,legacy}=await checkConversationTarget(env,user,workspace,id);
 if(!conversation){
  await run(env.DB,'INSERT OR IGNORE INTO conversations (id,user_id,title,settings,created_at,updated_at,workspace) VALUES (?,?,?,?,?,?,?)',id,user.id,(legacy?.prompt||title).slice(0,60),settings,legacy?.created_at||now(),now(),workspace);
  const inserted=await checkConversationTarget(env,user,workspace,id);
  assert(inserted.conversation,'找不到这个生图会话。',404);
  if(legacy)await run(env.DB,'UPDATE tasks SET conversation_id=? WHERE id=? AND user_id=?',id,id,user.id);
 }
 return id;
}
function publicConversation(c) {let settings=null;try{settings=JSON.parse(c.settings);}catch{}return {id:c.id,title:c.title,settings,pinned:!!c.pinned,createdAt:c.created_at,updatedAt:c.updated_at};}
function taskReferences(task) {try{const refs=JSON.parse(task.reference_files);return Array.isArray(refs)?refs:[];}catch{return [];}}
function referenceManifest(userId,taskId,inputs){return inputs.map(({file,kind,hash},index)=>({key:`references/${userId}/${taskId}/${index}-${hash}`,index,kind,name:String(file.name||`${kind}-${index+1}`).slice(0,240),type:file.type,size:file.size}));}
const textBytes=value=>enc.encode(value||'').length;
async function saveTaskReferences(env,user,task,inputs) {
 if(!inputs.length||(task.reference_files!=null&&task.references_ready!==0))return;
 assert(env.BUCKET,'参考图存储尚未就绪，请稍后恢复原提交；尚未提交生图请求。',503);
 const references=referenceManifest(user.id,task.id,inputs);
 // Persist the whole manifest before any put, so interrupted/failed writes remain accounted for.
 await run(env.DB,'UPDATE tasks SET reference_files=?,references_ready=0 WHERE id=? AND user_id=?',JSON.stringify(references),task.id,user.id);
 task.reference_files=JSON.stringify(references);task.references_ready=0;
 try{
  for(let i=0;i<inputs.length;i++)await env.BUCKET.put(references[i].key,inputs[i].file,{httpMetadata:{contentType:references[i].type}});
  await run(env.DB,'UPDATE tasks SET references_ready=1 WHERE id=? AND user_id=?',task.id,user.id);task.references_ready=1;
 }catch{
  try{await env.BUCKET.delete(references.map(r=>r.key));await run(env.DB,'UPDATE tasks SET reference_files=NULL,references_ready=1 WHERE id=? AND user_id=?',task.id,user.id);task.reference_files=null;task.references_ready=1;}catch{}
  throw new AppError('参考图保存失败，请稍后恢复原提交；尚未提交生图请求。',503);
 }
}
async function downloadReference(env,user,workspace,id,index) {
  const task=await visibleTask(env,user,id,workspace);
  assert(task.references_ready!==0,'参考图仍待保存完成，请先恢复原提交。',503);
  const reference=taskReferences(task).find(r=>r.index===index);assert(reference,'这张原参考图未保存，请重新上传。',404);
  assert(env.BUCKET,'参考图存储暂时不可用，请稍后重试。',503);
  const object=await env.BUCKET.get(reference.key);assert(object,'这张原参考图暂时无法读取，请重新上传或稍后重试。',404);
  return new Response(object.body,{headers:{'Content-Type':reference.type,'Content-Length':String(reference.size),'Content-Disposition':`attachment; filename="reference-${index+1}.${reference.type==='image/jpeg'?'jpg':reference.type.split('/')[1]}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
}
function referenceExtension(type) {
 return type==='image/jpeg'?'jpg':type.split('/')[1];
}
async function jituVideoReferenceKey(env) {
 const key=await crypto.subtle.importKey('raw',unhex(env.API_VAULT_KEY), 'HKDF', false, ['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(),info:enc.encode('image-meow/jitu-video-reference/v1')},key,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
}
function jituVideoReferenceMessage(env,path,expires) {
 return enc.encode(`${env.JITU_VIDEO_REFERENCE_ORIGIN}${path}\n${expires}`);
}
async function addJituVideoReferenceLinks(env,task,payload) {
 const images=taskReferences(task).filter(ref=>ref.kind==='image');
 if(!images.length)return;
 const key=await jituVideoReferenceKey(env),expires=now()+JITU_VIDEO_REFERENCE_TTL;
 const links=await Promise.all(images.map(async ref=>{
  const path=`/api/jitu-video-references/${task.id}/${ref.index}.${referenceExtension(ref.type)}`;
  const signature=await crypto.subtle.sign('HMAC',key,jituVideoReferenceMessage(env,path,expires));
  const url=new URL(path,env.JITU_VIDEO_REFERENCE_ORIGIN);
  url.search=new URLSearchParams({expires:String(expires),signature:hex(signature)});
  return url.href;
 }));
 payload.images=[...links,...(payload.images||[])];
}
async function readJituVideoReference(req,env,url,match) {
 const notFound='参考图链接无效或已过期。';
 const expires=url.searchParams.get('expires'),signature=url.searchParams.get('signature');
 assert(env.JITU_VIDEO_REFERENCE_ORIGIN===url.origin&&['GET','HEAD'].includes(req.method)&&match&&
  /^\d{10}$/.test(expires||'')&&Number(expires)>now()&&/^[a-f0-9]{64}$/.test(signature||''),notFound,404);
 const [,id,index,extension]=match;
 const valid=await crypto.subtle.verify('HMAC',await jituVideoReferenceKey(env),unhex(signature),jituVideoReferenceMessage(env,url.pathname,expires));
 assert(valid,notFound,404);
 const task=await one(env.DB,`SELECT t.reference_files FROM tasks t ${taskConversationJoin}
  WHERE t.id=? AND t.provider='jitu' AND t.mode='video' AND t.references_ready=1 AND c.deleted_at IS NULL`,id);
 const ref=task&&taskReferences(task).find(ref=>ref.index===Number(index)&&ref.kind==='image'&&referenceExtension(ref.type)===extension);
 assert(ref,notFound,404);
 const object=await env.BUCKET.get(ref.key,{range:{offset:0,length:ref.size}});
 assert(object,notFound,404);
 const headers={'Content-Type':ref.type,'Content-Length':String(ref.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 if(req.method==='HEAD')await object.body?.cancel?.();
 return new Response(req.method==='HEAD'?null:object.body,{headers});
}
function videoStatus(raw,fallback=null) {
 return typeof raw==='string'&&Object.hasOwn(VIDEO_STATUSES,raw)?VIDEO_STATUSES[raw]:fallback;
}
function videoInteger(value,label){
 const n=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
 assert(Number.isSafeInteger(n)&&n>=0,`${label}须为非负整数。`);
 return n;
}
function videoReferenceURL(raw) {
 assert(typeof raw==='string'&&raw.length<=2048,'参考素材直链不能超过 2048 个字符。');
 let url;
 try{url=safeImageURL(raw);}catch{}
 assert(url?.protocol==='https:','参考素材直链须使用公开的 HTTPS 地址。');
 return url.href;
}
function videoDataURL(bytes,type){
 let base64='';
 // Encode in multiples of three to avoid padding anywhere except the end.
 for(let offset=0;offset<bytes.length;offset+=24_576)base64+=btoa(String.fromCharCode(...bytes.subarray(offset,offset+24_576)));
 return `data:${type};base64,${base64}`;
}
async function storedVideoImage(upload,req,env,user,workspace,remaining) {
 let source,name;
 try{({path:source,name}=JSON.parse(upload));}catch{}
 assert(typeof source==='string'&&typeof name==='string'&&name.length<=240,'参考图来源无效，请重新选择。');
 const task=source.match(/^\/api\/tasks\/([a-f0-9-]{36})\/references\/(\d{1,2})$/);
 const board=workspace==='canvas'&&source.match(/^\/api\/canvas\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/);
 assert(task||board,'参考图来源无效，请重新选择。');
 const response=task?await downloadReference(env,user,workspace,task[1],Number(task[2])):
  await handleCanvas(new Request(new URL(source,req.url)),env,user,board[1],board[2]);
 const type=response.headers.get('Content-Type');
 if(!type?.startsWith('image/')||Number(response.headers.get('Content-Length'))>remaining){
  await response.body?.cancel();throw new AppError('已保存的参考图格式不受支持，或大小超过 16 MiB。',413);
 }
 return new File([await response.blob()],name,{type});
}
async function readVideoInput(req,env,user,workspace) {
 const linkImages=!!env.JITU_VIDEO_REFERENCE_ORIGIN;
 const max=JITU_VIDEO_UPLOAD_LIMIT+65_536;
 const multipart=(req.headers.get('content-type')||'').startsWith('multipart/form-data');
 let input,form;
 if(multipart){
  assert(Number(req.headers.get('content-length')||0)<=max,'视频参考素材上传合计不能超过 16 MiB。',413);
  try{form=await new Response(limitedBody(req.body,max),{headers:{'Content-Type':req.headers.get('content-type')}}).formData();}
  catch(e){if(e instanceof AppError)throw e;throw new AppError('参考素材上传不完整，请重新选择。');}
  assert(!form.has('mask'),'视频参考素材无需上传遮罩。');
  input=Object.fromEntries(form);
  try{
   input.uiSettings=JSON.parse(input.uiSettings||'null');
   for(const {field} of Object.values(JITU_VIDEO_REFERENCE_FIELDS)){
    if(input[field]!=null)input[field]=JSON.parse(input[field]);
   }
  }catch{throw new AppError('创作设置或参考链接无法读取。');}
 }else input=await bodyJSON(req,65_536);
 assert(input&&typeof input==='object'&&!Array.isArray(input),'视频请求格式不正确。');
 const model=input.model??'muse-video',spec=jituVideoModel(model);
 assert(spec,'请选择支持的视频模型。');
 const prompt=typeof input.prompt==='string'?input.prompt.trim():'';
 assert(prompt&&Array.from(prompt).length<=spec.promptLimit,`请描述你想生成的视频，最多 ${spec.promptLimit} 个字符。`);
 const duration=input.duration??input.seconds;
 const seconds=duration==null?0:videoInteger(duration,'视频时长');
 assert(seconds<=spec.maxSeconds,`视频时长须为 1–${spec.maxSeconds} 秒，留空或填写 0 可使用自动时长。`);
 const timeout=input.timeout==null?undefined:videoInteger(input.timeout,'生成超时');
 const extra=input.extra??'';
 assert(typeof extra==='string'&&extra.length<=4000,'创作偏好最多 4000 个字符。');
 let delivery;
 try{delivery=jituVideoDelivery(input);}catch(e){throw new AppError(e.message);}
 // Older browser drafts sent seconds and implicitly used 16:9.
 if(input.duration==null&&input.seconds!=null&&!delivery.aspect_ratio&&input.aspect_ratio==null)delivery.aspect_ratio='16:9';
 const ratio=delivery.aspect_ratio||'';
 const p={mode:'video',prompt,model,size:ratio||'auto',n:1};
 const payload={model,prompt,...(duration==null?{}:{duration:seconds}),...delivery,...(extra.trim()?{extra:extra.trim()}:{}),...(timeout==null?{}:{timeout})};
 const referenceInputs=[],mediaKeys=[],settings={...input.uiSettings,mode:'video',videoModel:model,videoSeconds:seconds,
  videoRatio:spec.ratios.includes(ratio)?ratio:'custom',videoCustomRatio:spec.ratios.includes(ratio)?'':ratio,
  videoJituResolution:delivery.resolution||'',videoSize:delivery.size||'',videoExtra:extra.trim(),videoTimeout:timeout??''};
 let total=0;
 for(const [kind,{field,setting}] of Object.entries(JITU_VIDEO_REFERENCE_FIELDS)){
  const direct=input[field]??[];
  assert(Array.isArray(direct),'每类参考素材须使用数组。');
  const urls=direct.map(videoReferenceURL);
  if(kind==='image'&&input.input_reference!=null&&input.input_reference!=='')urls.unshift(videoReferenceURL(input.input_reference));
  const uploads=form?[...form.getAll(kind),...form.getAll(kind+'[]')]:[];
  const values=[];
  assert(mediaKeys.length+uploads.length+urls.length<=10,'即图视频参考素材合计最多 10 个。');
  for(const upload of uploads){
   const source=kind==='image'&&typeof upload==='string'?await storedVideoImage(upload,req,env,user,workspace,JITU_VIDEO_UPLOAD_LIMIT-total):upload;
   assert(source&&typeof source.arrayBuffer==='function'&&source.size>0,'请选择有效的参考素材。');
   total+=source.size;
   assert(total<=JITU_VIDEO_UPLOAD_LIMIT,'视频参考素材上传合计不能超过 16 MiB。',413);
   const format=jituReferenceFormat(source);
   assert(format?.kind===kind,'参考素材格式不受支持，请检查文件类型。');
   const file=new File([source],source.name,{type:format.type});
   const bytes=new Uint8Array(await file.arrayBuffer());
   if(TYPES.has(format.type))assert(imageInfo(bytes).type===format.type,'图片格式与内容不匹配。');
   const hash=await sha(bytes);
   referenceInputs.push({file,kind,hash});
   mediaKeys.push([kind,hash]);
   if(!linkImages||kind!=='image')values.push(videoDataURL(bytes,format.type));
  }
  settings[setting]=urls.join('\n');
  assert(settings[setting].length<=4096,'同一类型的参考素材链接合计不能超过 4096 个字符。',413);
  if(values.length||urls.length)payload[field]=[...values,...urls];
  for(const url of urls)mediaKeys.push([kind,url]);
 }
 const uiSettings=cleanSettings(settings);
 const taskSettings=input.input_reference?JSON.stringify({...JSON.parse(uiSettings),videoReferenceURL:videoReferenceURL(input.input_reference)}):uiSettings;
 const {images,videos,audios,files,...parameters}=payload;
 const legacyFingerprints=input.seconds!=null&&input.duration==null&&!payload.extra&&timeout==null&&!delivery.resolution&&!delivery.size&&
  mediaKeys.length<=1&&mediaKeys.every(([kind])=>kind==='image')?[String(input.seconds),...mediaKeys.map(([,value])=>value)]:null;
 return {p,conversationId:input.conversationId,uiSettings,taskSettings,payload,fingerprints:[parameters,mediaKeys],legacyFingerprints,referenceInputs};
}
async function toapisFetch(path,key,options={}){
 try{
  return await fetch(TOAPIS+path,{...options,redirect:'error',headers:{...options.headers,Authorization:'Bearer '+key},signal:options.signal||AbortSignal.timeout(90000)});
 }catch{
  throw new AppError('暂时无法连接 ToAPIs，请稍后核对原请求。',504);
 }
}
function toapisError(data,status=null){
 const error=data?.error;
 const code=error?.code??data?.code;
 const message=safeMessage(error?.message??data?.fail_reason??data?.message??error,null);
 const summary={401:'ToAPIs 密钥无效或已失效。',402:'ToAPIs 余额或密钥额度不足。',403:'当前 ToAPIs 密钥没有此模型的权限。',429:'ToAPIs 请求过于频繁，请稍后查询。'}[status];
 return {reason:summary||message||'ToAPIs 未能完成这次请求。',code:code==null?null:safeMessage(String(code),'').slice(0,120),httpStatus:status,upstreamMessage:message};
}
async function toapisJSON(response){
 let data;
 try{data=await response.json();}catch{
  if(response.ok)throw new AppError('ToAPIs 没有返回可读取的结果，请稍后核对原请求。',502);
 }
 if(!response.ok){
  const details=toapisError(data,response.status);
  throw new AppError(details.reason,response.status===401?422:response.status,details);
 }
 return data;
}
async function readCanvasTextInput(req){
 const contentType=req.headers.get('content-type')||'';
 if(!contentType.startsWith('multipart/form-data'))return {input:await bodyJSON(req,65536),files:[]};
 assert(Number(req.headers.get('content-length')||0)<=LIMIT,'参考图合计不能超过 50 MiB。',413);
 let form;
 try{
  form=await new Response(limitedBody(req.body,LIMIT),{headers:{'Content-Type':contentType}}).formData();
 }catch(error){
  if(error instanceof AppError)throw error;
  throw new AppError('参考图没有上传完整，请重新选择。');
 }
 const input=Object.fromEntries([...form].filter(([name])=>name!=='image'));
 for(const field of ['temperature','maxTokens']){
  if(typeof input[field]==='string'&&input[field].trim())input[field]=Number(input[field]);
 }
 return {input,files:form.getAll('image')};
}
async function generateCanvasText(req,env,user){
 const deadline=Date.now()+GENERATION_TIMEOUT_SECONDS*1000;
 const {key,provider}=await requestKey(req,env,user);
 assert(provider==='toapis','生成文本需要使用 ToAPIs 密钥。',422);
 const {input,files}=await readCanvasTextInput(req);
 const model=toapisModel(input?.model,'text');
 assert(model,'请选择支持的 ToAPIs 文本模型。',422);
 assert(Object.keys(input).every(field=>['model','prompt','temperature','maxTokens'].includes(field)),'文本生成只接受文字提示词和图片参考。',422);
 assert(typeof input.prompt==='string'&&input.prompt.trim()&&input.prompt.length<=10000,'请输入 1 至 10000 个字符的文字提示词。',422);
 const {temperature,maxTokens=DEFAULT_TEXT_MAX_TOKENS}=input;
 assert(temperature===undefined||Number.isFinite(temperature)&&temperature>=0&&temperature<=model.temperatureMax,
  `当前模型的温度须在 0–${model.temperatureMax} 之间。`,422);
 assert(Number.isSafeInteger(maxTokens)&&maxTokens>0,'最大输出 token 数须为正整数。',422);
 assert(files.length<=TEXT_IMAGE_LIMIT,`最多可添加 ${TEXT_IMAGE_LIMIT} 张参考图。`,422);
 for(const file of files)await checkFile(file);
 await rate(env.DB,'node-assist:'+user.id,15,60);
 const prompt=input.prompt.trim();
 let messageContent=prompt;
 if(files.length){
  const {image}=await uploadToapisReferences(key,{referenceInputs:files.map(file=>({file,kind:'image'}))},deadline);
  messageContent=[{type:'text',text:prompt},...image.map(url=>({type:'image_url',image_url:{url}}))];
 }
 const response=await toapisFetch('/v1/chat/completions',key,{
  method:'POST',headers:{'Content-Type':'application/json'},signal:generationRequestSignal(deadline),
  body:JSON.stringify({
   model:input.model,messages:[{role:'user',content:messageContent}],stream:false,
   [model.tokenParameter]:maxTokens,...(temperature===undefined?{}:{temperature})
  })
 });
 const data=await toapisJSON(response);
 assert(Date.now()<deadline,'文本生成超过 20 分钟。',504);
 const content=data?.choices?.[0]?.message?.content;
 const text=typeof content==='string'?content:Array.isArray(content)?content.filter(part=>part?.type==='text').map(part=>part.text||'').join(''):'';
 assert(text.trim(),'ToAPIs 没有返回可展示的文本。',502);
 assert(text.length<=TEXT_NODE_CONTENT_LIMIT,'生成文本超过节点容量，请减小最大输出 token 数后重试。',422);
 return json({text});
}
const TOAPIS_UNCONFIRMED='ToAPIs 尚未确认这次提交。请查询原任务或在 ToAPIs 控制台核对，避免重复扣费。';
const TOAPIS_FILE_TYPES={
 image:TYPES,
 video:new Set(['video/mp4','video/quicktime']),
 audio:new Set(['audio/mpeg','audio/wav','audio/x-wav'])
};
async function readToapisInput(req,video){
 let input,form;
 if((req.headers.get('content-type')||'').startsWith('multipart/form-data')){
  try{
   form=await new Response(limitedBody(req.body,LIMIT),{headers:{'Content-Type':req.headers.get('content-type')}}).formData();
   input=Object.fromEntries(form);
   input.uiSettings=JSON.parse(input.uiSettings||'{}');
  }catch(e){
   if(e instanceof AppError)throw e;
   throw new AppError('素材或创作设置无法读取，请重新选择。');
  }
 }else input=await bodyJSON(req,video?256*1024:65536);
 const model=toapisModel(input?.model,video?'video':'image');
 assert(model,'请选择支持的 ToAPIs 模型。');
 const nano=input.model===NANO_BANANA_3;
 const magi=input.model===MAGI_2_5;
 const {prompt,conversationId}=input;
 const settings=input.uiSettings||{};
 cleanSettings(settings);
 const files={
  image:[...(form?.getAll('image')||[]),...(form?.getAll('image[]')||[])],
  video:form?.getAll('video')||[],audio:form?.getAll('audio')||[]
 };
 const nanoTask=nano?settings.bananaTask||'':'';
 const upscale=nanoTask==='upscale';
 const text=prompt??'';
 const optionalPrompt=nanoTask==='svg_layering'&&files.image.length>0;
 assert(typeof text==='string'&&Array.from(magi?text.trim():text).length<=(model.promptLimit||10000)&&
  (upscale?!text.trim():text.trim()||optionalPrompt),upscale?'批量超分无需填写提示词。':'请填写符合当前模型长度限制的提示词。');
 assert(!form?.has('mask')&&input.mode!=='mask','所选 ToAPIs 模型未开放遮罩编辑。');
 const ratio=video?(input.aspect_ratio??settings.videoRatio??(magi?'16:9':undefined)):upscale?'auto':(settings.ratio??input.size);
 assert(model.ratios.includes(ratio),'请选择当前模型支持的宽高比。');
 const parameters={model:input.model,...(upscale||!text.trim()?{}:{prompt:text.trim()})};
 let magiLinks;
 if(video){
  const seconds=Number(input.seconds??model.defaultSeconds),resolution=(magi?settings.videoResolution:settings.videoResolution||undefined)??model.defaultResolution??model.resolutions.at(-1);
  const mode=magi?settings.videoInputMode??'text':settings.videoInputMode||'reference';
  assert(Number.isInteger(seconds)&&seconds>=model.minSeconds&&seconds<=model.maxSeconds,'请选择当前视频模型支持的时长。');
  assert(model.resolutions.includes(resolution),'请选择当前视频模型支持的分辨率。');
  if(magi){
   assert(Object.hasOwn(MAGI_VIDEO_MODES,mode),'请选择 MAGI-2.5 的生成模式。');
   assert(videoRatiosForMode(model,mode).includes(ratio),'首尾帧模式不支持 21:9。');
   assert(!input.input_reference,'请在 MAGI-2.5 设置中填写素材链接。');
   magiLinks=Object.fromEntries(Object.entries(MAGI_LINK_FIELDS).map(([kind,field])=>[kind,magiVideoLinks(settings[field])]));
   const counts=Object.fromEntries(Object.keys(magiLinks).map(kind=>[kind,files[kind].length+magiLinks[kind].length]));
   const problem=magiVideoMediaError(mode,counts);
   assert(!problem,problem);
   assert(counts.image<=model.references&&counts.video<=model.videoReferences&&counts.audio<=model.audioReferences,'参考素材数量超过模型限制。');
   for(const kind of Object.keys(magiLinks))magiLinks[kind]=magiLinks[kind].map(link=>{
    try{return safeImageURL(link).href;}catch{throw new AppError('素材链接必须是公网可访问的 HTTP(S) 地址。');}
   });
   const seed=settings.magiSeed;
   if(seed!=null&&seed!==''){
    assert(/^\d+$/.test(String(seed))&&Number(seed)<=MAGI_SEED_MAX,`随机种子须为 0 至 ${MAGI_SEED_MAX} 的整数。`);
    parameters.seed=settings.magiSeed=Number(seed);
   }
   parameters.generate_audio=settings.magiGenerateAudio??true;
   parameters.video_generation_mode=MAGI_VIDEO_MODES[mode];
  }else{
   assert(['reference','first','both','last'].includes(mode)&&(mode!=='last'||input.model==='happywan'),'请选择当前视频模型支持的参考方式。');
   if(mode!=='reference'){
    assert(files.image.length===(mode==='both'?2:1)&&!files.video.length&&!files.audio.length&&!input.input_reference,'请按首尾帧顺序添加所需图片。');
   }
  }
  Object.assign(parameters,{duration:seconds,resolution,[input.model==='happywan'?'ratio':'aspect_ratio']:model.adaptiveFrames&&mode!=='reference'?'adaptive':ratio});
  Object.assign(settings,{videoProvider:'toapis',videoModel:input.model,videoRatio:ratio,videoSeconds:seconds,videoResolution:resolution,videoInputMode:mode,mode:'video'});
 }else{
  assert(Number(input.n)===1,'当前 ToAPIs 模型每次只提交一次生成。');
  assert(['text','edit'].includes(input.mode)&&(files.image.length>0)===(input.mode==='edit'),'请按创作模式添加参考图。');
  if(upscale)assert(files.image.length>0,'请上传待超分的图片。');
  if(model.resolutions.length){
   const resolutions=nano?nanoBananaResolutions(nanoTask):model.resolutions;
   const resolution=Number(settings.resolution??(nano?resolutions[0]:undefined));
   assert(resolutions.includes(resolution),'请选择当前模型支持的清晰度。');
   settings.resolution=resolution;
   parameters.resolution=imageResolutionValue(resolution);
   parameters.n=1;
  }
  if(!upscale)parameters[input.model==='doubao-seedream-5-5'?'aspect_ratio':'size']=ratio;
  if(nano){
   const choices=nanoBananaOptions(settings);
   for(const field of Object.keys(nanoBananaOptions({})))if(settings[field]!=null){
    assert(Object.hasOwn(choices[field]||{},settings[field]),'当前 Nano Banana 3 模式不支持所选设置。');
   }
   if(nanoTask)parameters.task=nanoTask;
   if(settings.bananaBackground&&settings.bananaBackground!=='auto')parameters.background=settings.bananaBackground;
   if(settings.bananaFormat&&settings.bananaFormat!=='auto')parameters.output_format=settings.bananaFormat;
   const metadata={};
   if(settings.bananaGrounding&&settings.bananaGrounding!=='none')metadata.grounding=settings.bananaGrounding;
   if(settings.bananaThinking&&settings.bananaThinking!=='auto')metadata.thinkingConfig={thinkingLevel:settings.bananaThinking};
   if(settings.bananaMediaResolution&&settings.bananaMediaResolution!=='auto')metadata.media_resolution=settings.bananaMediaResolution;
   if(Object.keys(metadata).length)parameters.metadata=metadata;
  }
  Object.assign(settings,{imageProvider:'toapis',model:input.model,ratio,count:1,mode:input.mode});
 }
 assert(files.image.length<=model.references&&files.video.length<=(model.videoReferences||0)&&files.audio.length<=(model.audioReferences||0),'参考素材数量超过模型限制。');
 let referenceURL=null;
 if(input.input_reference){
  assert(video&&settings.videoInputMode==='reference'&&!files.image.length&&typeof input.input_reference==='string'&&input.input_reference.length<=2048,'请上传参考图或填写一条图片直链。');
  let url;
  try{url=safeImageURL(input.input_reference);}catch{}
  assert(url?.protocol==='https:','参考图直链必须使用 HTTPS。');
  referenceURL=url.href;
 }
 const referenceInputs=[];
 for(const [kind,items] of Object.entries(files)){
  for(const file of items){
   assert(file?.size>0&&file.size<=(kind==='image'?20*1024*1024:kind==='audio'?15_000_000:50_000_000)&&TOAPIS_FILE_TYPES[kind].has(file.type),'请使用当前模型支持的素材类型和文件大小。',422);
   const checked=kind==='image'?await checkFile(file):null;
   if(upscale&&settings.resolution===8192&&checked?.info.width&&checked.info.height){
    assert(checked.info.width*checked.info.height>=2_097_153,'8K 超分要求每张原图至少有 2,097,153 个像素。');
   }
   const hash=checked?.hash??await sha(await file.arrayBuffer());
   referenceInputs.push({file,kind,hash});
  }
 }
 const uiSettings=cleanSettings(settings);
 return {
  p:{mode:video?'video':input.mode,model:input.model,prompt:text.trim(),size:ratio,n:1},
  conversationId,uiSettings,taskSettings:referenceURL?JSON.stringify({...JSON.parse(uiSettings),videoReferenceURL:referenceURL}):uiSettings,
  parameters,referenceURL,referenceInputs,magiLinks,
  fingerprints:[parameters,settings.videoInputMode,referenceURL,...(magiLinks?[magiLinks]:[]),...referenceInputs.map(({kind,hash})=>[kind,hash])]
 };
}
const toapisTaskPath=(task,id)=>task.model==='midjourney'?'/v1/midjourney/'+encodeURIComponent(id):
 '/v1/'+(task.mode==='video'?'videos':'images')+'/generations/'+encodeURIComponent(id);
async function uploadToapisReferences(key,input,deadline){
 const media={image:[],video:[],audio:[]};
 for(const {file,kind} of input.referenceInputs){
  const form=new FormData();
  form.set('file',file);
  const result=await toapisJSON(await toapisFetch('/v1/uploads/'+kind+'s',key,{method:'POST',body:form,signal:generationRequestSignal(deadline)}));
  assert(result?.success!==false&&typeof result?.data?.url==='string','ToAPIs 没有返回可用的素材地址。',502);
  media[kind].push(safeImageURL(result.data.url).href);
 }
 if(input.referenceURL)media.image.push(input.referenceURL);
 if(input.magiLinks)for(const kind of Object.keys(media))media[kind].push(...input.magiLinks[kind]);
 return media;
}
function toapisPayload(input,media,idem){
 const payload={...input.parameters};
 const {model,mode}=input.p;
 if(model!=='midjourney')payload.client_business_id=idem;
 if(mode!=='video'){
  if(media.image.length)payload[toapisModel(model,'image').imageField]=media.image;
  return payload;
 }
 const {videoInputMode}=JSON.parse(input.uiSettings);
 const frames=videoInputMode!=='reference';
 if(model==='muse-video-2'){
  if(frames){
   payload.first_frame_image=media.image[0];
   if(videoInputMode==='both')payload.last_frame_image=media.image[1];
  }else if(media.image.length)payload.image_urls=media.image;
  if(media.video.length)payload.video_urls=media.video;
  if(media.audio.length)payload.audio_urls=media.audio;
 }else if(model==='magi-2'||model===MAGI_2_5){
  if(model==='magi-2')payload.video_generation_mode=frames?'first_frame_image_to_video':Object.values(media).some(list=>list.length)?'reference_to_video':'text_to_video';
  if(media.image.length)payload.image_urls=frames?media.image.slice(0,1):media.image;
  if(videoInputMode==='both')payload.last_frame_url=media.image[1];
  if(media.video.length)payload.video_urls=media.video;
  if(media.audio.length)payload.audio_urls=media.audio;
 }else{
  const roles={first:['first_frame'],both:['first_frame','last_frame'],last:['last_frame']};
  if(media.image.length)payload.image_with_roles=media.image.map((url,index)=>({url,role:frames?roles[videoInputMode][index]:'reference_image'}));
  if(media.video.length)payload.video_with_roles=media.video.map(url=>({url,role:'reference_video'}));
  if(media.audio.length)payload.audio_with_roles=media.audio.map(url=>({url,role:'reference_audio'}));
 }
 return payload;
}
async function createTask(req,env,user,workspace,video=false) {
  const {key,profileId,provider}=await requestKey(req,env,user), isToapis=provider==='toapis', idem=req.headers.get('idempotency-key');assert(/^[a-f0-9-]{36}$/.test(idem||''),'提交标记无效，请刷新页面。');
  const requestedProvider=req.headers.get('x-api-provider');
  assert(!requestedProvider||requestedProvider===provider,'请选择与模型供应商一致的 API 密钥。',422);
  assert(Number(req.headers.get('content-length')||0)<=LIMIT,'上传总大小不能超过 50 MiB。',413);
  let p, forward, headers={}, fingerprints=[],conversationId=null,uiSettings=null,taskSettings=null,legacyFingerprints=null,referenceInputs=[];
 let toapisInput,jituVideoPayload;
  if(isToapis){
   toapisInput=await readToapisInput(req,video);
   ({p,fingerprints,conversationId,uiSettings,taskSettings,referenceInputs}=toapisInput);
   headers['Content-Type']='application/json';
  }else if(video){
   ({p,payload:jituVideoPayload,fingerprints,legacyFingerprints,conversationId,uiSettings,taskSettings,referenceInputs}=await readVideoInput(req,env,user,workspace));
   headers['Content-Type']='application/json';
  }else if((req.headers.get('content-type')||'').startsWith('multipart/form-data')) {
    let form;try {form=await new Response(limitedBody(req.body,LIMIT),{headers:{'Content-Type':req.headers.get('content-type')}}).formData();} catch(e) {if(e instanceof AppError)throw e;throw new AppError('图片上传不完整，请重新选择图片。');}
    p=validateParams(Object.fromEntries(['mode','model','prompt','n','size'].map(k=>[k,form.get(k)])));
    conversationId=form.get('conversationId');try{uiSettings=cleanSettings(JSON.parse(form.get('uiSettings')||'null'));}catch(e){if(e instanceof AppError)throw e;throw new AppError('创作设置无法读取。');}
    assert(p.mode!=='text','文生图不需要上传图片。');
    const files=[...form.getAll('image'),...form.getAll('image[]')];assert(files.length>=1&&files.length<=16,'请选择 1 至 16 张参考图。');
    const mask=form.get('mask');const total=files.reduce((n,f)=>n+(f.size||0),0)+(mask?.size||0);assert(total+enc.encode(p.prompt).length+65536<=LIMIT,'参考图和遮罩合计过大，请控制在 50 MiB 以内。',413);
    let first;for(let i=0;i<files.length;i++){const checked=await checkFile(files[i]);if(!i)first=checked.info;fingerprints.push(checked.hash);referenceInputs.push({file:files[i],kind:'image',hash:checked.hash});}
    if(p.mode==='mask'){assert(mask,'局部编辑需要上传 PNG 遮罩。');const checked=await checkFile(mask,true);assert(first.width&&first.height,'局部编辑的第一张参考图请使用 PNG 或 JPG。');assert(first.width===checked.info.width&&first.height===checked.info.height,'遮罩的宽度和高度必须与第一张参考图完全相同。');fingerprints.push(checked.hash);referenceInputs.push({file:mask,kind:'mask',hash:checked.hash});}
    else assert(!mask,'图生图模式请不要上传遮罩。');
    forward=new FormData();for(const k of ['model','prompt','n','size'])forward.set(k,String(p[k]));forward.set('async','true');
    for(const [i,file] of files.entries()){
     const named=file.name.length>0&&file.name.length<=180&&!/[\r\n]/.test(file.name)&&p.prompt.includes(file.name);
     forward.append(files.length===1?'image':'image[]',file,named?file.name:`reference-${i}.${file.type.split('/')[1]}`);
    }
    if(mask)forward.set('mask',mask,'mask.png');
  } else {const input=await bodyJSON(req,20000);p=validateParams(input);conversationId=input.conversationId;uiSettings=cleanSettings(input.uiSettings);assert(p.mode==='text','图生图请通过上传窗口选择参考图片。');forward=JSON.stringify({model:p.model,prompt:p.prompt,n:p.n,size:p.size,async:true});headers['Content-Type']='application/json';}
  taskSettings??=uiSettings;
  const reusable=task=>task.upstream_id||['succeeded','failed','expired','timed_out'].includes(task.status)||(video||isToapis)&&task.status==='unknown';
  const keyHash=await profileHash(provider,key);
  const makeFingerprint=parts=>sha(JSON.stringify([p.mode,p.model,p.prompt,p.n,p.size,parts,keyHash,...(conversationId?[conversationId]:[])]));
  const fingerprint=await makeFingerprint(fingerprints);
  const legacyFingerprint=legacyFingerprints?await makeFingerprint(legacyFingerprints):null;
  const sameSubmission=task=>task.fingerprint===fingerprint||legacyFingerprint&&task.fingerprint===legacyFingerprint;
  const existing=await one(env.DB,'SELECT * FROM tasks WHERE user_id=? AND idempotency_key=?',user.id,idem);
  if(existing){await visibleTask(env,user,existing.id,workspace);assert(sameSubmission(existing),'恢复原提交时，请保持原来的文字、参数和图片不变。',409);if(reusable(existing))return json({task:publicTask(existing)});}
  if(workspace==='canvas'&&!isToapis&&!video)assert(JITU_IMAGE_MODELS.includes(p.model),'请选择此节点支持的图片模型。',422);
  await rate(env.DB,`generate:${user.id}`,20,60);
  let task;
  await withStorageLock(env,user,async check=>{
   const current=await one(env.DB,'SELECT * FROM tasks WHERE user_id=? AND idempotency_key=?',user.id,idem);
   if(current){await visibleTask(env,user,current.id,workspace);assert(sameSubmission(current),'恢复原提交时，请保持原参数不变。',409);task=current;}
   const taskId=current?.id||uid();
   const target=current?.conversation_id||conversationId||taskId;
   const {conversation:chat,legacy}=await checkConversationTarget(env,user,workspace,target);
   const layout=JSON.parse(chat?.canvas_layout||'{}');
   assert(!layout['node:'+idem]?.deleted&&!layout['task:'+idem]?.deleted,'这次创作已删除。',404);
   const title=p.prompt||nanoBananaTasks[toapisInput?.parameters.task];
   let reserve=current?0:4096+textBytes(p.prompt)+textBytes(p.model)+textBytes(p.size)+textBytes(taskSettings);
   if(!current)reserve+=chat?Math.max(0,textBytes(uiSettings||chat.settings)-textBytes(chat.settings)):512+textBytes((legacy?.prompt||title).slice(0,60))+textBytes(uiSettings);
   if(referenceInputs.length&&(!current||current.reference_files==null||current.references_ready===0)){
    const refs=referenceManifest(user.id,taskId,referenceInputs),oldRefs=current?taskReferences(current):[];
    reserve+=Math.max(0,textBytes(JSON.stringify(refs))+refs.reduce((n,r)=>n+r.size,0)-textBytes(current?.reference_files)-oldRefs.reduce((n,r)=>n+Number(r.size||0),0));
   }
   await enforceStorage(env,user,target,reserve,check);
   if(!current){
    conversationId=await ensureConversation(env,user,workspace,target,title,uiSettings);
    await run(env.DB,'INSERT INTO tasks (id,user_id,idempotency_key,fingerprint,mode,prompt,model,size,count,status,created_at,updated_at,conversation_id,ui_settings,api_profile_id,api_key_hash,provider) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',taskId,user.id,idem,fingerprint,p.mode,p.prompt,p.model,p.size,p.n,'submitting',now(),now(),conversationId,taskSettings,profileId,keyHash,provider);
    await run(env.DB,'UPDATE conversations SET settings=COALESCE(?,settings),updated_at=? WHERE id=? AND user_id=?',uiSettings,now(),conversationId,user.id);
    task=await one(env.DB,'SELECT * FROM tasks WHERE id=?',taskId);
   }
   if(reusable(task))return;
   try{
    await saveTaskReferences(env,user,task,referenceInputs);
    await check();
    await enforceStorage(env,user,task.conversation_id||task.id,0,check);
   }catch(e){
    const statusFilter=video||isToapis?"status='submitting'":"status<>'timed_out'";
    await run(env.DB,`UPDATE tasks SET status=?,error=?,updated_at=? WHERE id=? AND ${statusFilter}`,video||isToapis?'submitting':'unknown',storedError(e),now(),task.id);
    throw e;
   }
  });
  if(reusable(task))return json({task:publicTask(task)});
  await expireTimedOutTasks(env,user.id);
  task=await visibleTask(env,user,task.id);
  if(task.status==='timed_out')return json({task:publicTask(task)});
  if(jituVideoPayload){
   if(env.JITU_VIDEO_REFERENCE_ORIGIN)await addJituVideoReferenceLinks(env,task,jituVideoPayload);
   forward=JSON.stringify(jituVideoPayload);
  }
  if(video||isToapis){
   // A local submission can claim the paid request only once.
   const claimed=await one(env.DB,`UPDATE tasks SET status='unknown',error=?,updated_at=?,next_upstream_query=? WHERE id=? AND status='submitting' RETURNING id`,isToapis?TOAPIS_UNCONFIRMED:VIDEO_UNKNOWN,now(),isToapis?now()+120:null,task.id);
   if(!claimed)return json({task:publicTask(await visibleTask(env,user,task.id))});
  }
  if(isToapis){
   try{
    const media=await uploadToapisReferences(key,toapisInput,generationDeadline(task));
    await visibleTask(env,user,task.id,workspace);
    forward=JSON.stringify(toapisPayload(toapisInput,media,idem));
   }catch(e){
    await expireTimedOutTasks(env,user.id);
    const latest=await visibleTask(env,user,task.id);
    if(latest.status==='timed_out')return json({task:publicTask(latest)});
    await run(env.DB,"UPDATE tasks SET status='submitting',error=?,next_upstream_query=NULL WHERE id=? AND status='unknown' AND upstream_id IS NULL",storedError(e),task.id);
    throw e;
   }
  }
  const activityId=uid(),startedAt=now();
  await run(env.DB,"INSERT INTO api_activity(id,task_id,user_id,email,started_at,source,mode,model,requested_count,outcome,task_status,updated_at) VALUES (?,?,?,?,?,'live',?,?,?,'pending',?,?)",activityId,task.id,user.id,user.email,startedAt,p.mode,p.model,p.n,task.status,startedAt);
  let data,responseStatus=null;
  try{
   const endpoint=isToapis?(video?'/v1/videos/generations':p.model==='midjourney'?'/v1/midjourney/generations/imagine':'/v1/images/generations'):video?'/v1/videos':p.mode==='text'?'/v1/images/generations':'/v1/images/edits';
   const response=await (isToapis?toapisFetch:upstream)(endpoint,key,{method:'POST',headers:{...headers,'Idempotency-Key':idem},body:forward,signal:generationRequestSignal(generationDeadline(task))});
   responseStatus=response.status;data=await (isToapis?toapisJSON:upstreamJSON)(response,video);
   const id=data.id??data.jitu?.request_id;assert(id!=null&&/^[a-zA-Z0-9_-]{1,150}$/.test(String(id)),isToapis?TOAPIS_UNCONFIRMED:video?VIDEO_UNKNOWN:'生图服务未返回有效任务编号，请保留原提交并稍后核对。',502);
   const acceptedStatus=video||isToapis?videoStatus(data.status,'queued'):data.data?'succeeded':['queued','running','succeeded','failed','expired'].includes(data.status)?data.status:'queued';
   await run(env.DB,"UPDATE api_activity SET outcome='accepted',http_status=?,responded_at=?,upstream_id=?,task_status=COALESCE((SELECT status FROM tasks WHERE id=api_activity.task_id),?),updated_at=? WHERE id=?",responseStatus,now(),String(id),acceptedStatus,now(),activityId);
  }
  catch(e){const ambiguous=!responseStatus||e.status>=500||responseStatus===429||(video||isToapis)&&responseStatus===409||(responseStatus>=200&&responseStatus<300);
   await run(env.DB,'UPDATE api_activity SET outcome=?,http_status=?,responded_at=?,updated_at=? WHERE id=?',ambiguous?'unknown':'rejected',responseStatus,now(),now(),activityId);
   await expireTimedOutTasks(env,user.id);
   const latest=await visibleTask(env,user,task.id);
   if(latest.status==='timed_out')return json({task:publicTask(latest)});
   await run(env.DB,`UPDATE tasks SET status=?,error=?,updated_at=? WHERE id=? AND status<>'timed_out' AND (?=0 OR upstream_id IS NULL)`,ambiguous?'unknown':'failed',(video||isToapis)&&ambiguous?(isToapis?TOAPIS_UNCONFIRMED:VIDEO_UNKNOWN):storedError(e),now(),task.id,isToapis?1:0);
   if((video||isToapis)&&ambiguous)return json({task:publicTask(await visibleTask(env,user,task.id))},202);
   throw e;
  }
  await expireTimedOutTasks(env,user.id);
  if((await visibleTask(env,user,task.id)).status==='timed_out')return json({task:publicTask(await visibleTask(env,user,task.id))});
  const upstreamID=data.id??data.jitu?.request_id;assert(upstreamID!=null,'生图服务未返回任务编号，请保留原提交并稍后核对。',502);
  assert(/^[a-zA-Z0-9_-]{1,150}$/.test(String(upstreamID)),'生图服务返回的任务编号无法识别，请联系支持核对。',502);
  if(isToapis){
   const status=videoStatus(data.status,'queued');
   const media=status==='succeeded'?toapisMedia(data,task):[];
   const effective=status==='succeeded'&&!media.length?'running':status;
   await run(env.DB,`UPDATE tasks SET upstream_id=?,status=?,error=?,updated_at=?,next_upstream_query=?,upstream_expires_at=?,upstream_media=?,upstream_billing=? WHERE id=? AND status='unknown' AND created_at>?`,
    String(upstreamID),effective,effective==='failed'?JSON.stringify(toapisError(data)):null,now(),now()+8,toapisExpiry(data),media.length?JSON.stringify(media):null,toapisBilling(data),task.id,now()-GENERATION_TIMEOUT_SECONDS);
   return json({task:publicTask(await visibleTask(env,user,task.id))},202);
  }
  const status=video?videoStatus(data.status,'queued'):data.data?'succeeded':['queued','running','succeeded','failed','expired'].includes(data.status)?data.status:'queued';
  const error=status==='failed'?JSON.stringify((video?videoError:explainUpstreamError)(data)):video&&status==='unknown'?VIDEO_UNKNOWN:null;
  await run(env.DB,`UPDATE tasks SET upstream_id=?,status=?,error=?,updated_at=? WHERE id=? AND status<>'timed_out' AND created_at>?`,String(upstreamID),status,error,now(),task.id,now()-GENERATION_TIMEOUT_SECONDS);
  let saved=await visibleTask(env,user,task.id);
  if(video)return json({task:publicTask(saved)},202);
  if(saved.status==='succeeded'&&data.data)saved=await archiveTaskResult(env,user,saved,data);
  return json({task:publicTask(saved),result:saved.status==='succeeded'&&data.data?(saved.results_ready?savedResult(saved):removeDeletedImages(saved,data)):undefined},202);
}
export function publicTask(t) {
 if(ACTIVE_TASK_STATUSES.includes(t.status)&&generationDeadline(t)<=Date.now()){
  t={...t,status:'timed_out',error:t.mode==='video'?VIDEO_TIMEOUT_MESSAGE:GENERATION_TIMEOUT_MESSAGE};
 }
 const errorInfo=readTaskError(t.error);let uiSettings=null;try{uiSettings=JSON.parse(t.ui_settings);}catch{}return {id:t.id,conversationId:t.conversation_id||t.id,uiSettings,provider:t.provider||'jitu',billing:t.upstream_billing?JSON.parse(t.upstream_billing):null,expiresAt:t.upstream_expires_at||null,apiProfileId:t.api_profile_id||null,references:(t.references_ready===0?[]:taskReferences(t)).map(({index,kind,name,type,size})=>({index,kind,name,type,size})),upstreamId:t.upstream_id,idempotencyKey:t.idempotency_key,mode:t.mode,prompt:t.prompt,model:t.model,size:t.size,n:t.count,savedImages:taskResults(t).filter(f=>f.ready).map(({index,type,size})=>({index,type,size})),resultCount:t.result_count||t.count,deletedImages:t.deleted_result_mask?Array.from({length:t.result_count||t.count},(_,index)=>index).filter(index=>resultDeleted(t,index)):[],resultsSaved:!!t.results_ready,saveError:t.result_error||null,status:isExpiredTask(t)?'expired':t.status,error:errorInfo?.reason||null,errorInfo,createdAt:t.created_at,updatedAt:t.updated_at,charged:t.charged,balance:t.balance};}
function toapisExpiry(data){
 const value=Number(data?.expires_at);
 return Number.isSafeInteger(value)&&value>0?value:null;
}
function toapisBilling(data){
 const value=data?.billing;
 if(!['pending','settled','refunded'].includes(value?.status))return null;
 const billing={status:value.status};
 for(const field of ['credits','cost_usd']){
  if(typeof value[field]==='string'&&/^\d+(\.\d+)?$/.test(value[field]))billing[field]=value[field];
 }
 return JSON.stringify(billing);
}
const imageResultLimit=task=>task.provider==='toapis'&&task.model===NANO_BANANA_3?30:16;
const vectorType='image/svg+xml';
function toapisMedia(data,task){
 let items=task.model==='midjourney'&&data.grid_image_url?[{url:data.grid_image_url}]:data.result?.data;
 if(!Array.isArray(items))return [];
 const vector=task.model===NANO_BANANA_3&&JSON.parse(task.ui_settings||'{}')?.bananaTask==='svg_layering';
 if(vector){
  // ToAPIs returns SVG first and PNG second. Keep the raster preview in the primary result slot.
  const [svg,png]=items;
  if(svg?.output_format!=='svg'||png?.output_format!=='png')return [];
  items=[png,svg];
 }
 const media=items.slice(0,imageResultLimit(task)).flatMap((item,index)=>{
  if(typeof item?.url!=='string')return [];
  const urls={};
  for(const field of ['url','fallback_url']){
   if(typeof item[field]==='string'&&item[field].length<=4096){
    try{urls[field]=safeImageURL(item[field]).href;}catch{}
   }
  }
  return urls.url?[{...urls,...(vector&&index===1?{vector:true}:{})}]:[];
 });
 return vector&&media.length!==2?[]:media;
}
function readUpstreamMedia(task){
 try{const value=JSON.parse(task.upstream_media);return Array.isArray(value)?value:[];}catch{return [];}
}
function isExpiredTask(task){
 if(task.status!=='succeeded'||taskResults(task).some(file=>file.ready))return false;
 if(task.provider==='toapis')return task.upstream_expires_at>0&&task.upstream_expires_at<=now();
 return task.mode!=='video'&&task.created_at+43200<now();
}
async function toapisTaskResult(env,user,task,req,archive){
 const {id}=task;
 if(task.results_ready)return {task:publicTask(task),result:savedResult(task)};
 if(task.status==='succeeded'){
  const media={data:readUpstreamMedia(task)};
  if(task.mode!=='video'&&archive&&media.data.length&&!isExpiredTask(task))task=await archiveTaskResult(env,user,task,media);
  return {task:publicTask(task),result:task.mode==='video'?undefined:(task.results_ready?savedResult(task):removeDeletedImages(task,media))};
 }
 const providerID=task.upstream_id||(task.status==='unknown'&&task.model!=='midjourney'?task.idempotency_key:null);
 if(!providerID||!['queued','running','unknown'].includes(task.status))return {task:publicTask(task)};
 const claimed=await one(env.DB,`UPDATE tasks SET next_upstream_query=? WHERE id=? AND status IN ('queued','running','unknown') AND COALESCE(next_upstream_query,0)<=? RETURNING id`,now()+8+Math.floor(Math.random()*3),id,now());
 if(!claimed)return {task:publicTask(await visibleTask(env,user,id))};
 const key=await taskKey(req,env,user,task);
 const response=await toapisFetch(toapisTaskPath(task,providerID),key,{signal:generationRequestSignal(generationDeadline(task))});
 if(response.status===404&&!task.upstream_id){
  await response.body?.cancel();
  await expireTimedOutTasks(env,user.id);
  await run(env.DB,"UPDATE tasks SET next_upstream_query=? WHERE id=? AND status IN ('queued','running','unknown')",now()+30,id);
  return {task:publicTask(task)};
 }
 if(response.status===429||response.status===503){
  const retry=response.headers.get('Retry-After');
  const seconds=retry==null?0:/^\d+$/.test(retry)?Number(retry):Math.ceil((Date.parse(retry)-Date.now())/1000);
  await run(env.DB,'UPDATE tasks SET next_upstream_query=? WHERE id=?',now()+Math.max(15,Math.min(Number.isFinite(seconds)?seconds:0,86400)),id);
 }
 const data=await toapisJSON(response);
 await expireTimedOutTasks(env,user.id);
 const status=videoStatus(data?.status);
 assert(status,'暂时无法识别 ToAPIs 任务状态，请稍后再查询。',502);
 const upstreamID=String(data.id||task.upstream_id||'');
 assert(/^[a-zA-Z0-9_-]{1,150}$/.test(upstreamID),'ToAPIs 未返回有效任务编号。',502);
 const media=status==='succeeded'?toapisMedia(data,task):[];
 // Some models report completion before the downloadable file is available.
 const accepted=status==='succeeded'&&!media.length?'running':status;
 const error=accepted==='failed'?JSON.stringify(toapisError(data)):null;
 await run(env.DB,`UPDATE tasks SET upstream_id=?,status=?,error=?,updated_at=?,upstream_expires_at=COALESCE(?,upstream_expires_at),upstream_media=COALESCE(?,upstream_media),upstream_billing=COALESCE(?,upstream_billing)
   WHERE id=? AND created_at>? AND status IN ('queued','running','unknown') AND NOT(status='running' AND ?='queued')`,
 upstreamID,accepted,error,now(),toapisExpiry(data),media.length?JSON.stringify(media):null,toapisBilling(data),id,now()-GENERATION_TIMEOUT_SECONDS,accepted);
 task=await visibleTask(env,user,id);
 if(task.status==='succeeded')return toapisTaskResult(env,user,task,req,archive);
 return {task:publicTask(task)};
}
async function openToapisVideo(task,req){
 const range=req.headers.get('range');
 const source=readUpstreamMedia(task)[0];
 for(const address of [source?.url,source?.fallback_url].filter(Boolean)){
  let url=safeImageURL(address);
  try{
   for(let redirects=0;redirects<4;redirects++){
    const response=await fetch(url.href,{redirect:'manual',headers:range?{Range:range}:{},signal:AbortSignal.any([req.signal,AbortSignal.timeout(90000)])});
    if(response.ok||response.status===416)return response;
    await response.body?.cancel();
    const location=response.headers.get('location');
    if(response.status<300||response.status>=400||!location)break;
    url=safeImageURL(new URL(location,url).href);
   }
  }catch{
   if(req.signal.aborted)break;
  }
 }
 throw new AppError('暂时无法读取 ToAPIs 视频，请稍后重试。',502);
}
async function taskResult(env,user,id,req,workspace=null,{archive=true}={}) {
  await expireTimedOutTasks(env,user.id);
  const task=await visibleTask(env,user,id,workspace);
  try {
   if(task.provider==='toapis')return await toapisTaskResult(env,user,task,req,archive);
   if(task.mode==='video')return await videoTaskResult(env,user,task,req);
   return await imageTaskResult(env,user,task,req,archive);
  } catch(e) {
   if(ACTIVE_TASK_STATUSES.includes(task.status)&&generationDeadline(task)<=Date.now()){
    await expireTimedOutTasks(env,user.id);
    const latest=await visibleTask(env,user,id);
    if(latest.status==='timed_out')return {task:publicTask(latest)};
   }
   throw e;
  }
}
async function imageTaskResult(env,user,task,req,archive) {
  const {id}=task;
  if(task.results_ready)return {task:publicTask(task),result:savedResult(task)};
  const partial=taskResults(task).some(f=>f.ready);
  if(partial&&!req.headers.get('x-api-profile')&&!req.headers.get('x-jitu-key'))return {task:publicTask(task),result:savedResult(task)};
  if(task.status==='timed_out'||!task.upstream_id)return {task:publicTask(task)};
  if(task.created_at+43200<now()){if(partial)return {task:publicTask(task),result:savedResult(task)};await run(env.DB,'UPDATE tasks SET status=?,updated_at=? WHERE id=?','expired',now(),task.id);return {task:publicTask({...task,status:'expired'})};}
  const key=await taskKey(req,env,user,task);
  const options=ACTIVE_TASK_STATUSES.includes(task.status)?{signal:generationRequestSignal(generationDeadline(task))}:{};
  const data=await upstreamJSON(await upstream(`/v1/images/tasks/${encodeURIComponent(task.upstream_id)}`,key,options));
  await expireTimedOutTasks(env,user.id);
  if((await visibleTask(env,user,id)).status==='timed_out')return {task:publicTask(await visibleTask(env,user,id))};
  assert(['queued','running','succeeded','failed','expired'].includes(data.status),'暂时无法识别生成状态，请稍后再查询。',502);
  const error=data.status==='failed'?JSON.stringify(explainUpstreamError(data)):null;
  await run(env.DB,`UPDATE tasks SET status=?,error=?,updated_at=?,charged=COALESCE(?,charged),balance=COALESCE(?,balance) WHERE id=? AND status<>'timed_out' AND results_ready=0 AND (status NOT IN ('submitting','unknown','queued','running') OR created_at>?) AND (status<>'succeeded' OR ?='succeeded')`,data.status,error,now(),data.result?.jitu?.charged??null,data.result?.jitu?.balance??null,task.id,now()-GENERATION_TIMEOUT_SECONDS,data.status);
  let saved=await visibleTask(env,user,id);
  if(archive&&saved.status==='succeeded'&&!saved.results_ready&&data.status==='succeeded')saved=await archiveTaskResult(env,user,saved,data.result);
  return {task:publicTask(saved),result:saved.status==='succeeded'?(saved.results_ready?savedResult(saved):removeDeletedImages(saved,data.result)||savedResult(saved)):undefined};
}
async function videoTaskResult(env,user,task,req) {
 if(!task.upstream_id||!ACTIVE_TASK_STATUSES.includes(task.status))return {task:publicTask(task)};
 const key=await taskKey(req,env,user,task);
 const data=await upstreamJSON(await upstream(`/v1/videos/${encodeURIComponent(task.upstream_id)}`,key,{signal:generationRequestSignal(generationDeadline(task))}),true);
 await expireTimedOutTasks(env,user.id);
 const status=videoStatus(data.status);
 assert(status,'暂时无法识别视频生成状态，请稍后再查询。',502);
 const error=status==='failed'?JSON.stringify(videoError(data)):status==='unknown'?VIDEO_UNKNOWN:null;
 await run(env.DB,`UPDATE tasks SET status=?,error=?,updated_at=?,charged=COALESCE(?,charged),balance=COALESCE(?,balance)
   WHERE id=? AND created_at>? AND status IN ('queued','running','unknown') AND NOT(status='running' AND ?='queued')`,
  status,error,now(),data.charged??data.jitu?.charged??null,data.balance??data.jitu?.balance??null,task.id,now()-GENERATION_TIMEOUT_SECONDS,status);
 return {task:publicTask(await visibleTask(env,user,task.id))};
}
async function downloadVideo(env,user,workspace,id,req) {
 const task=await visibleTask(env,user,id,workspace);
 assert(task.mode==='video','找不到这条视频。',404);
 assert(task.status!=='expired'&&!isExpiredTask(task),'视频文件已过期。',410);
 assert(task.status==='succeeded'&&task.upstream_id,'视频还没有生成完成。',409);
 const range=req.headers.get('range');
 const delivery=task.model==='muse2.0'?'?delivery=file':'';
 const response=task.provider==='toapis'?await openToapisVideo(task,req):
  await upstream(`/v1/videos/${encodeURIComponent(task.upstream_id)}/content${delivery}`,await taskKey(req,env,user,task),{headers:range?{Range:range}:{}});

 const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
 for(const name of ['Accept-Ranges','Content-Range'])if(response.headers.has(name))headers.set(name,response.headers.get(name));
 if(response.status===416){await response.body?.cancel();return new Response(null,{status:416,headers});}
 if(task.provider==='jitu'&&(response.status===410||response.status===404&&task.updated_at+86400<=now())){
  await response.body?.cancel();
  await run(env.DB,"UPDATE tasks SET status='expired',updated_at=? WHERE id=? AND status='succeeded'",now(),task.id);
  throw new AppError('即图的视频文件已过期。',410);
 }
 if(!response.ok)await upstreamJSON(response,true);
 const type=response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
 if(type&&!['video/mp4','video/webm','video/quicktime','video/3gpp','application/octet-stream'].includes(type)){
  await response.body?.cancel();
  throw new AppError('供应商未返回可播放的视频文件，请稍后重试。',502);
 }
 const ext=type==='video/webm'?'webm':type==='video/quicktime'?'mov':type==='video/3gpp'?'3gp':'mp4';
 const attachment=new URL(req.url).searchParams.has('download');
 headers.set('Content-Type',type?.startsWith('video/')?type:'video/mp4');
 headers.set('Content-Disposition',`${attachment?'attachment':'inline'}; filename="image-meow-${task.id}.${ext}"`);
 if(response.headers.has('content-length')&&!response.headers.has('content-encoding'))headers.set('Content-Length',response.headers.get('content-length'));
 return new Response(response.body,{status:response.status,headers});
}
export function safeImageURL(raw) {
  let u;try{u=new URL(raw);}catch{throw new AppError('图片下载地址无法读取。',502);}
  const host=u.hostname.replace(/^\[|\]$/g,'').toLowerCase();assert(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.port,'图片下载地址不安全，已停止下载。',502);
  assert(host.includes('.')&&!host.includes(':')&&!/^\d+(\.\d+){3}$/.test(host)&&!/(^|\.)(localhost|local|internal|test|invalid|onion)$/.test(host)&&!host.endsWith('.local')&&!host.endsWith('.internal'),'图片下载地址不安全，已停止下载。',502);return u;
}
async function openResultImage(raw,requestSignal,vector=false){
 const idle=new AbortController();
 const deadlines=[idle.signal,AbortSignal.timeout(requestSignal?240000:90000)];
 if(requestSignal)deadlines.push(requestSignal);
 const signal=AbortSignal.any(deadlines);
 async function waitForBytes(action){
  const timer=setTimeout(()=>idle.abort(),90000);
  try{return await action();}
  catch{
   if(signal.aborted&&!requestSignal?.aborted)throw new AppError('原图传输超时，请稍后重试下载。',504);
   throw new AppError('原图传输中断，请稍后重试下载。',502);
  }finally{clearTimeout(timer);}
 }
 let next=safeImageURL(raw),response;
 for(let redirects=0;redirects<4;redirects++){
  response=await waitForBytes(()=>fetch(next.toString(),{redirect:'manual',signal}));
  if(response.status<300||response.status>=400)break;
  await response.body?.cancel().catch(()=>{});
  const location=response.headers.get('location');
  assert(location&&redirects<3,'图片下载地址已失效。',502);
  next=safeImageURL(new URL(location,next).toString());
 }
 const declaredType=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 try{
  assert(response.ok,'图片地址暂时无法访问，请稍后重试下载。',502);
  assert(response.body&&(vector?[vectorType,'application/octet-stream','application/xml','text/xml'].includes(declaredType):TYPES.has(declaredType)),'返回的文件不是可下载的图片。',502);
  assert(Number(response.headers.get('content-length')||0)<=RESULT_IMAGE_LIMIT,'图片过大，暂时无法下载。',413);
 }catch(e){await response.body?.cancel().catch(()=>{});throw e;}
 const reader=response.body.getReader();
 const prefix=new Uint8Array(vector?4096:24),queued=[];
 let size=0,type;
 async function read(){
  const part=await waitForBytes(()=>reader.read());
  if(!part.done){
   size+=part.value.byteLength;
   assert(size<=RESULT_IMAGE_LIMIT,'图片过大，暂时无法下载。',413);
  }
  return part;
 }
 try{
  while(size<prefix.length){
   const offset=size,{value,done}=await read();
   if(done)break;
   prefix.set(value.subarray(0,prefix.length-offset),offset);
   queued.push(value);
  }
  if(vector){
   const head=new TextDecoder().decode(prefix.subarray(0,size));
   assert(/^\s*(?:<\?xml\s[^?]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/u.test(head),'分层 SVG 文件格式不正确。',502);
   type=vectorType;
  }else type=imageInfo(prefix.subarray(0,size)).type;
 }catch(e){await reader.cancel().catch(()=>{});throw e;}
 const body=new ReadableStream({
  async pull(controller){
   if(queued.length){controller.enqueue(queued.shift());return;}
   try{
    const {done,value}=await read();
    if(done)controller.close();else controller.enqueue(value);
   }catch(e){controller.error(e);await reader.cancel().catch(()=>{});}
  },
  cancel(reason){return reader.cancel(reason);}
 },{highWaterMark:0});
 return {body,type};
}
async function resultImageBytes(item) {
  let bytes,type;
  if(item.b64_json){assert(typeof item.b64_json==='string' && item.b64_json.length<=90*1024*1024,'图片过大，暂时无法下载。',413);try{const str=atob(item.b64_json);bytes=Uint8Array.from(str,c=>c.charCodeAt(0));}catch{throw new AppError('返回的图片内容无法读取。',502);}type=imageInfo(bytes).type;}
  else if(item.url){const image=await openResultImage(item.url,undefined,item.vector===true);type=image.type;bytes=new Uint8Array(await new Response(image.body).arrayBuffer());}
  else throw new AppError('这次结果没有可下载的图片。',502);
  assert(bytes.byteLength<=RESULT_IMAGE_LIMIT,'图片过大，暂时无法保存。',413);
  return {bytes,type};
}
function resultsBucket(env){return env.RESULTS_BUCKET||env.BUCKET;}
function taskResults(task){try{const files=JSON.parse(task.result_files);return Array.isArray(files)?files:[];}catch{return [];}}
function resultDeleted(task,index){return Boolean(task.deleted_result_mask&(1<<index));}
function resultIndices(task,mask=task.deleted_result_mask){
 return Array.from({length:task.result_count||task.count},(_,index)=>index).filter(index=>!(mask&(1<<index)));
}
function removeDeletedImages(task,result){
 if(!task.deleted_result_mask||!Array.isArray(result?.data))return result;
 return {...result,data:result.data.map((image,index)=>resultDeleted(task,index)?null:image)};
}
function savedResult(task){return {data:Array.from({length:task.result_count||task.count},(_,index)=>resultDeleted(task,index)?null:{saved:taskResults(task).some(f=>f.ready&&f.index===index)})};}
async function archiveTaskResult(env,user,task,result) {
 try{
  assert(Array.isArray(result?.data)&&result.data.length>0&&result.data.length<=imageResultLimit(task),'生图已完成，但服务未提供可保存的图片，请稍后重试保存。',502);
  assert(resultsBucket(env),'生成图片存储暂时不可用，请稍后重试保存。',503);
  await run(env.DB,'UPDATE tasks SET result_count=? WHERE id=? AND user_id=? AND results_ready=0',result.data.length,task.id,user.id);
  for(let index=0;index<result.data.length;index++){
   assert(!env.RESULTS_STOPPED,'服务正在重启，图片将在启动后继续保存。',503);
   task=await visibleTask(env,user,task.id);
   if(resultDeleted(task,index)||taskResults(task).some(f=>f.index===index&&f.ready))continue;
   const {bytes,type}=await resultImageBytes(result.data[index]);
   assert(!env.RESULTS_STOPPED,'服务正在重启，图片将在启动后继续保存。',503);
   await withStorageLock(env,user,async check=>{
    task=await visibleTask(env,user,task.id);
    const files=taskResults(task),previous=files.find(f=>f.index===index);
    if(resultDeleted(task,index)||previous?.ready)return;
    // Record a deterministic destination and the full reservation before writing.
    // A failed put remains accounted for and can be retried or deleted safely.
    const planned={index,key:`generated/${user.id}/${task.id}/${index}`,type,size:Math.max(previous?.size||0,bytes.byteLength),ready:false};
    const next=files.filter(f=>f.index!==index).concat(planned).sort((a,b)=>a.index-b.index),manifest=JSON.stringify(next);
    const reserve=planned.size-(previous?.size||0)+Math.max(0,textBytes(manifest)-textBytes(task.result_files));
    await enforceStorage(env,user,task.conversation_id||task.id,reserve,check);await check();
    await run(env.DB,'UPDATE tasks SET result_files=?,result_count=?,results_ready=0,result_error=NULL WHERE id=? AND user_id=?',manifest,result.data.length,task.id,user.id);
    await resultsBucket(env).put(planned.key,bytes,{httpMetadata:{contentType:type}});await check();
    planned.ready=true;planned.size=bytes.byteLength;
    const complete=next.length===resultIndices({...task,result_count:result.data.length}).length&&next.every(f=>f.ready);
    await run(env.DB,'UPDATE tasks SET result_files=?,results_ready=?,result_error=NULL WHERE id=? AND user_id=?',JSON.stringify(next),complete?1:0,task.id,user.id);
   });
  }
 }catch(e){
  if(e instanceof AppError&&e.status===404)throw e;
  const message=e instanceof AppError?e.message:'图片保存暂未完成，请重试保存；在保存成功前请及时下载。';
  await run(env.DB,'UPDATE tasks SET result_error=? WHERE id=? AND user_id=? AND results_ready=0',message,task.id,user.id);
 }
 return visibleTask(env,user,task.id);
}
async function storedImage(env,user,task,index) {
 const file=taskResults(task).find(f=>f.index===index&&f.ready);if(!file)return null;
 assert(file.key.startsWith(`generated/${user.id}/${task.id}/`),'图片归属信息不正确。',503);
 const bucket=resultsBucket(env);assert(bucket,'图片存储暂时不可用，请稍后重试。',503);
 const object=await bucket.get(file.key);assert(object,'已保存的图片文件暂时无法读取，请联系站长检查存储。',503);
 return imageResponse(object.body,file.type,task.id,index);
}
function imageResponse(bytes,type,id,index){
 const ext=type===vectorType?'svg':type==='image/jpeg'?'jpg':type.split('/')[1];
 return new Response(bytes,{headers:{'Content-Type':type,'Content-Disposition':`attachment; filename="image-meow-${id}-${index+1}.${ext}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Accel-Buffering':'no',...(type===vectorType?{'Content-Security-Policy':"sandbox; default-src 'none'"}:{})}});
}
async function downloadImage(env,user,workspace,id,index,req) {
 let task=await visibleTask(env,user,id,workspace);
 assert(Number.isInteger(index)&&index>=0&&index<imageResultLimit(task),'图片序号无效。');
 assert(task.mode!=='video','这条创作结果是视频。',404);assert(!resultDeleted(task,index),'这张图片已删除。',404);let stored=await storedImage(env,user,task,index);if(stored)return stored;
 let result;
 try{result=await taskResult(env,user,id,req,workspace,{archive:false});}
 catch(e){if(e instanceof AppError&&e.status===504)throw new AppError('暂时无法连接供应商获取原图，请稍后重试下载。',504);throw e;}
 assert(result.task.status==='succeeded','图片还没有生成完成或未保存的结果已过期。',409);
 task=await visibleTask(env,user,id,workspace);assert(!resultDeleted(task,index),'这张图片已删除。',404);stored=await storedImage(env,user,task,index);if(stored)return stored;
 const item=result.result?.data?.[index];assert(item&&(item.b64_json||item.url),'这张图片尚未保存，供应商结果也可能已过期。',404);
 if(!item.b64_json){const {body,type}=await openResultImage(item.url,req.signal,item.vector===true);return imageResponse(body,type,id,index);}
 const {bytes,type}=await resultImageBytes(item);return imageResponse(bytes,type,id,index);
}
// Only queries existing tasks; never submits a new paid generation.
export async function syncPendingResults(env,limit=10) {
 await expireTimedOutTasks(env);
 const rows=await env.DB.prepare(`SELECT t.id,t.user_id,u.email,
  (SELECT p.id FROM api_profiles p WHERE p.user_id=t.user_id AND p.provider=t.provider AND (p.id=t.api_profile_id OR p.key_hash=t.api_key_hash) ORDER BY p.created_at LIMIT 1) AS profile_id
  FROM tasks t JOIN users u ON u.id=t.user_id LEFT JOIN conversations c ON c.id=COALESCE(t.conversation_id,t.id)
  WHERE ((t.provider='jitu' AND ((t.mode<>'video' AND t.status IN ('queued','running','succeeded') AND t.results_ready=0 AND t.created_at>?) OR (t.mode='video' AND t.status IN ('queued','running','unknown') AND t.upstream_id IS NOT NULL AND t.created_at>?)))
  OR (t.provider='toapis' AND COALESCE(t.next_upstream_query,0)<=? AND t.created_at>? AND (t.status IN ('queued','running') OR (t.status='unknown' AND t.model<>'midjourney') OR (t.status='succeeded' AND t.mode<>'video' AND t.results_ready=0 AND (t.upstream_expires_at IS NULL OR t.upstream_expires_at>?))))) AND t.updated_at<=? AND c.deleted_at IS NULL
  AND EXISTS(SELECT 1 FROM api_profiles p WHERE p.user_id=t.user_id AND p.provider=t.provider AND (p.id=t.api_profile_id OR p.key_hash=t.api_key_hash))
  ORDER BY t.updated_at,t.id LIMIT ?`).bind(now()-43200,now()-86400,now(),now()-2592000,now(),now()-5,limit).all();
 for(const row of rows.results){
  if(env.RESULTS_STOPPED)break;
  try{await taskResult(env,{id:row.user_id,email:row.email},row.id,new Request('https://internal.invalid/api/tasks/'+row.id,{headers:{'x-api-profile':row.profile_id}}));}catch{}
  await run(env.DB,'UPDATE tasks SET updated_at=? WHERE id=?',now(),row.id);
 }
 return {checked:rows.results.length};
}
export const WORKSPACE_ORIGINS = Object.freeze({
 home:'https://imagemeow.top',
 chat:'https://chat.imagemeow.top',
 canvas:'https://canvas.imagemeow.top'
});
const workspaceForOrigin=origin=>Object.keys(WORKSPACE_ORIGINS).find(mode=>WORKSPACE_ORIGINS[mode]===origin);

function workspacePage(url,assets) {
 const modeByOrigin=workspaceForOrigin(url.origin);
 const paths={'/workspaces':'home','/workspaces.html':'home','/chat':'chat','/canvas':'canvas'};
 const pathMode=Object.hasOwn(paths,url.pathname)?paths[url.pathname]:null;
 const mode=pathMode||(['/', '/index.html'].includes(url.pathname)?modeByOrigin||'home':null);
 if(!mode)return null;
 if(modeByOrigin&&modeByOrigin!==mode){
  return new Response(null,{status:302,headers:{Location:WORKSPACE_ORIGINS[mode]+'/'+url.search,'Cache-Control':'no-store'}});
 }

 const asset=assets[mode==='home'?'/workspaces.html':'/index.html'];
 if(!asset)return null;
 const links=modeByOrigin?WORKSPACE_ORIGINS:{home:'/',chat:'/chat',canvas:'/canvas'};
 const fields={
  'home-url':links.home,'chat-url':links.chat,'canvas-url':links.canvas,
  'canonical-url':modeByOrigin?WORKSPACE_ORIGINS[mode]+'/':new URL(links[mode],url.origin).href,mode,
  'workspace-title':mode==='chat'?'对话生图':'无限画布',
  'workspace-item':mode==='chat'?'会话':'画布',
  'composer-hidden':mode==='canvas'?' hidden':''
 };
 const content=asset.content
  .replace(/<!-- (chat|canvas) -->([\s\S]*?)<!-- \/\1 -->/g,(_,section,markup)=>section===mode?markup:'')
  .replace(/\{\{([a-z-]+)\}\}/g,(token,key)=>Object.hasOwn(fields,key)?fields[key]:token);
 return {...asset,content};
}

export function createHandler(assets) {
  return {async fetch(req,env,ctx) {
    const url=new URL(req.url);
    const chatPath=url.pathname.match(/^\/api\/workspaces\/chat(\/(?:conversations|tasks)(?:\/.*)?)$/);
    const path=chatPath?'/api'+chatPath[1]:url.pathname;
    try {
      // Freeze product routes before database access; only public icon files may still load.
      if(path==='/api/migration-status'&&req.method==='GET')return json({mode:env.MIGRATION_MODE==='frozen'?'frozen':'normal',migrationId:env.MIGRATION_ID||null});
      const publicIconRequest=['GET','HEAD'].includes(req.method)&&['/site-icon.png','/favicon.png','/favicon.svg','/favicon.ico'].includes(path);
      if(env.MIGRATION_MODE==='frozen'&&!publicIconRequest){
        const headers={'Cache-Control':'no-store','Retry-After':'120'};
        if(path.startsWith('/api/'))return json({error:'网站正在迁移至新服务器，暂时无法登录或提交生图，请稍后刷新。'},503,headers);
        return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>image meow · 网站迁移中</title><link rel="icon" type="image/png" sizes="150x151" href="/site-icon.png?v=paw-20261020"><link rel="shortcut icon" type="image/x-icon" href="/favicon.ico?v=paw-20261020"><link rel="apple-touch-icon" href="/site-icon.png?v=paw-20261020"><body><main><h1>网站迁移中</h1><p>正在将服务迁移至新服务器，暂时无法登录或提交生图，请稍后刷新。</p><p>已有账号和历史记录会一并迁移。</p></main></body></html>',{status:503,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
      }
      if(!path.startsWith('/api/')){
        const page=workspacePage(url,assets);
        if(page instanceof Response)return page;
        const asset=page||assets[path==='/'?'/index.html':path];
        if(!asset)return new Response('页面不存在',{status:404});
        return new Response(req.method==='HEAD'?null:asset.content,{headers:{'Content-Type':asset.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com"}});
      }
      if(path.startsWith('/api/jitu-video-references/'))return await readJituVideoReference(req,env,url,path.match(jituVideoReferencePath));
      const hostMode=workspaceForOrigin(url.origin);
      // Previews can serve both workspaces on one host. Production routes stay pinned to their host.
      if(chatPath)assert(!hostMode||hostMode==='chat','没有找到这个功能。',404);
      const workspace=chatPath||hostMode==='chat'?'chat':'canvas';
      assert(env.DB,'网站数据库尚未就绪，请联系站长完成部署。',503);
      if(!['GET','HEAD'].includes(req.method)) {assert(req.headers.get('origin')===url.origin,'页面已过期，请从本站重新打开后操作。',403);}
      const ip=req.headers.get('cf-connecting-ip')||'unknown';
      if(path==='/api/config' && req.method==='GET')return json({authMethods:['password'],registrationEnabled:mailReady(env),emailCodeEnabled:mailReady(env),passwordResetEnabled:mailReady(env),registrationRequiresEmailCode:true,registrationRequiresInvitation:true});
      const user=await getSession(req,env.DB);
      if(path==='/api/updates'&&req.method==='GET')return json({current:RELEASES[0],releases:RELEASES});
      if(path==='/api/me' && req.method==='GET')return json({user:user?publicUser(user):null});
      if(path==='/api/auth/code/send'&&req.method==='POST'){
        const input=await bodyJSON(req),email=validEmail(input.email);assert(['register','reset'].includes(input.purpose),'请选择注册或找回密码。');
        if(input.purpose==='register'){requireMail(env);await rate(env.DB,`invite-check:${ip}`,30,900);await usableInvitation(env,input.inviteCode);}
        return json(await sendEmailCode(env,email,input.purpose,ip));
      }
      if(path==='/api/auth/code/login')throw new AppError('请使用邮箱和密码登录。',403);
      if(path==='/api/auth/password/reset'&&req.method==='POST'){
        const input=await bodyJSON(req),email=validEmail(input.email);validatePassword(input.password);assert(input.password===input.confirmPassword,'两次输入的密码不一致。');
        await rate(env.DB,`reset-ip:${ip}`,10,900);
        const account=await one(env.DB,'SELECT * FROM users WHERE email=?',email);
        const hash=await passwordHash(input.password);
        await consumeEmailCode(env,email,'reset',input.code,ip);assert(account,'验证码不正确或已失效。');
        const updated=await one(env.DB,'UPDATE users SET password_hash=? WHERE id=? AND password_hash IS ? RETURNING id',hash,account.id,account.password_hash);
        assert(updated,'密码已在其他页面更改，请重新获取验证码。',409);
        await run(env.DB,'DELETE FROM sessions WHERE user_id=?',account.id);
        return json({ok:true},200,{'Set-Cookie':'__Host-jitu=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'});
      }
      if(path==='/api/auth/owner')throw new AppError('请使用邮箱和密码注册或登录。',403);
      if(path==='/api/auth/password/register' && req.method==='POST') {
        const input=await bodyJSON(req),email=validEmail(input.email);validatePassword(input.password);
        assert(input.password===input.confirmPassword,'两次输入的密码不一致。');
        await rate(env.DB,`register-ip:${ip}`,10,3600);await rate(env.DB,`register-email:${await sha(email)}`,5,3600);
        assert(!await one(env.DB,'SELECT id FROM users WHERE email=?',email),'该邮箱已注册，请切换到登录或找回密码。',409);
        requireMail(env);const invitation=await usableInvitation(env,input.inviteCode);
        const id=uid(),hash=await passwordHash(input.password);
        await consumeEmailCode(env,email,'register',input.code,ip);
        let created;
        try{created=await one(env.DB,'INSERT INTO users (id,email,password_hash,created_at,invitation_id) VALUES (?,?,?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id',id,email,hash,now(),invitation.id);}catch(e){if(String(e.message).includes('INVITATION_UNAVAILABLE'))throw new AppError(INVITATION_ERROR,409);throw e;}
        assert(created,'该邮箱已注册，请切换到登录或找回密码。',409);
        return await sessionResponse(env.DB,{id,email,password_hash:hash},201);
      }
      if(path==='/api/auth/password/login' && req.method==='POST') {
        const input=await bodyJSON(req),email=validEmail(input.email);assert(typeof input.password==='string'&&input.password.length>0&&input.password.length<=128,'请填写密码。');await rate(env.DB,`login:${ip}`,15,900);await rate(env.DB,`password:${await sha(email)}`,10,900);
        const account=await one(env.DB,'SELECT * FROM users WHERE email=?',email);const stored=account?.password_hash||'pbkdf2:100000:00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000';const valid=await passwordMatches(input.password,stored);assert(account&&account.password_hash&&valid,'邮箱或密码不正确。首次使用请切换到注册。',401);return await sessionResponse(env.DB,account);
      }
      assert(user,'请先登录你的账号。',401);
      await expireTimedOutTasks(env,user.id);
      if(path.startsWith('/api/admin/activity/'))return await ownerActivity(req,env,user,path);
      if(path.startsWith('/api/admin/'))return await invitationAdmin(req,env,user,path);
      if(path==='/api/updates/seen'&&req.method==='POST'){const input=await bodyJSON(req);assert(input.version===RELEASES[0].version,'网站已有新版本，请刷新后查看。',409);await run(env.DB,'UPDATE users SET last_seen_release=? WHERE id=?',input.version,user.id);return json({ok:true});}
      if(path==='/api/storage'&&req.method==='GET')return json(await maintainAccountStorage(env,user));
      if(path==='/api/storage/ack'&&req.method==='POST'){const input=await bodyJSON(req);assert(Number.isSafeInteger(input.revision)&&input.revision>0,'清理通知编号无效。');await run(env.DB,'UPDATE account_storage SET acknowledged_revision=MAX(acknowledged_revision,?) WHERE user_id=? AND notice_revision>=?',input.revision,user.id,input.revision);return json({ok:true});}

      if(path==='/api/auth/password/set' && req.method==='POST') {
        const input=await bodyJSON(req);validatePassword(input.password);
        assert(input.password===input.confirmPassword,'两次输入的密码不一致。');
        await rate(env.DB,`password-change:${user.id}`,10,900);
        if(user.password_hash) {
          assert(typeof input.currentPassword==='string'&&input.currentPassword.length>0&&input.currentPassword.length<=128,'请输入当前密码。');
          assert(await passwordMatches(input.currentPassword,user.password_hash),'当前密码不正确。',403);
        }
        // Existing authenticated accounts without a password may set their first password.
        const hash=await passwordHash(input.password);
        const updated=await one(env.DB,'UPDATE users SET password_hash=? WHERE id=? AND password_hash IS ? RETURNING id',hash,user.id,user.password_hash);
        assert(updated,'密码已在其他页面更改，请重新登录。',409);
        await run(env.DB,'DELETE FROM email_codes WHERE email=?',user.email);
        await run(env.DB,'DELETE FROM sessions WHERE user_id=?',user.id);return await sessionResponse(env.DB,{...user,password_hash:hash});
      }
      if(path==='/api/auth/logout' && req.method==='POST'){await run(env.DB,'DELETE FROM sessions WHERE token_hash=?',user.token_hash);return json({ok:true},200,{'Set-Cookie':'__Host-jitu=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0'});}
      if(path==='/api/models' && req.method==='GET'){
        const {key,provider}=await requestKey(req,env,user);
        if(provider==='jitu')return json({models:await upstreamJSON(await upstream('/api/models',key))});
        const type=new URL(req.url).searchParams.get('type')||'image';
        assert(['image','video','text','all'].includes(type),'无效的模型类型。');
        const data=await toapisJSON(await toapisFetch('/v1/models?type='+type,key));
        return json({models:(Array.isArray(data.data)?data.data:[]).filter(item=>type==='all'?['image','video','text'].some(kind=>toapisModel(item?.id,kind)):toapisModel(item?.id,type))});
      }
      if(path==='/api/onboarding/complete'&&req.method==='POST'){await run(env.DB,'UPDATE users SET onboarding_completed_at=? WHERE id=?',now(),user.id);return json({ok:true});}
      if(path==='/api/api-profiles'&&req.method==='GET'){const rows=await env.DB.prepare('SELECT * FROM api_profiles WHERE user_id=? ORDER BY created_at,id').bind(user.id).all();return json({profiles:rows.results.map(publicAPIProfile),selectedId:rows.results.some(p=>p.id===user.selected_api_id)?user.selected_api_id:rows.results[0]?.id||null});}
      if(path==='/api/api-profiles'&&req.method==='POST'){
        const input=await bodyJSON(req);const key=validateAPIKey(input.key),provider=input.provider??'jitu';
        assert(['jitu','toapis'].includes(provider),'请选择支持的 API 供应商。');
        assert(typeof input.name==='string'&&input.name.trim()&&input.name.length<=40,'请为 API 填写 1 至 40 个字符的名称。');await rate(env.DB,`api-profile:${user.id}`,30,60);
        const hash=await profileHash(provider,key);let profile=await one(env.DB,'SELECT * FROM api_profiles WHERE user_id=? AND key_hash=?',user.id,hash);
        if(!profile){const count=await one(env.DB,'SELECT COUNT(*) AS n FROM api_profiles WHERE user_id=?',user.id);assert(count.n<20,'一个账号最多保存 20 把 API，请先移除不需要的密钥。');const id=uid();await run(env.DB,'INSERT OR IGNORE INTO api_profiles (id,user_id,name,encrypted_key,key_hash,key_hint,created_at,provider) VALUES (?,?,?,?,?,?,?,?)',id,user.id,input.name.trim(),await encryptAPIKey(env,user.id,id,key),hash,'•••• '+key.slice(-4),now(),provider);profile=await one(env.DB,'SELECT * FROM api_profiles WHERE key_hash=? AND user_id=?',hash,user.id);}
        await run(env.DB,'UPDATE users SET selected_api_id=? WHERE id=?',profile.id,user.id);return json({profile:publicAPIProfile(profile)},201);
      }
      const apiProfileMatch=path.match(/^\/api\/api-profiles\/([a-f0-9-]{36})$/);
      if(apiProfileMatch&&['POST','DELETE'].includes(req.method)){
        const profile=await one(env.DB,'SELECT * FROM api_profiles WHERE id=? AND user_id=?',apiProfileMatch[1],user.id);assert(profile,'找不到这把 API。',404);
        if(req.method==='DELETE'){await run(env.DB,'DELETE FROM api_profiles WHERE id=? AND user_id=?',profile.id,user.id);if(user.selected_api_id===profile.id)await run(env.DB,'UPDATE users SET selected_api_id=NULL WHERE id=?',user.id);return json({ok:true});}
        await run(env.DB,'UPDATE users SET selected_api_id=? WHERE id=?',profile.id,user.id);return json({ok:true});
      }
      if(workspace==='canvas'&&path==='/api/text-generate'&&req.method==='POST')return await generateCanvasText(req,env,user);
      if(workspace==='canvas'&&path==='/api/node-assist'&&req.method==='POST')return await nodeAssist(req,env,user);
      if(workspace==='canvas'&&path==='/api/canvas-library')return await canvasLibrary(req,env,user);
      const board=path.match(/^\/api\/canvas\/([a-f0-9-]{36})(?:\/([a-f0-9-]{36}))?$/);
      if(workspace==='canvas'&&board)return await handleCanvas(req,env,user,board[1],board[2]);
      if(path==='/api/conversations'&&req.method==='POST')return await withStorageLock(env,user,async check=>{
        const input=await bodyJSON(req);assert(typeof input.title==='string'&&input.title.trim()&&input.title.length<=60,'会话名称请填写 1 至 60 个字符。');assert(input.pinned==null||typeof input.pinned==='boolean','置顶设置格式不正确。');
        const settings=cleanSettings(input.settings),{conversation:previous}=await checkConversationTarget(env,user,workspace,input.id);
        const growth=previous?Math.max(0,textBytes(input.title.trim())-textBytes(previous.title)):512+textBytes(input.title.trim())+textBytes(settings);
        await enforceStorage(env,user,input.id,growth,check);
        await ensureConversation(env,user,workspace,input.id,input.title,settings);
        await run(env.DB,'UPDATE conversations SET title=?,pinned=?,updated_at=? WHERE id=? AND user_id=?',input.title.trim(),input.pinned?1:0,now(),input.id,user.id);
        return json({ok:true},201);
      });
      if(path==='/api/conversations' && req.method==='GET') {
        const list=await env.DB.prepare("SELECT * FROM conversations WHERE user_id=? AND workspace=? AND deleted_at IS NULL AND json_extract(canvas_layout,'$.library') IS NULL ORDER BY pinned DESC,updated_at DESC").bind(user.id,workspace).all();
        const retry=await one(env.DB,'SELECT c.id FROM conversations c WHERE c.user_id=? AND c.workspace=? AND c.deleted_at IS NOT NULL AND EXISTS (SELECT 1 FROM tasks t WHERE t.conversation_id=c.id) LIMIT 1',user.id,workspace);if(retry)await withStorageLock(env,user,async check=>{await cleanDeletedConversation(env,user,retry.id,check);});
        return json({conversations:list.results.map(publicConversation)});
      }
      const conversationMatch=path.match(/^\/api\/conversations\/([a-f0-9-]{36})$/);
      if(conversationMatch&&['PATCH','DELETE'].includes(req.method))return await withStorageLock(env,user,async check=>{
        const id=conversationMatch[1];
        const own=await one(env.DB,'SELECT * FROM conversations WHERE id=? AND user_id=? AND workspace=?',id,user.id,workspace);
        const legacy=!own&&workspace==='canvas'?await one(env.DB,'SELECT prompt FROM tasks WHERE id=? AND user_id=? AND conversation_id IS NULL',id,user.id):null;
        assert(own||legacy,'找不到这个生图会话。',404);
        if(req.method==='DELETE'){if(!own)await ensureConversation(env,user,workspace,id,legacy.prompt);await run(env.DB,'UPDATE conversations SET deleted_at=?,pinned=0 WHERE id=? AND user_id=?',now(),id,user.id);const cleaned=await cleanDeletedConversation(env,user,id,check);return json({ok:true,cleanupPending:!cleaned});}
        assert(!own?.deleted_at,'这段会话已删除。',404);const input=await bodyJSON(req);assert(input.title!==undefined||input.pinned!==undefined,'请选择要更新的会话设置。');
        if(input.title!==undefined)assert(typeof input.title==='string'&&input.title.trim()&&input.title.length<=60,'会话名称请填写 1 至 60 个字符。');if(input.pinned!==undefined)assert(typeof input.pinned==='boolean','置顶设置格式不正确。');
        const growth=input.title===undefined?0:Math.max(0,textBytes(input.title.trim())-textBytes(own?.title));await enforceStorage(env,user,id,own?growth:512+textBytes((input.title||legacy?.prompt||'').slice(0,60)),check);await ensureConversation(env,user,workspace,id,input.title||legacy?.prompt||own.title);if(input.title!==undefined)await run(env.DB,'UPDATE conversations SET title=?,updated_at=? WHERE id=? AND user_id=?',input.title.trim(),now(),id,user.id);if(input.pinned!==undefined)await run(env.DB,'UPDATE conversations SET pinned=? WHERE id=? AND user_id=?',input.pinned?1:0,id,user.id);return json({ok:true});
      });
      if(path==='/api/tasks' && req.method==='GET'){
        const records=await env.DB.prepare(`SELECT t.* FROM tasks t ${taskConversationJoin} WHERE t.user_id=? AND c.deleted_at IS NULL AND ${taskWorkspace}=? ORDER BY t.created_at DESC,t.rowid DESC LIMIT 500`).bind(user.id,workspace).all();
        return json({tasks:records.results.map(publicTask)});
      }
      if(path==='/api/tasks' && req.method==='POST')return await createTask(req,env,user,workspace);
      if(path==='/api/tasks/videos' && req.method==='POST')return await createTask(req,env,user,workspace,true);
      const videoMatch=path.match(/^\/api\/tasks\/([a-f0-9-]{36})\/video$/);
      if(videoMatch&&req.method==='GET'){await rate(env.DB,`video-content:${user.id}`,180,60);return await downloadVideo(env,user,workspace,videoMatch[1],req);}

      const referenceMatch=path.match(/^\/api\/tasks\/([a-f0-9-]{36})\/references\/(\d+)$/);
      if(referenceMatch&&req.method==='GET') {await rate(env.DB,`reference:${user.id}`,120,60);return await downloadReference(env,user,workspace,referenceMatch[1],Number(referenceMatch[2]));}
      const match=path.match(/^\/api\/tasks\/([a-f0-9-]{36})(?:\/images\/(\d+))?$/);
      if(match && req.method==='GET') {await rate(env.DB,`query:${user.id}`,180,60);if(match[2]!=null)return await downloadImage(env,user,workspace,match[1],Number(match[2]),req);return json(await taskResult(env,user,match[1],req,workspace));}
      throw new AppError('没有找到这个功能。',404);
    } catch(e){return json({error:e instanceof AppError?e.message:'服务暂时遇到问题，请稍后重试。',...(e instanceof AppError&&e.details?{errorInfo:e.details}:{})},e instanceof AppError?e.status:500);}
  }};
}
