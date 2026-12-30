import {JITU_IMAGE_MODELS,JITU_VIDEO_ACCEPT,JITU_VIDEO_MODELS,JITU_VIDEO_REFERENCE_FIELDS,JITU_VIDEO_UPLOAD_LIMIT,MAGI_2_5,MAGI_LINK_FIELDS,MAGI_SEED_MAX,MAGI_VIDEO_MODES,PROVIDER_NAMES,applyModel,imageResolutionValue,isNanoBanana3,isNanoBananaVector,jituReferenceFormat,jituVideoModel,jituVideoRatioLabel,magiVideoLinks,magiVideoMediaError,nanoBananaResolutions,nanoBananaTask,nanoBananaTasks,toapisModel,toapisModels,videoDurationLabel,videoRatiosForMode} from '/providers.js';
import {imageResolutions,imageSizeLabel,requestedSize,resolutionLabel} from '/parameters.js';
import {mountActivity} from '/activity.js';
import {checkJituVideoClips,configureJituDuration,jituVideoRequest,jituVideoSeconds,mountJituResolution,mountJituVideoOptions} from '/jitu-video.js';
import {mountNanoBananaOptions} from '/nano-banana.js';
import {mountMagiVideoOptions} from '/magi-video.js';
const paths={keybox:'M5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3ZM14.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM12 10.5V17m0-3h3m-3 3h2',info:'M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',panel:'M6.5 4h11a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-11A2.5 2.5 0 0 1 6.5 4ZM9 4v16',plus:'M12 5v14M5 12h14',search:'M20 20l-5-5M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0',key:'M14 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM10 14l-7 7m3-3 2 2m0-4 2 2',more:'M5 12h.01M12 12h.01M19 12h.01',up:'m7 11 5-5 5 5M12 6v13',chevron:'m8 10 4 4 4-4',ratio:'M6.5 5h11a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-9A2.5 2.5 0 0 1 6.5 5ZM8 2v6M2 9h6',image:'M5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3ZM3 16l6-6 6 7 3-3 3 4M15 7h.01',stack:'M5.5 3h13A2.5 2.5 0 0 1 21 5.5v5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 10.5v-5A2.5 2.5 0 0 1 5.5 3ZM3 13v2.5A2.5 2.5 0 0 0 5.5 18h13a2.5 2.5 0 0 0 2.5-2.5V13M3 18v1.5A2.5 2.5 0 0 0 5.5 22h13a2.5 2.5 0 0 0 2.5-2.5V18',check:'m5 12 4 4L19 6',download:'M12 3v12m-5-5 5 5 5-5M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V17',copy:'M10.5 8h8a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 8 18.5v-8A2.5 2.5 0 0 1 10.5 8ZM16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8',refresh:'M20 8a8 8 0 1 0 0 8M20 3v5h-5',edit:'m14 4 6 6M3 21l5-1L21 7l-5-5L3 15Z',close:'m6 6 12 12M6 18 18 6'};
const icon=(name)=>name==='cat'?'<img class="brand-logo" src="/site-icon.png?v=paw-20261020" alt="">':`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]||paths.image}"/></svg>`;
function hydrate(root=document){root.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));}hydrate();
const isCanvas = document.body.dataset.workspace === 'canvas';
const workspaceItem = isCanvas ? '画布' : '会话';
const historyKey = () => (isCanvas ? 'image-meow-board:' : 'image-meow-chat:') + user.email;
const workspaceAPI = path => !isCanvas && /^\/api\/(?:conversations|tasks)(?:\/|\?|$)/.test(path)
 ? path.replace('/api/', '/api/workspaces/chat/')
 : path;
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const nanoOptions=document.createElement('details'),nanoFields=document.createElement('div');
nanoOptions.className='nano-banana-options';nanoOptions.hidden=true;
const nanoSummary=document.createElement('summary');nanoSummary.textContent='Nano Banana 3 设置';
nanoOptions.append(nanoSummary,nanoFields);$('#attachments').before(nanoOptions);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defaults=()=>({imageProvider:'jitu',videoProvider:'jitu',textModel:'gpt-6.2-sol',videoResolution:'720p',videoInputMode:'reference',model:'gpt-image-2.5-flare',ratio:'1:1',customRatioWidth:16,customRatioHeight:9,resolution:1024,count:1,mode:'text',videoModel:'muse-video',videoSeconds:4,videoRatio:'16:9'});
const taskDescription=task=>task.prompt||(task.provider==='toapis'?nanoBananaTasks[task.uiSettings?.bananaTask]:'')||'未命名创作';
const statusNames={submitting:'正在提交',unknown:'提交状态待核对',queued:'排队中',running:'正在生成',succeeded:'已完成',failed:'生成失败',expired:'结果已过期',timed_out:'生图超时'};
const statusName=task=>task.status==='timed_out'&&task.mode==='video'?'视频生成超时':statusNames[task.status]||task.status;
const running=t=>['submitting','unknown','queued','running'].includes(t.status);
let user=null,apiKey='',authMode='login',activeId=null,epoch=0,openSetting=null,pollTimer=null,polling=false,toastTimer=null,searchTimer=null;
let threads=new Map(),tasks=new Map(),runtimes=new Map(),pending=new Map(),images=new Map(),querying=new Set();
let inputSnapshots=new Map();
const savedImageFiles=new WeakMap();
const deletedTaskRequests=new Set();
let restoredWorkspace=false;
function rememberBoard(){if(user){try{localStorage.setItem(historyKey(),activeId)}catch{}}}
let apiProfiles=[],selectedApiId=null,menuConversationId=null,renameTargetId=null,deleteTargetId=null,deleteAPIId=null;
let deletedConversationIds=new Set(),guideAcknowledgedThisVisit=false,guideAfterAPI=false;
let models=JITU_IMAGE_MODELS;
const current=()=>threads.get(activeId);
const runtime=id=>{if(!runtimes.has(id))runtimes.set(id,{});return runtimes.get(id)};
const modelLabels=new Map([['gpt-image-2.6','GPT Image 2.6'],['gpt-image-2.6-flare','GPT Image 2.6 Flare'],['gpt-image-2.6-sunburst','GPT Image 2.6 Sunburst'],['gpt-image-2.5-flare','GPT Image 2.5 Flare']]);
function modelName(model,provider='jitu'){
 const label=provider==='toapis'?(['image','video','text'].map(kind=>toapisModel(model,kind)).find(Boolean)?.label||model):jituVideoModel(model)?.label||modelLabels.get(model)||model;
 return (PROVIDER_NAMES[provider]||PROVIDER_NAMES.jitu)+'：'+label;
}
const modelID=(provider,id)=>provider+':'+id;
const splitModel=value=>[value.slice(0,value.indexOf(':')),value.slice(value.indexOf(':')+1)];
const choiceName=value=>{const [provider,id]=splitModel(value);return modelName(id,provider);};
const jituModelChoices=kind=>kind==='image'?(isCanvas?JITU_IMAGE_MODELS:models):kind==='video'?JITU_VIDEO_MODELS:[];
const availableToapis=new Map();
const modelChoices=kind=>[
 ...jituModelChoices(kind).map(id=>modelID('jitu',id)),
 ...toapisModels(kind).map(id=>modelID('toapis',id))
];
const videoInputNames={text:'文生视频',reference:'普通参考',first:'首帧',both:'首尾帧',last:'尾帧'};
const videoInputOptions=model=>model===MAGI_2_5?Object.keys(MAGI_VIDEO_MODES):model==='happywan'?['reference','first','both','last']:['reference','first','both'];
const videoInputLabel=(model,mode)=>model===MAGI_2_5&&mode==='reference'?'多模态参考':videoInputNames[mode];
const mediaKind=file=>file.type.split('/')[0];
const jituVideo=settings=>videoMode(settings)&&settings.videoProvider==='jitu';
let updateJituRatio;
function profileFor(provider){
 const selected=apiProfiles.find(p=>p.id===selectedApiId);
 return (selected?.provider||'jitu')===provider&&selected?selected:apiProfiles.find(p=>(p.provider||'jitu')===provider);
}
async function loadToapisAvailability(){
 const profile=profileFor('toapis');
 if(!profile||availableToapis.has(profile.id))return;
 const currentEpoch=epoch;
 try{
  const {models:list}=await api('/api/models?type=all',{profileId:profile.id});
  if(currentEpoch===epoch&&Array.isArray(list))availableToapis.set(profile.id,new Set(list.map(model=>model.id)));
 }catch{/* The model endpoint will report access errors on submission. */}
}
function submissionProfile(provider,model){
 const profile=profileFor(provider);
 if(profile){
  if(model&&provider==='toapis'&&availableToapis.has(profile.id)&&!availableToapis.get(profile.id).has(model))throw Error('当前 ToAPIs 密钥未开放这个模型，请切换密钥或模型。');
  return profile.id;
 }
 if(provider==='jitu'&&apiKey&&!apiKey.startsWith('profile:'))return null;
 $('#api-provider').value=provider;updateProviderLink();
 renderAPIProfiles();openDialog('#key-dialog');
 throw Error('请先添加 '+PROVIDER_NAMES[provider]+' 的 API 密钥。');
}
function updateProviderLink(){
 const provider=$('#api-provider').value,link=$('#api-provider-link');
 link.href=provider==='toapis'?'https://toapis.cn/dashboard/tokens':'https://www.jituapi.cn';
 link.textContent='前往'+PROVIDER_NAMES[provider]+'控制台获取 API 密钥';
}
$('#api-provider').onchange=updateProviderLink;
const videoMode=t=>t.mode==='video';
const canQueryOriginal=t=>Boolean(t.upstreamId||t.provider==='toapis'&&t.model!=='midjourney'&&t.status==='unknown'&&!t.id.startsWith('local-'));
const pollingTask=t=>canQueryOriginal(t)&&(['queued','running'].includes(t.status)||t.status==='unknown'&&(t.provider==='toapis'||videoMode(t)));
const resultsStillAvailable=t=>t.provider==='toapis'?(!t.expiresAt||t.expiresAt>Date.now()/1000):t.createdAt+43200>Date.now()/1000;
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,4500)}
function openDialog(id){const d=$(id);if(!d.open)d.showModal()}
function closeDialog(id){$(id).close()}
function previewImage(url,label='作品预览',name='生成作品大图'){
 $('#lightbox-title').textContent=label;$('#lightbox-image').src=url;$('#lightbox-image').alt=name;openDialog('#lightbox');
}
$('#lightbox').addEventListener('close',()=>$('#lightbox-image').removeAttribute('src'));
$$('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
$$('dialog').forEach(d=>d.addEventListener('click',e=>{const r=d.getBoundingClientRect();if(d.id==='help-dialog'&&!hasSeenGuide())return;if(e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close()}));
function newThread(){const id=crypto.randomUUID();threads.set(id,{id,title:'未命名'+workspaceItem,settings:defaults(),draft:'',files:[],fileURLs:[],mask:null,maskURL:null,createdAt:Date.now()/1000,updatedAt:Date.now()/1000,local:true,pinned:false});return id}
function clearImageCache(){images.forEach(v=>{if(v.url)URL.revokeObjectURL(v.url)});images.clear();$('#lightbox').close();$('#lightbox-image').removeAttribute('src')}
function resetWorkspace(){restoredWorkspace=false;board?.reset();epoch++;activity.reset();resetAdminPanel();if($('#admin-dialog').open)$('#admin-dialog').close();storageState=null;updateDialogContext=null;storageDialogContext=null;for(const id of ['#updates-dialog','#storage-notice-dialog'])if($(id).open)$(id).close();renderStorage();guideAcknowledgedThisVisit=false;$('#key-form').reset();updateProviderLink();$('#api-key').type='password';$('#toggle-key').textContent='显示';for(const id of ['#key-dialog','#delete-api-dialog','#rename-dialog','#delete-conversation-dialog'])if($(id).open)$(id).close();apiProfiles=[];availableToapis.clear();selectedApiId=null;apiKey='';deletedConversationIds.clear();deletedTaskRequests.clear();closeConversationMenu();clearTimeout(pollTimer);pollTimer=null;polling=false;querying=new Set();threads.forEach(t=>{t.fileURLs.forEach(URL.revokeObjectURL);if(t.maskURL)URL.revokeObjectURL(t.maskURL)});inputSnapshots.clear();threads=new Map();tasks=new Map();runtimes=new Map();pending=new Map();clearImageCache();activeId=newThread();$('#prompt').value='';$('#mask-file').value='';render();renderAPIProfiles()}
async function api(path,opts={}){
 const requestEpoch=epoch;const headers={...opts.headers};const profileId=opts.profileId||selectedApiId;if(!path.startsWith('/api/admin/')&&path!=='/api/node-assist'){if(profileId)headers['X-API-Profile']=profileId;else if(apiKey&&!apiKey.startsWith('profile:'))headers['X-Jitu-Key']=apiKey;}const {profileId:_profileId,...requestOptions}=opts;opts=requestOptions;
 if(opts.body&&!(opts.body instanceof FormData)){headers['Content-Type']='application/json';opts={...opts,body:JSON.stringify(opts.body)}}
 const imageTransfer=opts.blob&&/^\/api\/tasks\/[^/]+\/images\/\d+$/.test(path);
 const imageRetry='图片传输暂时中断，请再次点击下载或重新加载。';
 let response;
 try{
  response=await fetch(workspaceAPI(path),{...opts,headers,credentials:'same-origin'});
  if(opts.blob&&response.ok)return await response.blob();
 }catch{
  const e=new Error(imageTransfer?imageRetry:'网络连接中断，请检查网络后恢复原提交或再次查询。');e.status=0;throw e;
 }
 let data;try{data=await response.json()}catch{const e=new Error(imageTransfer?imageRetry:'服务暂时没有返回可读取的结果，请稍后核对原任务。');e.status=response.status>=400?response.status:502;throw e}
 if(!response.ok){if(response.status===401&&!path.includes('/auth/')&&requestEpoch===epoch){user=null;apiKey='';resetWorkspace();updateIdentity();openDialog('#auth-dialog')}
 const e=new Error(data.error||'操作未完成，请稍后重试。');e.status=response.status;e.errorInfo=data.errorInfo;throw e}return data;
}
const activity=mountActivity({api,getUser:()=>user,getEpoch:()=>epoch,openDialog});
function requireUser(){if(!user){openDialog('#auth-dialog');return false}return true}
function requireKey(provider){
 if(!requireUser())return false;
 if(!hasSeenGuide()){openGuide(false);return false;}
 if(provider){
  try{submissionProfile(provider);return true;}catch{return false;}
 }
 if(!apiKey){openDialog('#key-dialog');return false;}
 return true;
}
function updateIdentity(){
 activity.updateIdentity();
 $('#admin-open').hidden=!canInvite();
 $('#account-name').textContent=user?.email.split('@')[0]||'登录 image meow';$('#account-sub').textContent=user?.email||'开启你的灵感工作室';$('#avatar').textContent=user?user.email[0].toUpperCase():'M';$('#account-email').textContent=user?.email||'';
 $('#current-password-field').hidden=!user?.hasPassword;$('#current-password').required=!!user?.hasPassword;$('#new-password-label').textContent=user?.hasPassword?'设置新密码':'设置登录密码';
 $('#connection-label').textContent=apiProfiles.find(p=>p.id===selectedApiId)?.name||'连接 API';$('#switch-api').title=selectedApiId?'当前 API：'+(apiProfiles.find(p=>p.id===selectedApiId)?.name||'已选择'):'添加或切换 API';$('#header-key').classList.toggle('connected',!!apiKey);renderSidebar();updateComposerState();
}
$('#account-open').onclick=()=>{if(user)refreshStorage();openDialog(user?'#account-dialog':'#auth-dialog')};$('#switch-api').onclick=$('#header-key').onclick=()=>{if(requireUser()){renderAPIProfiles();openDialog('#key-dialog')}};$('#help-open').onclick=()=>openGuide(false);
let adminOffset=0,adminPage=null,adminLoading=false;
function canInvite(){return !!user&&['owner','admin'].includes(user.role);}
function resetAdminPanel(){adminOffset=0;adminPage=null;$('#invite-generated').hidden=true;$('#invite-codes').value='';$('#invite-list').replaceChildren();$('#admin-members-list').replaceChildren();$('#invite-create-form').reset();$('#admin-member-form').reset();$('#invite-previous').disabled=true;$('#invite-next').disabled=true;$('#admin-error').textContent='';}
function inviteDate(value){return new Date(value*1000).toLocaleString('zh-CN',{hour12:false});}
function renderInvitations(page){
 const holder=$('#invite-list');holder.replaceChildren();
 const names={available:'可使用',used:'已使用',expired:'已过期',revoked:'已撤销'};
 for(const invitation of page.invitations){
  const row=document.createElement('div');row.className='invite-row';
  const details=document.createElement('div'),code=document.createElement('code');code.textContent=invitation.hint;
  const state=document.createElement('span');state.className='invite-status '+invitation.status;state.textContent=names[invitation.status];
  const line=document.createElement('div');line.className='invite-row-heading';line.append(code,state);
  const meta=document.createElement('p');meta.className='helper';meta.textContent=`${invitation.label||'未填写备注'} · 有效至 ${inviteDate(invitation.expiresAt)}`;
  const owner=document.createElement('p');owner.className='helper';owner.textContent=`创建者：${invitation.createdBy}${invitation.usedBy?' · 使用者：'+invitation.usedBy:''}`;
  details.append(line,meta,owner);row.append(details);
  if(invitation.status==='available'){
   const revoke=document.createElement('button');revoke.type='button';revoke.className='secondary';revoke.textContent='撤销';revoke.setAttribute('aria-label','撤销邀请码 '+invitation.hint);
   revoke.onclick=async()=>{revoke.disabled=true;const token=epoch;try{await api(`/api/admin/invites/${invitation.id}/revoke`,{method:'POST',body:{}});if(token===epoch)await loadAdminPanel();}catch(e){if(token===epoch)$('#admin-error').textContent=e.message;}finally{revoke.disabled=false;}};row.append(revoke);
  }
  holder.append(row);
 }
 if(!page.invitations.length){const p=document.createElement('p');p.className='helper';p.textContent='还没有邀请码，可在上方生成。';holder.append(p);}
 $('#invite-page').textContent=`共 ${page.total} 个 · 第 ${Math.floor(page.offset/50)+1} 页`;
 $('#invite-previous').disabled=page.offset===0;$('#invite-next').disabled=page.nextOffset===null;
}
function renderAdminMembers(members){
 const holder=$('#admin-members-list');holder.replaceChildren();
 for(const member of members){const row=document.createElement('div');row.className='invite-row';const label=document.createElement('span');label.textContent=member.email+' · '+(member.role==='owner'?'站长':'管理员');row.append(label);
  if(member.role!=='owner'){const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='撤销管理员';remove.onclick=()=>changeAdminMember(member.email,'revoke',remove);row.append(remove);}holder.append(row);
 }
}
async function loadAdminPanel(){
 if(!canInvite()||adminLoading)return;adminLoading=true;const token=epoch;
 $('#admin-members-section').hidden=user.role!=='owner';$('#admin-error').textContent='';$('#invite-scope').textContent=user.role==='owner'?'你可以管理全站邀请码。':'这里显示你创建的邀请码。';
 try{
  const page=await api(`/api/admin/invites?offset=${adminOffset}`);if(token!==epoch)return;adminPage=page;renderInvitations(page);
  if(user.role==='owner'){const data=await api('/api/admin/members');if(token===epoch)renderAdminMembers(data.members);}
 }catch(e){
  if(token!==epoch)return;
  if(e.status===403){resetAdminPanel();try{const d=await api('/api/me');user=d.user;updateIdentity();}catch{}if($('#admin-dialog').open)closeDialog('#admin-dialog');toast('管理员权限已变更，请刷新页面。');}
  else $('#admin-error').textContent=e.message;
 }finally{adminLoading=false;}
}
async function changeAdminMember(email,action,button){
 button.disabled=true;const token=epoch;$('#admin-error').textContent='';
 try{await api('/api/admin/members',{method:'POST',body:{email,action}});if(token!==epoch)return;$('#admin-member-form').reset();await loadAdminPanel();toast(action==='grant'?'已添加管理员。':'已撤销管理员，其未使用的邀请码也已失效。');}
 catch(e){if(token===epoch)$('#admin-error').textContent=e.message;}finally{button.disabled=false;}
}
$('#admin-open').onclick=()=>{if(!canInvite())return;openDialog('#admin-dialog');loadAdminPanel();};
$('#admin-dialog').addEventListener('close',()=>{$('#invite-codes').value='';$('#invite-generated').hidden=true;});
$('#invite-create-form').onsubmit=async e=>{
 e.preventDefault();const button=e.submitter,token=epoch;button.disabled=true;$('#admin-error').textContent='';
 try{
  const d=await api('/api/admin/invites',{method:'POST',body:{count:Number($('#invite-count').value),expiresInDays:Number($('#invite-days').value),label:$('#invite-label').value.trim()}});if(token!==epoch)return;
  $('#invite-codes').value=d.invitations.map(i=>i.code).join('\n');$('#invite-generated').hidden=false;adminOffset=0;await loadAdminPanel();
 }catch(error){if(token===epoch)$('#admin-error').textContent=error.message;}finally{button.disabled=false;}
};
$('#invite-copy').onclick=async()=>{const input=$('#invite-codes');try{await navigator.clipboard.writeText(input.value);toast('邀请码已复制，可以分发给成员。');}catch{input.focus();input.select();toast('已选中邀请码，请复制保存。');}};
$('#invite-previous').onclick=()=>{adminOffset=Math.max(0,adminOffset-50);loadAdminPanel();};
$('#invite-next').onclick=()=>{if(adminPage?.nextOffset!=null){adminOffset=adminPage.nextOffset;loadAdminPanel();}};
$('#admin-member-form').onsubmit=e=>{e.preventDefault();changeAdminMember($('#admin-member-email').value.trim(),'grant',e.submitter);};

let announcementsReady=false;
let updateFeed=null,storageState=null,storageBusy=false,updateDialogContext=null,storageDialogContext=null;
const seenUpdatesThisVisit=new Set(),seenNoticesThisVisit=new Set();
const releaseOwner=()=>user?.email||'anonymous';
const releaseKey=()=>updateFeed?`${releaseOwner()}:${updateFeed.current.version}`:'';
function formatStorage(bytes){if(bytes<1000000)return (bytes/1000).toFixed(bytes<1000?1:0)+' KB';if(bytes<1000000000)return (bytes/1000000).toFixed(1)+' MB';return (bytes/1000000000).toFixed(2)+' GB';}
function renderStorage(){
 const s=storageState;$('#storage-usage').textContent=user?(s?`${formatStorage(s.usedBytes)} / ${formatStorage(s.limitBytes)}`:'正在读取…'):'登录后查看';
 $('#storage-progress').value=s?Math.min(s.usedBytes,s.limitBytes):0;$('#storage-progress').max=s?.limitBytes||3000000000;
 $('#storage-status').textContent=s?.cleanupError||`画布素材、生成图片、参考图和遮罩共用 ${s?formatStorage(s.limitBytes):'账号可用空间'}。空间不足时按创建时间清理最早画布，包括已置顶的画布；正在生成的画布暂不清理。清理后无法恢复，请及时下载重要图片。`;
 $('#storage-banner').hidden=!user||!(s?.notice||s?.cleanupError);
 $('#storage-banner-text').textContent=s?.notice?`空间整理提醒：已自动移除 ${s.notice.conversations} 张最早的画布及其生成图片、上传素材。${s.pendingCleanup?'部分文件仍待清理。':''}`:s?.cleanupError||'';
}
async function refreshStorage(syncHistory=true){
 if(!user||storageBusy)return;storageBusy=true;const token=epoch;
 try{const previous=storageState?.notice?.revision;const d=await api('/api/storage');if(token!==epoch)return;storageState=d;renderStorage();if(syncHistory&&d.notice&&d.notice.revision!==previous)await loadHistory();queueAnnouncements();}
 catch(e){if(token===epoch&&e.status!==429){$('#storage-status').textContent=e.message;}}
 finally{storageBusy=false;}
}
function showUpdates(){
 if(!updateFeed)return;const holder=$('#updates-list');holder.replaceChildren();
 for(const release of updateFeed.releases){const section=document.createElement('section');section.className='release-entry';const label=document.createElement('p');label.className='eyebrow';label.textContent=`${release.date} · ${release.version}`;const title=document.createElement('h3');title.textContent=release.title;const list=document.createElement('ul');for(const change of release.changes){const item=document.createElement('li');item.textContent=change;list.append(item);}section.append(label,title,list);holder.append(section);}
 updateDialogContext={owner:releaseOwner(),version:updateFeed.current.version,epoch};openDialog('#updates-dialog');
}
function queueAnnouncements(){
 if(!announcementsReady||document.querySelector('dialog[open]'))return;
 if(updateFeed){let seen=user?.lastSeenRelease===updateFeed.current.version;
  if(!user){try{seen=localStorage.getItem('image-meow-release-seen')===updateFeed.current.version;}catch{}}
  if(!seen&&!seenUpdatesThisVisit.has(releaseKey())){showUpdates();return;}
 }
 if(user&&storageState?.notice){const key=`${user.email}:${storageState.notice.revision}`;if(!seenNoticesThisVisit.has(key))showStorageNotice();}
}
function showStorageNotice(){
 const notice=storageState?.notice;if(!user||!notice)return;
 $('#storage-notice-content').textContent=`你的聊天、生成图片与上传素材已触及 ${formatStorage(storageState.limitBytes)} 空间上限，系统已自动移除最早的 ${notice.conversations} 段聊天（含 ${notice.tasks} 条创作记录）及其生成图片、参考图、遮罩。${storageState.pendingCleanup?'部分文件仍在等待清理，请稍后再提交。':''}清理后无法恢复；账号和 API 配置会保留。`;
 storageDialogContext={owner:user.email,revision:notice.revision,epoch};openDialog('#storage-notice-dialog');
}
$('#updates-open').onclick=async()=>{if(!updateFeed){try{updateFeed=await api('/api/updates');}catch(e){toast(e.message);return;}}showUpdates();};
$('#storage-notice-open').onclick=()=>{if(storageState?.notice)showStorageNotice();else if(user)openDialog('#account-dialog');};
$('#storage-refresh').onclick=()=>refreshStorage();
$('#updates-dialog').addEventListener('close',async()=>{
 const context=updateDialogContext;updateDialogContext=null;if(!context)return;
 seenUpdatesThisVisit.add(`${context.owner}:${context.version}`);
 if(context.epoch!==epoch||context.owner!==releaseOwner())return;
 if(user){try{await api('/api/updates/seen',{method:'POST',body:{version:context.version}});if(context.epoch===epoch&&context.owner===releaseOwner())user.lastSeenRelease=context.version;}catch(e){toast('更新阅读状态暂未保存，下次打开时可能再次提示。');}}
 else{try{localStorage.setItem('image-meow-release-seen',context.version);}catch{}}
 queueAnnouncements();
});
$('#storage-notice-dialog').addEventListener('close',async()=>{
 const context=storageDialogContext;storageDialogContext=null;if(!context)return;seenNoticesThisVisit.add(`${context.owner}:${context.revision}`);
 if(context.epoch!==epoch||context.owner!==user?.email)return;
 try{await api('/api/storage/ack',{method:'POST',body:{revision:context.revision}});if(context.epoch===epoch&&storageState?.notice?.revision===context.revision){storageState.notice=null;renderStorage();}}catch{toast('清理通知的阅读状态暂未保存，下次打开时会再次提醒。');}queueAnnouncements();
});
$$('dialog').forEach(d=>d.addEventListener('close',()=>setTimeout(queueAnnouncements,0)));
setInterval(()=>{if(user&&document.visibilityState==='visible')refreshStorage();},60000);
document.addEventListener('visibilitychange',()=>{if(user&&document.visibilityState==='visible')refreshStorage();});
let authConfig={emailCodeEnabled:false},codeSending=false;
const codeCooldowns=new Map();
const emailCodeKey=()=>$('#auth-email').value.trim().toLowerCase();
function updateCodeButton(){
 const left=Math.max(0,Math.ceil(((codeCooldowns.get(emailCodeKey())||0)-Date.now())/1000));
 $('#send-auth-code').disabled=codeSending||left>0||!authConfig.emailCodeEnabled;
 $('#send-auth-code').textContent=codeSending?'正在发送…':left>0?`${left} 秒后重发`:'发送验证码';
}
function selectAuth(value){
 authMode=value;const verifying=value!=='login';
 $('#auth-invite-field').hidden=value!=='register';$('#auth-invite').required=value==='register';$('#auth-invite').disabled=value!=='register';$('#auth-invite').value='';
 $$('[data-auth]').forEach(b=>{b.classList.toggle('active',b.dataset.auth===value);b.setAttribute('aria-selected',b.dataset.auth===value);});
 $('#auth-title').textContent=value==='reset'?'找回你的账号':'登录，遇见你的灵感';
 $('#register-confirm-field').hidden=!verifying;$('#auth-confirm-password').required=verifying;
 $('#auth-password').minLength=verifying?10:1;$('#auth-password').autocomplete=verifying?'new-password':'current-password';
 $('#auth-password').placeholder=verifying?'设置至少 10 位密码':'输入你的密码';
 $('#auth-submit').textContent=value==='register'?'验证邮箱并注册':value==='reset'?'验证并重设密码':'登录';
 $('#auth-submit').disabled=verifying&&!authConfig.emailCodeEnabled;
 $('#auth-helper').textContent=verifying?'密码至少 10 位；请使用最新邮件中的验证码。':'首次使用请切换到「注册账号」。';
 $('#auth-code-field').hidden=!verifying;$('#auth-code').required=verifying;
 $('#forgot-password').hidden=value!=='login';
 $('#auth-service-note').textContent=authConfig.emailCodeEnabled?'新注册需邀请码；注册和找回密码需验证邮箱，验证码 10 分钟内有效。':'邮件服务尚未就绪，暂时无法注册或找回密码。已有账号可使用密码登录。';
 for(const id of ['#auth-error','#auth-code-status'])$(id).textContent='';
 for(const id of ['#auth-password','#auth-confirm-password','#auth-code','#auth-invite'])$(id).value='';
 updateCodeButton();
}
$$('[data-auth]').forEach(b=>b.onclick=()=>selectAuth(b.dataset.auth));
$('#forgot-password').onclick=()=>selectAuth('reset');selectAuth('login');
setInterval(updateCodeButton,1000);
$('#auth-email').addEventListener('input',()=>{$('#auth-code').value='';$('#auth-code-status').textContent='';updateCodeButton()});
$('#send-auth-code').onclick=async()=>{
 if(authMode==='register'&&!$('#auth-invite').reportValidity())return;
 if(!$('#auth-email').reportValidity())return;
 const email=emailCodeKey(),purpose=authMode;
 if(!['register','reset'].includes(purpose)||codeSending)return;
 codeSending=true;$('#auth-error').textContent='';updateCodeButton();
 try{
  const d=await api('/api/auth/code/send',{method:'POST',body:{email,purpose,inviteCode:$('#auth-invite').value}});
  codeCooldowns.set(email,Date.now()+d.retryAfter*1000);
  if(email===emailCodeKey()&&purpose===authMode){$('#auth-code-status').textContent=d.message;$('#auth-code').focus();}
 }catch(e){$('#auth-error').textContent=e.message;}finally{codeSending=false;updateCodeButton();}
};
$('#auth-form').onsubmit=async e=>{
 e.preventDefault();const mode=authMode;$('#auth-error').textContent='';
 if(mode!=='login'&&$('#auth-password').value!==$('#auth-confirm-password').value){$('#auth-error').textContent='两次输入的密码不一致。';return;}
 $('#auth-submit').disabled=true;
 try{
  const body={email:$('#auth-email').value,password:$('#auth-password').value,confirmPassword:$('#auth-confirm-password').value,code:$('#auth-code').value,inviteCode:$('#auth-invite').value};
  const d=await api(`/api/auth/password/${mode}`,{method:'POST',body});
  if(mode==='reset'){
   user=null;resetWorkspace();updateIdentity();selectAuth('login');$('#auth-helper').textContent='密码已重设，请使用新密码登录。';toast('密码已重设，所有设备需要重新登录。');return;
  }
  user=d.user;for(const id of ['#auth-password','#auth-confirm-password','#auth-code','#auth-invite'])$(id).value='';
  closeDialog('#auth-dialog');updateIdentity();await afterSignIn();toast(mode==='register'?'注册成功，欢迎来到你的灵感工作室。':'登录成功，欢迎回来。');
 }catch(e){$('#auth-error').textContent=e.message;}finally{$('#auth-submit').disabled=authMode!=='login'&&!authConfig.emailCodeEnabled;}
};
$('#set-password-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;$('#account-error').textContent='';if($('#new-password').value!==$('#confirm-password').value){$('#account-error').textContent='两次输入的密码不一致。';return;}button.disabled=true;try{const d=await api('/api/auth/password/set',{method:'POST',body:{password:$('#new-password').value,confirmPassword:$('#confirm-password').value,currentPassword:$('#current-password').value}});user=d.user;e.target.reset();updateIdentity();closeDialog('#account-dialog');toast('密码已保存，其他设备需要使用新密码重新登录。');if(!apiKey)openDialog('#key-dialog');}catch(e){$('#account-error').textContent=e.message;}finally{button.disabled=false;}};
$('#logout').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST',body:{}});user=null;apiKey='';$('#key-form').reset();closeDialog('#account-dialog');resetWorkspace();updateIdentity();toast('已退出登录，当前页面的账号信息已清除。')}catch(e){toast(e.message)}};
$('#toggle-key').onclick=()=>{const show=$('#api-key').type==='password';$('#api-key').type=show?'text':'password';$('#toggle-key').textContent=show?'隐藏':'显示'};
function hasSeenGuide(){if(user)return !!user.onboardingCompleted;try{return guideAcknowledgedThisVisit||localStorage.getItem('image-meow-guide-v1')==='seen'}catch{return guideAcknowledgedThisVisit;}}
function openGuide(afterAPI=false){guideAfterAPI=afterAPI;$('#guide-error').textContent='';$('#help-dialog .dialog-close').hidden=!hasSeenGuide();openDialog('#help-dialog');}
async function finishGuide(){if(user){await api('/api/onboarding/complete',{method:'POST',body:{}});user.onboardingCompleted=true;}guideAcknowledgedThisVisit=true;try{localStorage.setItem('image-meow-guide-v1','seen')}catch{}}
$('#guide-continue').onclick=async e=>{e.currentTarget.disabled=true;try{await finishGuide();closeDialog('#help-dialog');if(guideAfterAPI&&!apiKey){renderAPIProfiles();openDialog('#key-dialog')}guideAfterAPI=false;}catch(error){$('#guide-error').textContent=error.message}finally{e.target.disabled=false}};
$('#help-dialog').addEventListener('cancel',e=>{if(!hasSeenGuide())e.preventDefault()});
async function afterSignIn(){announcementsReady=false;try{await loadAPIProfiles();await refreshStorage(false);await loadHistory();if(!user.onboardingCompleted&&guideAcknowledgedThisVisit)await finishGuide();if(!hasSeenGuide())openGuide(!apiKey);else if(!apiKey){renderAPIProfiles();openDialog('#key-dialog')}}finally{announcementsReady=true;queueAnnouncements();}}
async function loadAPIProfiles(){if(!user)return;const token=epoch;const data=await api('/api/api-profiles');if(token!==epoch)return;apiProfiles=data.profiles;selectedApiId=data.selectedId;apiKey=selectedApiId?'profile:'+selectedApiId:'';runtimes.forEach(r=>{r.paused=false;r.failures=0;r.nextQueryAt=0});renderAPIProfiles();updateIdentity();renderSettings();void loadToapisAvailability();startPolling();ensureActiveResults();ensureRecentThumbnails();}
function renderAPIProfiles(){const holder=$('#api-profile-list');holder.replaceChildren();if(!apiProfiles.length){const p=document.createElement('p');p.className='api-list-empty';p.textContent='还没有保存的 API，请在下方添加第一把密钥。';holder.append(p);return}for(const profile of apiProfiles){const row=document.createElement('div');row.className='api-profile-row'+(selectedApiId===profile.id?' selected':'');const use=document.createElement('button');use.type='button';use.className='api-use';use.setAttribute('aria-label','使用 API：'+profile.name);use.innerHTML=icon(selectedApiId===profile.id?'check':'key')+`<span>${esc(profile.name)}<small>${esc(PROVIDER_NAMES[profile.provider||'jitu'])} · ${esc(profile.keyHint)}${selectedApiId===profile.id?' · 当前使用':''}</small></span>`;use.onclick=async()=>{use.disabled=true;try{await api('/api/api-profiles/'+profile.id,{method:'POST',body:{}});selectedApiId=profile.id;apiKey='profile:'+profile.id;runtimes.forEach(r=>{r.paused=false;r.failures=0;r.nextQueryAt=0});updateIdentity();renderSettings();renderAPIProfiles();void loadToapisAvailability();closeDialog('#key-dialog');startPolling();ensureActiveResults();toast('已切换到 '+profile.name)}catch(e){$('#key-error').textContent=e.message}finally{use.disabled=false}};const remove=document.createElement('button');remove.type='button';remove.className='api-remove';remove.setAttribute('aria-label','移除 API：'+profile.name);remove.innerHTML=icon('close');remove.onclick=()=>{deleteAPIId=profile.id;$('#delete-api-name').textContent=profile.name;$('#delete-api-error').textContent='';openDialog('#delete-api-dialog')};row.append(use,remove);holder.append(row)}}
$('#key-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;$('#key-error').textContent='';try{const d=await api('/api/api-profiles',{method:'POST',body:{name:$('#api-name').value.trim(),key:$('#api-key').value.trim(),provider:$('#api-provider').value}});$('#api-key').value='';$('#api-key').type='password';$('#toggle-key').textContent='显示';$('#api-name').value='';await loadAPIProfiles();selectedApiId=d.profile.id;apiKey='profile:'+d.profile.id;updateIdentity();closeDialog('#key-dialog');renderWorkspace();startPolling();ensureActiveResults();toast('API 已加密保存，当前使用 '+d.profile.name)}catch(error){$('#key-error').textContent=error.message}finally{button.disabled=false}};
$('#confirm-delete-api').onclick=async e=>{e.currentTarget.disabled=true;try{await api('/api/api-profiles/'+deleteAPIId,{method:'DELETE'});await loadAPIProfiles();closeDialog('#delete-api-dialog');toast('已移除这把 API')}catch(error){$('#delete-api-error').textContent=error.message}finally{e.target.disabled=false}};
function threadTasks(id){return [...tasks.values()].filter(t=>t.conversationId===id).sort((a,b)=>a.createdAt-b.createdAt)}
function saveDraft(){const t=current();if(t)t.draft=$('#prompt').value}
function switchThread(id){saveDraft();activeId=id;rememberBoard();openSetting=null;closeMobileSidebar();render();ensureActiveResults();if(!isCanvas)requestAnimationFrame(scrollBottom)}
function render(){if(!current())activeId=newThread();$('#chat-title').textContent=current().title;$('#prompt').value=current().draft;$('#mode').value=current().settings.mode;$('#mask-file').value='';$('#mask-field').hidden=current().settings.mode!=='mask';renderSidebar();renderWorkspace();renderSettings();renderFiles();updateSize();updateComposerState()}
function renderSidebar(){const q=$('#search').value.trim().toLowerCase();const all=[...threads.values()].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.updatedAt-a.updatedAt);$('#sessions').replaceChildren();let visible=0;
 for(const t of all){const rows=threadTasks(t.id);if(q&&!t.title.toLowerCase().includes(q)&&!rows.some(r=>r.prompt.toLowerCase().includes(q)))continue;visible++;let button=document.createElement('button');button.className='session'+(t.id===activeId?' active':'');button.dataset.session=t.id;if(t.id===activeId)button.setAttribute('aria-current','true');
 const latest=rows.at(-1);const firstImage=[...rows].reverse().map(r=>images.get(r.id+':'+firstImageIndex(r))?.url).find(Boolean);button.innerHTML=`${firstImage?`<img class="thumb" src="${esc(firstImage)}" alt="最近生成的图片">`:`<span class="session-placeholder">${icon('image')}</span>`}<span class="session-copy"><span class="session-title">${t.pinned?'<span class="pin-mark">置顶</span>':''}${esc(t.title)}</span><span class="session-meta ${rows.some(r=>running(r)&&!(videoMode(r)&&r.status==='unknown'))?'running':''}">${rows.some(r=>running(r)&&!(videoMode(r)&&r.status==='unknown'))?'<i></i> 生成中 · 可切换'+workspaceItem:latest?`${esc(statusName(latest))} · ${rows.length} 次创作`:'等待你的灵感'}</span></span>`;button.onclick=()=>switchThread(t.id);const row=document.createElement('div');row.className='session-row'+(t.id===activeId?' active':'');const more=document.createElement('button');more.type='button';more.className='session-more';more.setAttribute('aria-label',workspaceItem+'操作：'+t.title);more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded',String(menuConversationId===t.id));more.innerHTML=icon('more');more.onclick=e=>{e.stopPropagation();openConversationMenu(t.id,more)};row.append(button,more);$('#sessions').append(row)}
 if(!visible){const empty=document.createElement('p');empty.className='sidebar-empty';empty.textContent=q?'没有找到相关'+workspaceItem+'。':user?'新建'+workspaceItem+'，开始你的第一次创作。':'登录后，可以找回你的创作记录。';$('#sessions').append(empty)}
}
function renderWorkspace(){if(board){board.render(current(),threadTasks(activeId));return;}const rows=threadTasks(activeId),container=$('#messages');if(!rows.length){container.className='empty';container.innerHTML=`<div><span class="empty-mark"><img class="welcome-cat" src="/cathead.png" alt="" width="600" height="468"></span><h1>今天，想把什么变成画面？</h1><p>写下一点灵感，剩下的交给喵图。</p><div class="suggestions"><button data-suggest="一只戴绿色围巾的橘猫坐在洒满阳光的窗边，治愈系插画，柔和暖光">窗边的小猫</button><button data-suggest="一座漂浮在云端的小屋，夕阳与柔软的云朵，梦幻的 3D 插画">云端小屋</button><button data-suggest="奶油色的极简花卉手机壁纸，柔和自然光，竖版构图">手机壁纸</button></div></div>`;container.querySelectorAll('[data-suggest]').forEach(b=>b.onclick=()=>{$('#prompt').value=b.dataset.suggest;current().draft=b.dataset.suggest;if(b.dataset.suggest.includes('竖版')){current().settings.ratio='9:16';renderSettings();updateSize()}$('#prompt').focus()});return}
 container.className='chat-content';container.replaceChildren();for(const task of rows){const article=document.createElement('article');article.id='turn-'+task.id;container.append(article);renderTurn(task,article)}
}
function updateTurn(task){if(task.conversationId!==activeId)return;if(board){board.updateTask(task);updateComposerState();return;}let el=document.getElementById('turn-'+task.id);const scroller=$('#chat-scroll'),atBottom=scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<100;if(!el){renderWorkspace()}else renderTurn(task,el);if(atBottom)requestAnimationFrame(scrollBottom);updateComposerState()}
function scrollBottom(){$('#chat-scroll').scrollTop=$('#chat-scroll').scrollHeight}
function errorMarkup(info,message){const reason=info?.reason||message||'服务未提供详细原因，请联系 API 供应商核对。';const code=info?.code;const http=info?.httpStatus;return `<div class="error-box" role="alert"><h3>这次创作未能完成</h3>${code||http?`<div class="error-meta">${code?'错误代码：'+esc(code):''}${code&&http?' · ':''}${http?'HTTP '+esc(http):''}${info?.unknownCode?'（该代码未收录于文档）':''}</div>`:''}<p>${esc(reason)}</p>${info?.upstreamMessage?`<div class="original-error">API 返回：${esc(info.upstreamMessage)}</div>`:''}${info?.requestId?`<div class="error-meta">上游请求号：${esc(info.requestId)}</div>`:''}</div>`}
function renderVideoTurn(task,response){
 const rt=runtime(task.id),toapis=task.provider==='toapis';
 if(task.status==='timed_out'){
  response.innerHTML=`<div class="error-box" role="status"><h3>视频生成超时</h3><p>${esc(task.error||'20 分钟内未收到生成结果，工作室已结束这条任务。再次提交前，可在供应商后台核对原任务和扣费。')}</p></div><p class="result-note">提交标记：${esc(task.idempotencyKey)}</p><div class="reply-actions"><button type="button" data-continue>继续创作</button><button type="button" data-reuse>重新编辑</button></div>`;
 }else if(task.status==='expired'){
  response.innerHTML='<div class="error-box"><h3>视频文件已过期</h3><p>可复用这次的提示词和参考素材继续创作。</p></div><div class="reply-actions"><button data-reuse>重新编辑</button></div>';
 }else if(task.status==='succeeded'){
  const path=workspaceAPI('/api/tasks/'+task.id+'/video');
  response.innerHTML=`<div class="status">${icon('check')}视频已完成</div><video class="video-result" controls playsinline preload="none" aria-label="播放生成的视频"></video><div class="video-playback-status" role="status" hidden></div><p class="result-foot">${toapis?'请在 ToAPIs 链接有效期内下载。':'即图保留成片 24 小时，请及时下载。'}${esc(taskCost(task))}</p><div class="reply-actions"><a href="${path}?download" download>${icon('download')}下载视频</a><button type="button" data-continue>${icon('plus')}继续创作</button><button data-reuse>${icon('edit')}重新编辑</button><button data-copy>${icon('copy')}复制提示词</button></div>`;
  const player=response.querySelector('video'),notice=response.querySelector('.video-playback-status');
  player.addEventListener('error',async()=>{
   const token=epoch;
   try{
    const {task:latest}=await api('/api/tasks/'+task.id);
    if(token!==epoch||!player.isConnected)return;
    if(latest.status==='expired'){upsertTask(latest);return;}
   }catch{if(token!==epoch||!player.isConnected)return;}
   notice.hidden=false;
   notice.textContent='视频暂时无法播放。请确认原 API 密钥仍可用，或稍后重试。';
   const retry=document.createElement('button');
   retry.type='button';retry.textContent='重新加载';
   retry.onclick=()=>{notice.hidden=true;player.load();};notice.append(' ',retry);
  });
  player.src=path;
 }else if(task.status==='unknown'||task.status==='submitting'&&!rt.submitting){
  const canRestore=pending.has(task.idempotencyKey)&&(task.status==='submitting'||task.id.startsWith('local-'));
  response.innerHTML=`<div class="error-box" role="status"><h3>视频提交待核对</h3><p>${esc(task.error||'供应商尚未确认原任务，请先核对提交状态。')}</p></div><p class="result-note">提交标记：${esc(task.idempotencyKey)}${task.upstreamId?'<br>供应商任务编号：'+esc(task.upstreamId):''}</p><div class="reply-actions"><button type="button" data-video-check>核对状态</button>${canRestore?'<button type="button" data-restore>恢复原提交</button>':''}</div>`;
  response.querySelector('[data-video-check]').onclick=()=>{
   if(!canQueryOriginal(task)){loadHistory();return;}
   if(!requireKey())return;
   rt.paused=false;rt.failures=0;rt.nextQueryAt=0;queryTask(task.id);startPolling();
  };
 }else if(task.status==='failed'){
  response.innerHTML=errorMarkup(task.errorInfo,task.error)+`<div class="reply-actions"><button data-reuse>${icon('edit')}重新编辑</button></div>`;
 }else{
  const label=task.status==='submitting'?'正在提交视频请求':task.status==='queued'?'视频请求已收到，正在排队':'正在生成视频…';
  response.innerHTML=`<div class="status" aria-live="polite"><span class="spinner"></span>${label}</div><p>切换后仍会自动查询生成状态。</p>`;
 }
}
function taskCost(task){
 if(task.provider!=='toapis')return task.charged!=null?' · 实际扣费 ¥'+Number(task.charged).toFixed(2):'';
 if(!task.billing)return '';
 if(task.billing.status==='pending')return ' · ToAPIs 待结算';
 if(task.billing.status==='refunded')return ' · ToAPIs 已退款';
 const amount=[task.billing.credits!=null?task.billing.credits+' Credits':null,task.billing.cost_usd!=null?'US$'+task.billing.cost_usd:null].filter(Boolean).join(' / ');
 return amount?' · 实际扣费 '+amount:' · ToAPIs 已结算';
}
function renderTurn(task,article,{canvas=false}={}){const rt=runtime(task.id);const settings=task.uiSettings||{},video=videoMode(task);
 const ratio=settings.ratio==='custom'?`${settings.customRatioWidth}:${settings.customRatioHeight}`:settings.ratio;
 const sizeLabel=video?'':task.provider==='toapis'?(task.model==='midjourney'?'四宫格':imageResolutionValue(settings.resolution||1024)):imageSizeLabel(task.size);
 const mediaMeta=video?`<span>${esc(task.size==='auto'?'自动画幅':task.size)}</span><span>${esc(videoDurationLabel(settings.videoSeconds??0))}</span>${settings.videoJituResolution||settings.videoSize?`<span>${esc(settings.videoSize||settings.videoJituResolution)}</span>`:''}`:`${ratio?`<span>${esc(ratio)}</span>`:''}<span>${esc(sizeLabel)}</span><span>${task.n} 张</span>`;
 const hasReference=video?Boolean(task.references?.length||settings.videoReferenceURL||Object.values(JITU_VIDEO_REFERENCE_FIELDS).some(({setting})=>settings[setting])||inputSnapshots.get(task.idempotencyKey)?.files.length):task.mode!=='text';
 article.innerHTML=`<div class="user-message">${esc(taskDescription(task))}</div><div class="user-meta"><span>${esc(modelName(task.model,task.provider))}</span>${mediaMeta}${task.apiProfileId?`<span>API：${esc(apiProfiles.find(p=>p.id===task.apiProfileId)?.name||'原 API')}</span>`:''}${hasReference?'<span>含参考素材'+(task.mode==='mask'?'与遮罩':'')+'</span>':''}</div><div class="assistant"><span class="assistant-icon">${icon('cat')}</span><div class="assistant-body"><div class="assistant-name">image meow <span class="time-label">${esc(new Date(task.createdAt*1000).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}))}</span></div><div class="turn-response"></div></div></div>`;const response=article.querySelector('.turn-response');
 if(video)renderVideoTurn(task,response);
 else if(task.status==='timed_out'){response.innerHTML='<div class="error-box" role="status"><h3>生图超时</h3><p>20 分钟内未收到生成结果，工作室已结束这条任务。再次提交前，可在供应商后台核对原任务和扣费。</p></div><div class="reply-actions"><button type="button" data-reuse>重新生图</button><button type="button" data-continue>继续创作</button></div>'}
 else if(task.status==='failed'){response.innerHTML=errorMarkup(task.errorInfo,task.error)+`<div class="reply-actions"><button data-reuse>${icon('edit')}重新编辑</button></div>`}
 else if(task.status==='expired'){response.innerHTML='<div class="error-box"><h3>图片结果已过期</h3><p>这条结果未保存到个人空间，且已超过供应商有效期。你可以复用提示词开始新的创作。</p></div><div class="reply-actions"><button data-reuse>重新编辑</button></div>'}
 else if(task.status==='unknown'||(task.status==='submitting'&&!rt.submitting)){response.innerHTML=errorMarkup(task.errorInfo,task.error||'提交结果尚未确认。请恢复原提交核对，不要重复发送。')+`<div class="result-note">${pending.has(task.idempotencyKey)?'恢复时将复用原参数、图片、密钥和提交标记，不创建新的付费任务。':task.references?.length?'原参考图已保存在当前账号。请先选择原 API，并在供应商控制台核对原提交，不要重复生成。':'这次原提交状态尚未确认，请在供应商控制台核对，不要重复生成。'}<br>提交标记：${esc(task.idempotencyKey)}</div>${pending.has(task.idempotencyKey)?'<div class="reply-actions"><button data-restore>恢复原提交</button></div>':''}`}
 else if(running(task)){response.innerHTML=`<div class="status" aria-live="polite"><span class="spinner"></span>${task.status==='submitting'?'正在提交你的灵感':task.status==='queued'?'请求已收到，正在排队':'正在把你的灵感变成图片…'}</div><p>你可以先写好下一轮提示词，本轮完成后直接发送，切换工作区也不会中断生成。</p><div class="pending-grid">${Array.from({length:Math.min(task.n,4)},()=>`<div class="placeholder">${icon('image')}<span>等待画面慢慢浮现</span></div>`).join('')}</div><div class="result-note">${apiKey?'自动查询生成状态 · 不提供完成百分比':'重新连接 API 后可继续查看进度'}</div>`}
 else if(task.status==='succeeded'){
 const total=task.resultCount||(Array.isArray(rt.result?.data)?rt.result.data.length:task.n);
 const vector=total>=2&&isNanoBananaVector(task,1)&&!task.deletedImages?.includes(1);
 const count=Math.max(0,total-(task.deletedImages?.length||0)),rasterCount=count-Number(vector),savedCount=task.savedImages?.length||0;const storageNote=task.resultsSaved?'已保存到个人空间，可随时查看和下载。空间不足时会优先清理最早的创作记录。':`已保存 ${savedCount} / ${count} ${vector?'个文件':'张'}到个人空间。${task.saveError||'正在保存图片…'} 未保存的图片仍受供应商链接有效期限制，请及时下载。`;response.innerHTML=`<div class="status">${icon('check')}已完成 · ${rasterCount} 张图片${vector?'和分层 SVG':''}</div><div class="image-grid"></div><div class="result-foot">请求规格 ${esc(sizeLabel)} · 以下载图片的实际尺寸为准${esc(taskCost(task))}<br>${esc(storageNote)}</div><div class="reply-actions">${vector?'<button type="button" data-svg-download>下载分层 SVG</button>':''}${!task.resultsSaved?'<button type="button" data-save-retry>重试保存</button>':''}<button type="button" data-continue>${icon('plus')}继续创作</button><button data-reuse>${icon('edit')}重新编辑</button><button data-copy>${icon('copy')}复制提示词</button></div>`;
 if(canvas)response.querySelector('.image-grid').remove();
 else{const grid=response.querySelector('.image-grid');if(!rasterCount)grid.textContent='本次生成的预览图片已删除。';if(rasterCount===1)grid.classList.add('single');for(let n=0,position=0;n<total;n++){if(task.deletedImages?.includes(n)||isNanoBananaVector(task,n))continue;position++;const card=document.createElement('div');card.className='image-card';card.style.aspectRatio=task.size.replace(/[x:]/,' / ');const img=document.createElement('img');img.alt=`生成作品 ${n+1}`;img.onload=()=>{if(img.naturalWidth&&img.naturalHeight)card.style.aspectRatio=img.naturalWidth+' / '+img.naturalHeight};const loading=document.createElement('div');loading.className='image-loading';const item=images.get(task.id+':'+n);if(item?.url){img.src=item.url;loading.hidden=true;img.onclick=()=>previewImage(item.url)}else{loading.textContent=item?.error||(!apiKey&&!hasSavedImage(task,n)?'连接 API 后查看未保存的图片':'正在加载图片…');if(item?.error){const retry=document.createElement('button');retry.textContent='重试加载';retry.onclick=()=>{images.delete(task.id+':'+n);loadImage(task,n,true)};loading.append(retry)}}
 const label=document.createElement('span');label.className='image-count';label.textContent=`${String(position).padStart(2,'0')} / ${String(rasterCount).padStart(2,'0')}`;card.append(img,loading,label);if(item?.url){const save=document.createElement('button');save.className='image-save';save.setAttribute('aria-label',`下载原图 ${n+1}`);save.innerHTML=icon('download');save.onclick=()=>download(item.url,`image-meow-${task.id}-${n+1}.${item.ext}`);card.append(save);const edit=document.createElement('button');edit.className='image-edit';edit.textContent='基于此图修改';edit.onclick=()=>useImage(task,n);card.append(edit)}grid.append(card);if(!item&&(apiKey||hasSavedImage(task,n)))loadImage(task,n)}}
 }
 if(rt.queryError&&task.status!=='timed_out'){const note=document.createElement('div');note.className='query-note';note.textContent=(rt.queryErrorInfo?.code?'错误代码：'+rt.queryErrorInfo.code+' · ':'')+rt.queryError+(rt.queryErrorInfo?.upstreamMessage?' API 返回：'+rt.queryErrorInfo.upstreamMessage:'')+(rt.paused?'（自动查询已暂停）':'（稍后自动重试）');const b=document.createElement('button');b.textContent='再次查询';b.onclick=()=>{if(!requireKey())return;rt.paused=false;rt.failures=0;rt.nextQueryAt=0;queryTask(task.id);startPolling()};note.append(document.createElement('br'),b);response.append(note)}
 article.querySelector('[data-svg-download]')?.addEventListener('click',()=>downloadResultImage(task.id,1).catch(error=>toast(error.message)));
 article.querySelector('[data-save-retry]')?.addEventListener('click',()=>{if(!requireKey())return;queryTask(task.id)});
 article.querySelector('[data-continue]')?.addEventListener('click',continueConversation);article.querySelector('[data-reuse]')?.addEventListener('click',()=>reeditTask(task));article.querySelector('[data-copy]')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(task.prompt);toast('已复制提示词')}catch{toast('可以选中上方提示词进行复制')}});article.querySelector('[data-restore]')?.addEventListener('click',()=>{const submission=pending.get(task.idempotencyKey);if(submission)submitGeneration(submission)});
}
function download(url,name){const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove()}
async function savedReferenceFile(path,name,type){
 const blob=await api(path,{blob:true});
 const file=new File([blob],name,{type:type||blob.type});
 if(file.type.startsWith('image/')&&/^\/api\/(?:canvas\/[a-f0-9-]{36}\/[a-f0-9-]{36}|tasks\/[a-f0-9-]{36}\/references\/\d{1,2})$/.test(path))savedImageFiles.set(file,path);
 return file;
}
function useImage(task,index){const item=images.get(task.id+':'+index);if(!item?.blob)return;const t=current();t.restoreToken=Symbol('generated-image');t.loadingInputs=false;t.inputRestoreError=null;t.editingTaskId=null;if(t.maskURL)URL.revokeObjectURL(t.maskURL);t.mask=null;t.maskURL=null;if(t.fileURLs.length)t.fileURLs.forEach(URL.revokeObjectURL);t.files=[new File([item.blob],`image-meow-reference.${item.ext}`,{type:item.blob.type})];t.fileURLs=t.files.map(URL.createObjectURL);t.settings.mode='edit';$('#mode').value='edit';$('#mask-field').hidden=true;renderSettings();renderFiles();updateSize();$('#prompt').value='';t.draft='';updateComposerState();$('#prompt').placeholder='描述想对这张图片做的修改…';$('#prompt').focus();toast('已将这张作品设为参考图，请描述想做的修改。')}
async function reeditTask(task){
 board?.open();
 const t=current();if(t.loadingInputs)return;
 const selectedFiles=[...t.files],selectedMask=t.mask;
 const requestToken=Symbol('reedit');t.restoreToken=requestToken;t.editingTaskId=task.id;t.inputRestoreError=null;
 const video=videoMode(task);
 if(video){
  t.settings={...defaults(),...task.uiSettings,mode:'video',videoProvider:task.provider||'jitu',videoModel:task.model,videoSeconds:task.uiSettings?.videoSeconds??4,videoRatio:task.uiSettings?.videoRatio??(task.size==='auto'?'':task.size)};
  t.videoURL=task.uiSettings?.videoReferenceURL||'';
  if(jituVideo(t.settings)&&!t.settings.videoImageLinks)t.settings.videoImageLinks=t.videoURL;
 }else t.settings={...defaults(),...task.uiSettings,imageProvider:task.provider||'jitu',model:task.model,count:task.n,mode:task.mode};
 if(!video&&!task.uiSettings){const [w,h]=task.size.split('x').map(Number);t.settings.ratio='custom';t.settings.customRatioWidth=w;t.settings.customRatioHeight=h;t.settings.resolution=Math.max(w,h)}
 t.fileURLs.forEach(URL.revokeObjectURL);t.files=[];t.fileURLs=[];if(t.maskURL)URL.revokeObjectURL(t.maskURL);t.mask=null;t.maskURL=null;
 t.draft=task.prompt;$('#prompt').value=task.prompt;$('#mode').value=t.settings.mode;$('#mask-field').hidden=t.settings.mode!=='mask';$('#mask-file').value='';
 const snapshot=inputSnapshots.get(task.idempotencyKey)||pending.get(task.idempotencyKey);
 const refs=task.references||[];
 t.loadingInputs=refs.length>0;renderSettings();renderFiles();updateSize();updateComposerState();$('#prompt').focus();
 try {
  if(refs.length){
   const restored=[];
   // Bound memory use for multi-reference tasks by downloading one original at a time.
   for(const ref of refs){const file=await savedReferenceFile(`/api/tasks/${task.id}/references/${ref.index}`,ref.name,ref.type);if(threads.get(t.id)!==t||t.restoreToken!==requestToken)return;restored.push({kind:ref.kind,file})}
   if(threads.get(t.id)!==t||t.restoreToken!==requestToken)return;
   t.files=restored.filter(r=>r.kind!=='mask').map(r=>r.file);t.mask=restored.find(r=>r.kind==='mask')?.file||null;
  }else if(snapshot){t.files=[...snapshot.files];t.mask=snapshot.mask||null}
  else if(task.mode!=='text'&&!video){
   t.files=selectedFiles;t.mask=task.mode==='mask'?selectedMask:null;
   t.inputRestoreError=t.files.length?'这条旧记录未保存原参考图，已保留当前选中的 '+t.files.length+' 张参考图'+(t.mask?'和 PNG 遮罩':'')+'。请核对图片后再生成。':'这条旧记录未保存原参考图，请重新上传参考图'+(task.mode==='mask'?'和 PNG 遮罩':'')+'。';
  }
  t.fileURLs=t.files.map(URL.createObjectURL);
 }catch(e){if(threads.get(t.id)!==t||t.restoreToken!==requestToken)return;t.files=[];t.fileURLs=[];t.mask=null;t.inputRestoreError='原参考图读取失败：'+e.message+' 请重新点击“重新编辑”重试，或上传替换图片。'}
 finally{if(threads.get(t.id)===t&&t.restoreToken===requestToken){t.loadingInputs=false;if(activeId===t.id){renderFiles();updateComposerState()}}}
}
function firstImageIndex(task){
 let index=0;
 while(task.deletedImages?.includes(index)||isNanoBananaVector(task,index))index++;
 return index;
}
function hasSavedImage(task,index=firstImageIndex(task)){return task.savedImages?.some(f=>f.index===index)||false;}
function loadImage(task,index,force=false){
 if(index>=(task.resultCount||task.n)||isNanoBananaVector(task,index)||task.deletedImages?.includes(index)||!apiKey&&!hasSavedImage(task,index)||task.conversationId!==activeId&&!force)return;
 return readResultImage(task.id,index,task);
}
function readResultImage(id,index,task){
 const key=id+':'+index,existing=images.get(key);
 if(existing)return existing.promise||existing;
 const token=epoch,loading={loading:true};
 images.set(key,loading);
 loading.promise=(async()=>{
  let item;
  try{
   const blob=await api(`/api/tasks/${id}/images/${index}`,{blob:true});
   if(token!==epoch||images.get(key)!==loading)return;
   const url=URL.createObjectURL(blob);
   item={blob,url,ext:blob.type==='image/svg+xml'?'svg':blob.type==='image/jpeg'?'jpg':blob.type.split('/')[1]||'png'};
  }catch(e){
   if(token!==epoch||images.get(key)!==loading)return;
   item={error:e.message};
  }
  images.set(key,item);
  const latest=tasks.get(id)||task;
  if(latest){
   updateTurn(latest);
   if(item.url&&index===firstImageIndex(latest))renderSidebar();
  }
  return item;
 })();
 return loading.promise;
}
const pendingImageDownloads=new Map();
async function downloadResultImage(id,index){
 const key=id+':'+index,token=epoch,task=tasks.get(id);
 if(task?.deletedImages?.includes(index))throw Error('这张图片已删除。');
 const cached=images.get(key);
 const filename=ext=>`image-meow-${id}-${index+1}.${ext}`;
 if(cached?.url){download(cached.url,filename(cached.ext));return;}
 if(pendingImageDownloads.get(key)===token)return;
 pendingImageDownloads.set(key,token);
 if(cached?.error)images.delete(key);
 toast('正在读取原图，网络较慢时可能需要几分钟…');
 try{
  const item=await readResultImage(id,index,task);
  if(token!==epoch||!item||images.get(key)!==item)return;
  if(item.error)throw Error(item.error);
  download(item.url,filename(item.ext));
 }finally{
  if(pendingImageDownloads.get(key)===token)pendingImageDownloads.delete(key);
 }
}
function localTaskTimedOut(task){
 return running(task)&&task.createdAt+20*60<=Date.now()/1000;
}
function expireLocalTasks(){
 for(const task of tasks.values())if(localTaskTimedOut(task))upsertTask(task);
}
setInterval(expireLocalTasks,1000);
function upsertTask(task){
 if(deletedConversationIds.has(task.conversationId)||deletedTaskRequests.has(task.idempotencyKey||task.id))return;
 if(localTaskTimedOut(task))task={...task,status:'timed_out',error:null,errorInfo:null};
 if(task.status==='timed_out'){
  const rt=runtime(task.id);rt.paused=true;rt.submitting=false;rt.queryError=null;
  pending.delete(task.idempotencyKey);
 }
 task=preserveDeletedImages(task);tasks.set(task.id,task);if(task.references?.length)inputSnapshots.delete(task.idempotencyKey);const t=threads.get(task.conversationId);if(t){t.updatedAt=Math.max(t.updatedAt,task.createdAt);t.local=false}renderSidebar();updateTurn(task)}
async function queryTask(id){const token=epoch;if(!user||querying.has(id))return;const task=tasks.get(id);if(!task||!apiKey&&!task.savedImages?.length||!canQueryOriginal(task)&&!task.savedImages?.length&&task.status!=='succeeded'||task.status==='timed_out')return;querying.add(id);try{const d=await api('/api/tasks/'+id);if(token!==epoch||!tasks.has(id))return;const rt=runtime(id);rt.failures=0;rt.queryError=null;rt.queryErrorInfo=null;rt.nextQueryAt=Date.now()+(task.provider==='toapis'?8500:5000);if(d.result)rt.result=d.result;for(const f of d.task.savedImages||[]){const imageId=d.task.id+':'+f.index;if(images.get(imageId)?.error)images.delete(imageId);}upsertTask(d.task);if((d.task.savedImages?.length||0)!==(task.savedImages?.length||0))refreshStorage();const latest=tasks.get(id);if(latest?.status==='succeeded'&&!videoMode(latest))loadImage(latest,firstImageIndex(latest),true)}catch(e){if(token!==epoch||!tasks.has(id)||tasks.get(id)?.status==='timed_out')return;const rt=runtime(id);rt.failures=(rt.failures||0)+1;rt.queryError=e.message;rt.queryErrorInfo=e.errorInfo;rt.paused=rt.failures>=6||e.status===422||e.status===403||e.status===404;rt.nextQueryAt=Date.now()+Math.min(30000,5000*rt.failures);updateTurn(task)}finally{if(token===epoch)querying.delete(id)}}
function startPolling(){clearTimeout(pollTimer);if(!apiKey||!user)return;const token=epoch;pollTimer=setTimeout(async()=>{if(token!==epoch||polling)return;polling=true;try{const list=[...tasks.values()].filter(t=>pollingTask(t)&&!runtime(t.id).paused&&(runtime(t.id).nextQueryAt||0)<=Date.now());const task=list.sort((a,b)=>(runtime(a.id).nextQueryAt||0)-(runtime(b.id).nextQueryAt||0))[0];if(task)await queryTask(task.id)}finally{if(token===epoch){polling=false;startPolling()}}},600)}
function ensureRecentThumbnails(){if(!user)return;const seen=new Set();for(const task of [...tasks.values()].sort((a,b)=>b.createdAt-a.createdAt)){if(videoMode(task)||seen.has(task.conversationId)||task.status!=='succeeded'||!hasSavedImage(task)&&(!apiKey||!resultsStillAvailable(task)))continue;seen.add(task.conversationId);loadImage(task,firstImageIndex(task),true);if(seen.size>=5)break}}
function ensureActiveResults(){if(!user)return;const rows=threadTasks(activeId);for(const t of rows){if(!videoMode(t)&&t.status==='succeeded'&&(t.savedImages?.length||apiKey&&resultsStillAvailable(t))){if(!runtime(t.id).result)queryTask(t.id);else loadImage(t,firstImageIndex(t))}else if(pollingTask(t))runtime(t.id).nextQueryAt=0}startPolling()}
async function loadHistory(){if(!user)return;const token=epoch;try{const [a,b]=await Promise.all([api('/api/conversations'),api('/api/tasks')]);if(token!==epoch)return;const oldActive=activeId;for(const c of a.conversations){const t=threads.get(c.id);const next={...t,...c,settings:t?.editingTaskId?t.settings:{...defaults(),...(c.settings||{})},draft:t?.draft||'',files:t?.files||[],fileURLs:t?.fileURLs||[],mask:t?.mask||null,local:false};if(t)Object.assign(t,next);else threads.set(c.id,next)}
 const liveIds=new Set([...a.conversations.map(c=>c.id),...b.tasks.map(t=>t.conversationId)]);for(const t of [...threads.values()])if(!t.local&&!liveIds.has(t.id))removeLocalConversation(t.id);
 for(const row of [...b.tasks].reverse()){const task=preserveDeletedImages(row);if(deletedConversationIds.has(task.conversationId)||deletedTaskRequests.has(task.idempotencyKey||task.id))continue;const t=threads.get(task.conversationId);if(!t)threads.set(task.conversationId,{id:task.conversationId,title:taskDescription(task).slice(0,60),settings:{...defaults(),...task.uiSettings,...(videoMode(task)?{mode:'video'}:{model:task.model,count:task.n,mode:task.mode})},draft:'',files:[],fileURLs:[],mask:null,local:false,createdAt:task.createdAt,updatedAt:task.createdAt});const previous=[...tasks.values()].find(p=>p.idempotencyKey===task.idempotencyKey&&p.id!==task.id);if(previous){tasks.delete(previous.id);runtimes.delete(previous.id)}tasks.set(task.id,task);if(task.references?.length)inputSnapshots.delete(task.idempotencyKey);if(task.upstreamId||videoMode(task)&&task.status==='unknown'||['succeeded','failed','expired','timed_out'].includes(task.status))pending.delete(task.idempotencyKey)}
 if(!restoredWorkspace&&a.conversations.length){let saved;try{saved=localStorage.getItem(historyKey())}catch{}activeId=threads.has(saved)?saved:a.conversations[0].id;if(oldActive!==activeId&&threads.get(oldActive)?.local&&!threads.get(oldActive).draft&&!threadTasks(oldActive).length)threads.delete(oldActive);}
 else if(threads.has(oldActive))activeId=oldActive;else if(!threads.has(activeId))activeId=[...threads.keys()][0]||newThread();restoredWorkspace=true;rememberBoard();render();ensureActiveResults();ensureRecentThumbnails()}catch(e){if(token===epoch)toast(e.message)}}
const settingNames={model:'选择模型',ratio:'画面比例',resolution:'图片清晰度',count:'生成数量'};const settingIcons={model:'image',ratio:'ratio',resolution:'image',count:'stack'};
function ratioPreview(settings){
 let [width,height]=settings.ratio==='custom'?[Number(settings.customRatioWidth),Number(settings.customRatioHeight)]:String(settings.ratio).split(':').map(Number);
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)width=height=1;
 const scale=16/Math.max(width,height),w=Number((width*scale).toFixed(3)),h=Number((height*scale).toFixed(3));
 return `<svg class="icon ratio-preview" viewBox="0 0 20 20" aria-hidden="true"><rect x="${(20-w)/2}" y="${(20-h)/2}" width="${w}" height="${h}" rx="2"/></svg>`;
}
function setSelect(selector,options,value,label=String){
 const select=$(selector);
 select.replaceChildren(...options.map(option=>new Option(label(option),option)));
 select.value=value;
}
function updateModelChoice(settings,kind,value){
 const [provider,id]=splitModel(value);
 Object.assign(settings,applyModel(settings,kind,provider,id));
 if(kind==='video'&&!videoInputOptions(id).includes(settings.videoInputMode))settings.videoInputMode='reference';
}
function renderSettings(){
 const s=current().settings,video=videoMode(s);
 const nano=!video&&isNanoBanana3(s),nanoTask=nanoBananaTask(s);
 nanoOptions.hidden=!nano;
 nanoSummary.textContent=nanoTask&&nano?`Nano Banana 3 · ${nanoBananaTasks[nanoTask]}`:'Nano Banana 3 设置';
 if(nano)mountNanoBananaOptions(nanoFields,s,(updates,key)=>{
  Object.assign(s,updates);
  if(nanoBananaTask(s)==='upscale'&&current().files.length)s.mode='edit';
  renderSettings();renderFiles();updateSize();
  nanoFields.querySelector(`[name="${key}"]`)?.focus({preventScroll:true});
 });
 const imageSpec=s.imageProvider==='toapis'?toapisModel(s.model,'image'):null;
 const videoSpec=s.videoProvider==='toapis'?toapisModel(s.videoModel,'video'):null;
 const magi=video&&s.videoProvider==='toapis'&&s.videoModel===MAGI_2_5;
 const videoParameters=videoSpec||jituVideoModel(s.videoModel);
 const minSeconds=videoParameters?.minSeconds??4,maxSeconds=videoParameters?.maxSeconds??10;
 const standard=jituVideo(s);
 const multipleVideo=video&&(standard||Boolean(videoSpec));
 const provider=video?s.videoProvider:s.imageProvider;
 $('#video-settings').hidden=!video;
 $('#video-controls').hidden=!video;
 $('#generation-form').classList.toggle('video-composer',video);
 $('#reference-files').multiple=!video||multipleVideo;
 $('#reference-files').accept=standard?JITU_VIDEO_ACCEPT:multipleVideo?'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,audio/mpeg,audio/wav,audio/x-wav':'image/png,image/jpeg,image/webp';
 $('#attach').ariaLabel=multipleVideo?'添加参考素材':'添加参考图片';
 $('#attach').title=$('#attach').ariaLabel;
 $('#mode').querySelector('[value="mask"]').disabled=Boolean(imageSpec);
 $('#mode').value=s.mode;
 $('#mask-field').hidden=s.mode!=='mask';
 setSelect('#video-model',modelChoices('video'),modelID(s.videoProvider,s.videoModel),choiceName);
 const durations=Array.from({length:maxSeconds-minSeconds+1},(_,i)=>i+minSeconds);
 setSelect('#video-seconds',durations,s.videoSeconds,videoDurationLabel);
 $('#video-seconds-field').hidden=!videoSpec;
 $('#jitu-duration-field').hidden=!standard;
 const resolutionControls=$('#jitu-resolution-controls');
 if(standard){
  configureJituDuration($('#jitu-duration'),s,value=>{s.videoSeconds=value;updateSize();});
  mountJituResolution(resolutionControls,s,changes=>Object.assign(s,changes),{disabled:!!current().loadingInputs});
 }else resolutionControls.replaceChildren();
 const videoRatios=videoRatiosForMode(videoParameters,s.videoInputMode);
 if(magi&&!videoRatios.includes(s.videoRatio))s.videoRatio='16:9';
 setSelect('#video-ratio',videoRatios,s.videoRatio,standard?jituVideoRatioLabel:String);
 const advanced=$('#jitu-video-options'),advancedBody=advanced.querySelector('div');
 advanced.hidden=!standard;
 if(standard){
  updateJituRatio=mountJituVideoOptions(advancedBody,s,(key,value)=>{s[key]=value;},{disabled:!!current().loadingInputs});
  advanced.open=advanced.open||s.videoRatio==='custom';
 }else advancedBody.replaceChildren();
 const magiOptions=$('#magi-video-options');
 magiOptions.hidden=!magi;
 if(magi)mountMagiVideoOptions(magiOptions.querySelector('div'),s,changes=>Object.assign(s,changes),{disabled:!!current().loadingInputs});
 setSelect('#video-resolution',videoSpec?.resolutions||[],s.videoResolution);
 setSelect('#video-input-mode',videoInputOptions(s.videoModel),s.videoInputMode,mode=>videoInputLabel(s.videoModel,mode));
 $('#video-resolution-field').hidden=!videoSpec;
 $('#video-input-mode-field').hidden=!videoSpec;
 $('#video-ratio').disabled=Boolean(videoSpec?.adaptiveFrames&&s.videoInputMode!=='reference');
 $('#video-reference-url').closest('label').hidden=magi||standard||Boolean(videoSpec&&s.videoInputMode!=='reference');
 $('#video-reference-url').value=current().videoURL||'';
 $('#video-reference-hint').hidden=magi;
 $('#video-reference-hint').textContent=videoSpec
  ?'可上传图片、支持的视频或音频。首尾帧按上传顺序使用。'
  :'用「＋」添加图片、视频、音频或文档，上传合计最多 16 MiB。';
 const modelValue=modelID(s.imageProvider,s.model);
 const choicesByKey={
  model:[...new Set([modelValue,...modelChoices('image')])],
  ratio:imageSpec?.ratios||['1:1','3:4','4:3','16:9','9:16','custom'],
  resolution:nano?nanoBananaResolutions(nanoTask):imageSpec?.resolutions||imageResolutions,
  count:[1,2,4,8,16]
 };
 const labelFor=(key,v)=>key==='model'?choiceName(v):key==='count'?v+' 张':key==='resolution'?resolutionLabel(v):v==='custom'?'自定义比例':v;
 for(const box of $$('.setting')){
  const key=box.dataset.key,choices=choicesByKey[key];
  box.hidden=video||!choices.length||key==='count'&&Boolean(imageSpec)||key==='ratio'&&nano&&nanoTask==='upscale';
  if(box.hidden)continue;
  const value=key==='model'?modelValue:s[key];
  const label=value==='custom'?`${s.customRatioWidth}:${s.customRatioHeight}`:labelFor(key,value);
  const button=`<button type="button" class="setting-toggle" aria-expanded="${openSetting===key}" aria-label="${esc(settingNames[key])}：${esc(label)}">${key==='ratio'?ratioPreview(s):icon(settingIcons[key])}<span>${esc(label)}</span>${icon('chevron').replace('class="icon"','class="icon chev"')}</button>`;
  const options=choices.map(v=>`<button type="button" class="option ${v===value?'selected':''}" data-choice="${esc(v)}"><span class="opt-left">${esc(labelFor(key,v))}</span>${v===value?icon('check'):''}</button>`).join('');
  let extra='';
  if(key==='ratio'&&!imageSpec)extra=`<div class="custom-ratio" ${value==='custom'?'':'hidden'}><label>自定义宽高比例</label><div class="ratio-inputs"><input type="number" aria-label="自定义比例宽" id="ratio-width" min="0.001" max="10000" step="any" value="${esc(s.customRatioWidth)}"><span>:</span><input type="number" aria-label="自定义比例高" id="ratio-height" min="0.001" max="10000" step="any" value="${esc(s.customRatioHeight)}"></div><p>输入比例数值；像素尺寸根据清晰度计算，并取整到 8 的倍数。</p><p class="inline-error" id="ratio-error" role="alert"></p><button type="button" class="apply" id="apply-ratio">应用比例</button></div>`;
  if(key==='count')extra=`<div class="custom-ratio"><label for="custom-count">自定义张数（1–16）</label><input class="count-input" type="number" id="custom-count" value="${esc(s.count)}" min="1" max="16"><button type="button" class="apply" id="apply-count">应用数量</button></div>`;
  if(key==='model'){
   const href=imageSpec?'https://docs.toapis.cn/docs/zh/api-reference/models':'https://www.jituapi.cn/models/'+encodeURIComponent(s.model);
   extra=`<button type="button" class="option" id="refresh-models">${icon('refresh')}更新可用模型</button><a class="render-link" target="_blank" rel="noopener noreferrer" href="${href}">查看模型文档</a>`;
  }
  box.innerHTML=button+`<div class="popover" ${openSetting===key?'':'hidden'}><div class="pop-title">${settingNames[key]}</div>${options}${extra}</div>`;
  box.querySelector('.setting-toggle').onclick=()=>{openSetting=openSetting===key?null:key;renderSettings();};
  box.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>{
   const v=b.dataset.choice;
   if(key==='model')updateModelChoice(s,'image',v);
   else s[key]=['count','resolution'].includes(key)?Number(v):v;
   if(!(key==='ratio'&&v==='custom'))openSetting=null;
   renderSettings();renderFiles();updateSize();
  });
  const applyRatio=box.querySelector('#apply-ratio');
  if(applyRatio)applyRatio.onclick=()=>{
   const trial={...s,customRatioWidth:Number($('#ratio-width').value),customRatioHeight:Number($('#ratio-height').value),ratio:'custom'};
   try{requestedSize(trial);Object.assign(s,trial);openSetting=null;renderSettings();updateSize();}
   catch(e){$('#ratio-error').textContent=e.message;}
  };
  const applyCount=box.querySelector('#apply-count');
  if(applyCount)applyCount.onclick=()=>{
   const count=Number($('#custom-count').value);
   if(!Number.isInteger(count)||count<1||count>16){toast('生成数量请填写 1 至 16 的整数。');return;}
   s.count=count;openSetting=null;renderSettings();
  };
  const refresh=box.querySelector('#refresh-models');
  if(refresh)refresh.onclick=async()=>{
   if(!requireUser())return;
   refresh.disabled=true;
   try{
    const profileId=submissionProfile(s.imageProvider);
    const {models:raw}=await api('/api/models?type=image',{profileId});
    const list=Array.isArray(raw)?raw:raw?.data||raw?.models;
    if(!Array.isArray(list))throw Error('返回的模型列表无法读取。');
    const ids=[...new Set(list.map(m=>typeof m==='string'?m:m.id||m.model||m.model_id||m.name).filter(m=>typeof m==='string'&&/^[\w.:-]{1,150}$/.test(m)))];
    if(s.imageProvider==='jitu'&&ids.length)models=ids;
    renderSettings();toast(ids.length?'当前密钥支持 '+ids.length+' 个已接入的图片模型。':'当前密钥未返回可用的图片模型。');
   }catch(e){toast(e.message);}finally{refresh.disabled=false;}
  };
 }
 const profile=profileFor(provider);
 $('#switch-api').title=profile?'本次创作使用 '+PROVIDER_NAMES[provider]+' · '+profile.name:'添加 '+PROVIDER_NAMES[provider]+' API 密钥';
}
function updateSize(){
 const settings=current().settings,video=videoMode(settings);
 const toapis=(video?settings.videoProvider:settings.imageProvider)==='toapis';
 const indicator=$('#size-description');
 if(toapis){
  indicator.textContent=video?`${settings.videoResolution} · ${settings.videoSeconds} 秒`:settings.model==='midjourney'?'四宫格':`${imageResolutionValue(settings.resolution)} · ${nanoBananaTask(settings)==='upscale'?'保持原图比例':settings.ratio}`;
  indicator.title='费用以 ToAPIs 返回的结算金额为准。';
 }else if(video){
  const rate=jituVideoModel(settings.videoModel)?.rate??3;
  try{
   const seconds=jituVideoSeconds(settings);
   indicator.textContent=seconds?`标准价 ¥${(rate*seconds/100).toFixed(2)}`:`按 6 秒预占 ¥${(rate*6/100).toFixed(2)}`;
  }catch{indicator.textContent=`请输入 1–${jituVideoModel(settings.videoModel)?.maxSeconds??10} 秒`; }
  indicator.title='标准渠道参考价格，实际费用以即图账户报价为准。';
 }else{
  indicator.removeAttribute('title');
  try{indicator.textContent=imageSizeLabel(requestedSize(settings).size);}
  catch{indicator.textContent='请调整画面比例';}
 }
 updateComposerState();
}
function continueConversation(){
 board?.open();
 saveDraft();updateComposerState();
 $('#generation-form').scrollIntoView({behavior:'smooth',block:'nearest'});
 $('#prompt').focus({preventScroll:true});
}
function updateComposerState(){
 if(!current())return;
 const t=current(),rows=threadTasks(activeId),generating=rows.some(running),uncertain=rows.some(task=>task.status==='unknown'),blocking=generating||!!t.loadingInputs;
 const video=videoMode(t.settings);
 const magi=video&&t.settings.videoProvider==='toapis'&&t.settings.videoModel===MAGI_2_5;
 const nanoTask=video?'':nanoBananaTask(t.settings),upscale=nanoTask==='upscale';
 const requestLabel=video?'发送视频生成请求':'发送生图请求';
 $('#generate').disabled=blocking;
 $('#generate').setAttribute('aria-label',requestLabel);
 for(const id of ['#video-model','#video-seconds','#video-resolution','#video-input-mode','#video-reference-url'])$(id).disabled=!!t.loadingInputs;
 $('#jitu-duration').disabled=!!t.loadingInputs||!jituVideo(t.settings);
 for(const field of $$('#jitu-resolution-controls select,#jitu-resolution-controls input'))field.disabled=!!t.loadingInputs;
 $('#video-ratio').disabled=!!t.loadingInputs||Boolean(t.settings.videoProvider==='toapis'&&toapisModel(t.settings.videoModel,'video')?.adaptiveFrames&&t.settings.videoInputMode!=='reference');

 $('#generate').title=t.loadingInputs?'正在恢复参考图':uncertain?'请先核对或恢复原提交':generating?'本轮完成后即可继续发送':requestLabel;
 for(const id of ['#mode','#mask-file'])$(id).disabled=!!t.loadingInputs;
 $('#attach').disabled=!!t.loadingInputs||magi&&t.settings.videoInputMode==='text';
 for(const field of $$('#magi-video-options :is(input,select,textarea)'))field.disabled=!!t.loadingInputs;
 for(const field of nanoFields.querySelectorAll('select'))field.disabled=!!t.loadingInputs;
 $('#prompt').hidden=upscale;
 $('#prompt').disabled=upscale;
 $('#prompt').maxLength=magi?toapisModel(MAGI_2_5,'video').promptLimit*2:10000;
 $('#prompt').required=!upscale&&!(nanoTask==='svg_layering'&&t.settings.mode==='edit'&&t.files.length);
 const hint=t.loadingInputs?'正在恢复原参考图与遮罩…':uncertain?'原提交状态尚未确认，请先核对或恢复原提交，避免重复生成。':generating?'本轮正在生成，可以先写好下一轮需求，完成后直接发送。':t.inputRestoreError||t.editingTaskId&&'正在重新编辑：可修改提示词、添加或移除参考图，再点击发送重新生成。'||(rows.length?'结果会保存在这张画布上。':'');
 $('#composer-hint').hidden=!hint;$('#composer-hint').textContent=hint;
 const referenceNote=$('#reference-storage-note');
 referenceNote.hidden=t.settings.mode==='text'||video&&!t.files.length;
 referenceNote.textContent=(video?t.settings.videoProvider:t.settings.imageProvider)==='toapis'
  ?'将上传本次附件到 ToAPIs，本站也会保存本次参考素材，供重新编辑。'
  :video?'上传的参考素材将随任务保存，供重新编辑时使用。':'参考图和遮罩将随任务保存，仅当前账号可读取，供重新编辑使用。';
 $('#prompt').placeholder=t.loadingInputs?'请等待参考图恢复完成…':generating?'先写下下一轮需求，本轮完成后即可发送…':video?'描述想让画面如何动起来…':t.settings.mode==='text'?(rows.length?'继续描述下一张想生成的画面…':'描述你想要的画面…'):'描述想做的修改；生图时将使用上方选中的参考图…';
}
function referenceProblem(files,settings){
 const video=videoMode(settings);
 const profile=video?settings.videoProvider:settings.imageProvider;
 const spec=profile==='toapis'?toapisModel(video?settings.videoModel:settings.model,video?'video':'image'):null;
 if(video&&spec&&settings.videoModel===MAGI_2_5){
  if(settings.videoInputMode==='text'&&files.length)return '文生视频模式不使用参考素材，请移除素材或切换模式。';
  if(['first','both'].includes(settings.videoInputMode)&&files.some(file=>mediaKind(file)!=='image'))return '首尾帧模式只支持图片。';
 }
 if(jituVideo(settings)){
  if(files.some(file=>!file.size||!jituReferenceFormat(file)))return '请使用即图支持的图片、视频、音频或文档格式。';
  if(files.reduce((sum,file)=>sum+file.size,0)>JITU_VIDEO_UPLOAD_LIMIT)return '素材上传合计不能超过 16 MiB。较大的素材可填写 HTTPS 直链。';
  return null;
 }
 const allowed=new Map([
  ['image/png',20*1024*1024],['image/jpeg',20*1024*1024],['image/webp',20*1024*1024],
  ['video/mp4',50_000_000],['video/quicktime',50_000_000],
  ['audio/mpeg',15_000_000],['audio/wav',15_000_000],['audio/x-wav',15_000_000]
 ]);
 const limits={image:spec?.references||(video?1:16),video:spec?.videoReferences||0,audio:spec?.audioReferences||0};
 for(const [kind,limit] of Object.entries(limits)){
  if(files.filter(file=>mediaKind(file)===kind).length>limit)return '参考素材数量超过当前模型限制，请移除多余附件。';
 }
 if(files.some(file=>!file.size||file.size>(allowed.get(file.type)||0)))return '请使用模型支持的素材格式和文件大小。';
 if(files.reduce((bytes,file)=>bytes+file.size,0)>49*1024*1024)return '素材合计不能超过 49 MiB。';
 return null;
}
function renderFiles(){
 const t=current(),video=videoMode(t.settings),attachments=$('#attachments');
 attachments.hidden=!t.files.length&&(!t.mask||video||t.settings.mode!=='mask');
 attachments.replaceChildren();
 function thumb(file,url,label,remove){
  const wrap=document.createElement('div');wrap.className='file-thumb';
  const preview=document.createElement('button');preview.type='button';preview.className='file-preview';preview.title=file.name;
  const kind=jituVideo(t.settings)?jituReferenceFormat(file)?.kind:mediaKind(file);
  if(kind==='image'){
   preview.setAttribute('aria-label','放大查看'+label+'：'+file.name);
   preview.setAttribute('aria-haspopup','dialog');preview.onclick=()=>previewImage(url,label+' · '+file.name,file.name);
   const img=document.createElement('img');img.src=url;img.alt=label;preview.append(img);
  }else{
   preview.disabled=true;
   preview.textContent={video:'视频',audio:'音频',file:'文档'}[kind]||'附件';
   preview.setAttribute('aria-label',file.name);
  }
  const button=document.createElement('button');button.type='button';button.className='file-remove';button.textContent='×';
  button.setAttribute('aria-label','移除'+label);button.disabled=!!t.loadingInputs;button.onclick=remove;
  wrap.append(preview,button);attachments.append(wrap);
 }
 const labels={image:'参考图片',video:'参考视频',audio:'参考音频',file:'参考文档'},counts={};
 t.files.forEach((file,index)=>{
  const kind=(jituVideo(t.settings)?jituReferenceFormat(file)?.kind:mediaKind(file))||'other';
  counts[kind]=(counts[kind]||0)+1;
  thumb(file,t.fileURLs[index],(labels[kind]||'附件')+' '+counts[kind],()=>{
   URL.revokeObjectURL(t.fileURLs[index]);t.files.splice(index,1);t.fileURLs.splice(index,1);renderFiles();updateComposerState();
  });
 });
 if(t.files.length){
  const label=document.createElement('span');label.className='attachment-count';label.textContent=t.files.length+' 个参考素材';attachments.append(label);
 }
 if(t.mask&&t.settings.mode==='mask'){
  if(!t.maskURL)t.maskURL=URL.createObjectURL(t.mask);
  thumb(t.mask,t.maskURL,'PNG 遮罩',()=>{
   URL.revokeObjectURL(t.maskURL);t.mask=null;t.maskURL=null;$('#mask-file').value='';renderFiles();updateComposerState();
  });
 }
}
function addFiles(incoming){
 const t=current(),list=[...incoming];
 if(!list.length)return;
 if(t.loadingInputs){toast('请等待原参考素材恢复完成。');return;}
 const problem=referenceProblem([...t.files,...list],t.settings);
 if(problem){toast(problem);return;}
 t.files.push(...list);t.fileURLs.push(...list.map(URL.createObjectURL));
 if(t.settings.mode==='text'){t.settings.mode='edit';$('#mode').value='edit';}
 t.inputRestoreError=null;renderFiles();updateComposerState();
}
$('#attach').onclick=()=>$('#reference-files').click();$('#reference-files').onchange=e=>{addFiles(e.target.files);e.target.value=''};$('#mask-file').onchange=e=>{const file=e.target.files[0];if(file&&(file.type!=='image/png'||file.size>20*1024*1024)){toast('遮罩必须是 20 MiB 以内的 PNG 文件。');e.target.value='';return}if(current().maskURL)URL.revokeObjectURL(current().maskURL);current().maskURL=null;current().mask=file||null;current().inputRestoreError=null;renderFiles();updateComposerState()};
$('#mode').onchange=e=>{
 current().settings.mode=e.target.value;openSetting=null;
 $('#mask-field').hidden=e.target.value!=='mask';
 renderSettings();renderFiles();updateSize();
};
$('#video-model').onchange=e=>{updateModelChoice(current().settings,'video',e.target.value);renderSettings();renderFiles();updateSize();};
$('#video-resolution').onchange=e=>{current().settings.videoResolution=e.target.value;updateSize();};
$('#video-input-mode').onchange=e=>{current().settings.videoInputMode=e.target.value;renderSettings();renderFiles();updateSize();};
$('#video-seconds').onchange=e=>{current().settings.videoSeconds=Number(e.target.value);updateSize()};
$('#video-ratio').onchange=e=>{
 const settings=current().settings;settings.videoRatio=e.target.value;
 if(jituVideo(settings)){
  updateJituRatio?.(settings.videoRatio);
  if(settings.videoRatio==='custom')$('#jitu-video-options').open=true;
 }
};
$('#video-reference-url').oninput=e=>{current().videoURL=e.target.value;};
$('#generation-form').addEventListener('dragover',e=>e.preventDefault());$('#generation-form').addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer?.files.length)addFiles(e.dataTransfer.files)});
function mediaSubmission(id,t,kind,settings,prompt,files,mask=null,referenceURL=''){
 const video=kind==='video',provider=video?settings.videoProvider:settings.imageProvider;
 const apiProfileId=submissionProfile(provider,video?settings.videoModel:settings.model);
 const spec=provider==='toapis'?toapisModel(video?settings.videoModel:settings.model,kind):null;
 const magi=video&&spec&&settings.videoModel===MAGI_2_5;
 const promptLimit=(spec||(video?jituVideoModel(settings.videoModel):null))?.promptLimit??10000;
 const nanoTask=video?'':nanoBananaTask(settings);
 if(nanoTask==='upscale'){
  if(!files.length)throw Error('请上传待超分的图片。');
  prompt='';
 }else if((!prompt&&!(nanoTask==='svg_layering'&&files.length))||Array.from(prompt).length>promptLimit)throw Error(`请输入提示词，最多 ${promptLimit} 个字符。`);
 const problem=referenceProblem(files,settings);
 if(problem)throw Error(problem);
 if(magi){
  settings={...settings};
  const mode=settings.videoInputMode;
  const counts={};
  for(const [type,field] of Object.entries(MAGI_LINK_FIELDS)){
   if(mode==='text'||mode!=='reference'&&type!=='image')delete settings[field];
   counts[type]=files.filter(file=>mediaKind(file)===type).length+magiVideoLinks(settings[field]).length;
  }
  const error=magiVideoMediaError(mode,counts);
  if(error)throw Error(error);
  if(counts.image>spec.references||counts.video>spec.videoReferences||counts.audio>spec.audioReferences)throw Error('参考素材数量超过当前模型限制。');
  const seed=settings.magiSeed;
  if(seed!=null&&seed!==''&&(!/^\d+$/.test(String(seed))||Number(seed)>MAGI_SEED_MAX))throw Error(`随机种子须为 0 至 ${MAGI_SEED_MAX} 的整数。`);
 }else if(video&&spec&&settings.videoInputMode!=='reference'){
  const expected=settings.videoInputMode==='both'?2:1;
  if(files.length!==expected||files.some(file=>mediaKind(file)!=='image'))throw Error('请按所选首尾帧模式和顺序添加图片。');
 }
 if(referenceURL){
  if(files.some(file=>mediaKind(file)==='image'))throw Error('请在上传参考图和填写参考图直链之间选择一种。');
  let url;try{url=new URL(referenceURL);}catch{}
  if(url?.protocol!=='https:'||url.port||url.username||url.password)throw Error('参考图直链必须使用 HTTPS。');
 }
 const p={
  conversationId:t.id,uiSettings:settings,mode:settings.mode,prompt,
  model:video?settings.videoModel:settings.model,
  size:video?settings.videoRatio:spec?settings.ratio:requestedSize(settings).size,
  n:video||spec?1:Number(settings.count)
 };
 if(video){
  if(jituVideo(settings)){
   Object.assign(p,jituVideoRequest(settings));
   delete p.size;
  }else{
   p.seconds=String(settings.videoSeconds);p.aspect_ratio=settings.videoRatio;
   if(referenceURL)p.input_reference=referenceURL;
  }
 }else{
  if(!Number.isInteger(p.n)||p.n<1||p.n>16)throw Error('生成数量请填写 1 至 16 张。');
  if(p.mode!=='text'&&!files.length)throw Error('图生图需要先添加参考图片。');
  if(p.mode==='mask'&&!mask)throw Error('局部编辑还需要 PNG 遮罩。');
 }
 return {id,p,provider,files,mask,originalKey:apiKey,apiProfileId,createdAt:Date.now()/1000,localId:null};
}
function captureSubmission(){
 const t=current(),settings={...t.settings};
 if(t.loadingInputs)throw Error('请等待原参考素材恢复完成。');
 const video=videoMode(settings);
 return mediaSubmission(crypto.randomUUID(),t,video?'video':'image',settings,$('#prompt').value.trim(),settings.mode==='text'?[]:[...t.files],
  settings.mode==='mask'?t.mask:null,video&&settings.videoProvider==='toapis'&&settings.videoModel!==MAGI_2_5&&settings.videoInputMode==='reference'?t.videoURL?.trim()||'':'');
}
async function submitGeneration(submission){if(!requireKey())return;const t=threads.get(submission.p.conversationId);if(!t)return;if(!submission.apiProfileId&&submission.originalKey!==apiKey){toast('恢复原提交需要重新连接原来的 API 密钥。');return}let local=submission.localId&&tasks.get(submission.localId);if(local&&runtime(local.id).submitting)return;if(!local){const found=[...tasks.values()].find(x=>x.idempotencyKey===submission.id);if(found){submission.localId=found.id;local=found}else{const id='local-'+submission.id;submission.localId=id;local={id,conversationId:t.id,idempotencyKey:submission.id,mode:submission.p.mode,provider:submission.provider,prompt:submission.p.prompt,model:submission.p.model,size:videoMode(submission.p)&&submission.provider==='jitu'?submission.p.aspect_ratio||'auto':submission.p.size,n:submission.p.n,uiSettings:submission.p.input_reference?{...submission.p.uiSettings,videoReferenceURL:submission.p.input_reference}:submission.p.uiSettings,apiProfileId:submission.apiProfileId,createdAt:submission.createdAt,status:'submitting'};tasks.set(id,local)}}
 const token=epoch;runtime(local.id).submitting=true;local.status='submitting';inputSnapshots.set(submission.id,{files:[...submission.files],mask:submission.mask});t.editingTaskId=null;t.inputRestoreError=null;pending.set(submission.id,submission);if(t.title==='未命名'+workspaceItem)t.title=taskDescription(local).slice(0,60);t.updatedAt=Date.now()/1000;if(activeId===t.id){$('#chat-title').textContent=t.title;renderWorkspace();updateComposerState()}renderSidebar();
 try{
 const video=videoMode(submission.p),jitu=video&&submission.provider==='jitu';
 if(jitu)await checkJituVideoClips(submission.files);
 if(token!==epoch||deletedTaskRequests.has(submission.id)||!threads.has(t.id))return;
 let body=submission.p;
 if(video?submission.files.length:body.mode!=='text'){
  body=new FormData();
  for(const [name,value] of Object.entries(submission.p))body.set(name,typeof value==='object'?JSON.stringify(value):String(value));
  for(const f of submission.files){
   const kind=jitu?jituReferenceFormat(f).kind:mediaKind(f);
   const savedPath=jitu&&kind==='image'?savedImageFiles.get(f):null;
   body.append(!video&&kind==='image'&&submission.provider!=='toapis'&&submission.files.length>1?'image[]':kind,savedPath?JSON.stringify({path:savedPath,name:f.name.slice(0,240)}):f);
  }
  if(submission.mask)body.set('mask',submission.mask);
 }
 const d=await api(video?'/api/tasks/videos':'/api/tasks',{method:'POST',profileId:apiProfiles.some(p=>p.id===submission.apiProfileId)?submission.apiProfileId:profileFor(submission.provider)?.id,headers:{'Idempotency-Key':submission.id,'X-API-Provider':submission.provider},body});if(token!==epoch||deletedTaskRequests.has(submission.id))return;tasks.delete(local.id);runtimes.delete(local.id);pending.delete(submission.id);submission.localId=d.task.id;if(d.result)runtime(d.task.id).result=d.result;upsertTask(d.task);if(activeId===t.id){renderWorkspace();updateComposerState()}startPolling();if(d.task.status==='succeeded'&&!video)loadImage(d.task,firstImageIndex(d.task));}
 catch(e){if(token!==epoch||deletedTaskRequests.has(submission.id))return;const ambiguous=!e.status||e.status>=500||[429,409].includes(e.status);local.status=ambiguous?'unknown':'failed';local.error=e.message;local.errorInfo=e.errorInfo;runtime(local.id).submitting=false;if(!ambiguous)pending.delete(submission.id);upsertTask(local);await loadHistory()}
 finally{if(token===epoch){runtime(submission.localId).submitting=false;updateComposerState();await refreshStorage()}}
}
$('#generation-form').onsubmit=e=>{e.preventDefault();const s=current().settings;if(!requireKey(videoMode(s)?s.videoProvider:s.imageProvider))return;if(threadTasks(activeId).some(t=>running(t))){toast('请等待本轮完成或核对原提交，再继续发送。');return}try{const submission=captureSubmission();board?.placeTask(submission.id);current().draft='';$('#prompt').value='';submitGeneration(submission)}catch(e){toast(e.message)}};
$('#prompt').addEventListener('input',saveDraft);$('#prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#generation-form').requestSubmit()}});
$('#new-chat').onclick=()=>{saveDraft();const id=newThread();switchThread(id);if(isCanvas&&user)ensureRemoteConversation(current()).catch(e=>toast(e.message));if(!isCanvas)$('#prompt').focus()};$('#search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(renderSidebar,80)};$('#history-refresh').onclick=()=>{saveDraft();if(requireUser())loadHistory()};
async function ensureRemoteConversation(t){
 if(!t.local||!user)return;
 if(!t.creating)t.creating=api('/api/conversations',{method:'POST',body:{id:t.id,title:t.title,pinned:!!t.pinned,settings:t.settings}}).then(()=>{t.local=false}).finally(()=>{t.creating=null});
 return t.creating;
}
function closeConversationMenu(){menuConversationId=null;if($('#conversation-menu'))$('#conversation-menu').hidden=true;$$('.session-more[aria-expanded=true]').forEach(b=>b.setAttribute('aria-expanded','false'));}
function openConversationMenu(id,anchor){if(menuConversationId===id){closeConversationMenu();return}menuConversationId=id;const t=threads.get(id);$('#pin-conversation').textContent=t.pinned?'取消置顶':'置顶'+workspaceItem;const menu=$('#conversation-menu');menu.hidden=false;const rect=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(rect.right-170,innerWidth-178))+'px';menu.style.top=Math.max(8,Math.min(rect.bottom+4,innerHeight-145))+'px';anchor.setAttribute('aria-expanded','true');menu.querySelector('button').focus();}
function renameConversation(id){const t=threads.get(id);if(!t)return;renameTargetId=id;$('#conversation-name').value=t.title;$('#rename-error').textContent='';closeConversationMenu();openDialog('#rename-dialog');$('#conversation-name').focus();}
$('#pin-conversation').onclick=async()=>{const t=threads.get(menuConversationId);closeConversationMenu();if(!t||!requireUser())return;try{await ensureRemoteConversation(t);await api('/api/conversations/'+t.id,{method:'PATCH',body:{pinned:!t.pinned}});t.pinned=!t.pinned;renderSidebar()}catch(e){toast(e.message)}};
$('#menu-rename').onclick=()=>renameConversation(menuConversationId);
$('#menu-delete').onclick=()=>{const t=threads.get(menuConversationId);if(!t)return;deleteTargetId=t.id;$('#delete-conversation-name').textContent=t.title;$('#delete-conversation-error').textContent='';closeConversationMenu();openDialog('#delete-conversation-dialog')};
function removeLocalConversation(id){board?.forget(id);const t=threads.get(id);if(!t)return;t.fileURLs.forEach(URL.revokeObjectURL);if(t.maskURL)URL.revokeObjectURL(t.maskURL);threads.delete(id);for(const task of [...tasks.values()])if(task.conversationId===id){tasks.delete(task.id);runtimes.delete(task.id);querying.delete(task.id);pending.delete(task.idempotencyKey);inputSnapshots.delete(task.idempotencyKey);for(const [key,item]of images)if(key.startsWith(task.id+':')){if(item.url)URL.revokeObjectURL(item.url);images.delete(key);}}}
$('#confirm-delete-conversation').onclick=async e=>{e.currentTarget.disabled=true;try{const t=threads.get(deleteTargetId);if(!t)return;if(!t.local)await api('/api/conversations/'+t.id,{method:'DELETE'});deletedConversationIds.add(t.id);removeLocalConversation(t.id);if(activeId===t.id)activeId=[...threads.keys()][0]||newThread();closeDialog('#delete-conversation-dialog');render();ensureActiveResults();await refreshStorage(false);toast(workspaceItem+'已删除')}catch(error){$('#delete-conversation-error').textContent=error.message}finally{e.target.disabled=false}};
$('#rename-chat').onclick=()=>renameConversation(activeId);$('#rename-form').onsubmit=async e=>{e.preventDefault();const t=threads.get(renameTargetId),title=$('#conversation-name').value.trim();if(!t)return;if(!title){$('#rename-error').textContent='请输入'+workspaceItem+'名称。';return}const button=e.submitter;button.disabled=true;try{if(user){await ensureRemoteConversation(t);await api('/api/conversations/'+t.id,{method:'PATCH',body:{title}});}t.title=title;renderSidebar();if(activeId===t.id)$('#chat-title').textContent=title;closeDialog('#rename-dialog')}catch(error){$('#rename-error').textContent=error.message}finally{button.disabled=false}};
document.addEventListener('click',e=>{if(!e.composedPath().some(node=>node instanceof Element&&(node.closest('.session-more')||node.id==='conversation-menu')))closeConversationMenu()});
$('#conversation-menu').addEventListener('keydown',e=>{const buttons=[...e.currentTarget.querySelectorAll('button')];const index=buttons.indexOf(document.activeElement);if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()}});
const sidebarMedia=matchMedia('(max-width:700px)');
function syncSidebarState(){const expanded=sidebarMedia.matches?$('#app').classList.contains('menu-open'):!$('#app').classList.contains('sidebar-collapsed');$('#mobile-menu').setAttribute('aria-expanded',String(expanded));$('#collapse').setAttribute('aria-expanded',String(expanded));$('.sidebar').inert=!expanded;}
function setSidebarOpen(open){if(sidebarMedia.matches)$('#app').classList.toggle('menu-open',open);else{$('#app').classList.toggle('sidebar-collapsed',!open);$('#app').classList.remove('menu-open')}syncSidebarState();$(open?'#collapse':'#mobile-menu').focus();}
function closeMobileSidebar(){const wasOpen=$('#app').classList.contains('menu-open');$('#app').classList.remove('menu-open');syncSidebarState();if(wasOpen&&sidebarMedia.matches)$('#mobile-menu').focus();}
$('#mobile-menu').onclick=()=>setSidebarOpen(true);$('#shade').onclick=closeMobileSidebar;$('#collapse').onclick=()=>setSidebarOpen(false);
sidebarMedia.addEventListener('change',()=>{$('#app').classList.remove('menu-open');syncSidebarState()});syncSidebarState();
// Let editing inputs keep their values when clicking inside an open parameter menu.
document.addEventListener('click',e=>{if(!e.composedPath().some(node=>node instanceof Element&&node.matches('.setting'))&&openSetting){openSetting=null;renderSettings()}});document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.closest('.popover')){e.preventDefault();const apply=e.target.closest('.popover').querySelector('#apply-ratio,#apply-count');apply?.click();return}if(e.key==='Escape'){closeConversationMenu();openSetting=null;renderSettings();closeMobileSidebar()}});
window.addEventListener('beforeunload',e=>{if(pending.size){e.preventDefault();e.returnValue=''}});
async function submitGraphNode({id,thread,kind,prompt,settings,files,mask}){
 if(!requireUser())throw Error('请先登录。');
 if(!hasSeenGuide()){openGuide(false);throw Error('请先完成使用指南。');}
 if(threadTasks(thread.id).some(running))throw Error('请等待当前画布的任务结束。');
 const s={...defaults(),...settings},video=kind==='video';
 s.mode=video?'video':mask?'mask':files.length?'edit':'text';
 await submitGeneration(mediaSubmission(id,thread,kind,s,prompt.trim(),files,mask||null));
 const task=threadTasks(thread.id).find(t=>t.idempotencyKey===id);
 if(!task||['unknown','failed','timed_out'].includes(task.status))throw Error(task?.error||'请核对生成任务状态。');
 return task;
}
async function submitGraphText({model,prompt,temperature,maxTokens,files}){
 if(!requireUser())throw Error('请先登录。');
 if(!hasSeenGuide()){openGuide(false);throw Error('请先完成使用指南。');}
 const profileId=submissionProfile('toapis',model);
 let body={model,prompt,...(temperature==null?{}:{temperature}),...(maxTokens==null?{}:{maxTokens})};
 if(files.length){
  const form=new FormData();
  for(const [name,value] of Object.entries(body))form.set(name,String(value));
  for(const file of files)form.append('image',file);
  body=form;
 }
 return api('/api/text-generate',{method:'POST',profileId,body});
}
function preserveDeletedImages(task){
 const deletedImages=tasks.get(task.id)?.deletedImages||[];
 if(!deletedImages.length)return task;
 const merged=[...new Set([...deletedImages,...(task.deletedImages||[])])];
 return {...task,deletedImages:merged,savedImages:task.savedImages?.filter(file=>!merged.includes(file.index))};
}
function applyCanvasDeletion(data){
 const removed=new Set(data.removedTaskIds),retained=new Set(data.tasks.map(task=>task.idempotencyKey||task.id));
 for(const [key,node] of Object.entries(data.layout)){
  if(!node.deleted)continue;
  const parts=key.split(':');
  if((parts[0]==='node'||parts[0]==='task'&&parts.length===2)&&!retained.has(parts[1])){
   deletedTaskRequests.add(parts[1]);
   pending.delete(parts[1]);inputSnapshots.delete(parts[1]);
  }
 }
 for(const t of tasks.values()){
  if(removed.has(t.id)||t.id.startsWith('local-')&&deletedTaskRequests.has(t.idempotencyKey)){
   deletedTaskRequests.add(t.idempotencyKey||t.id);
   tasks.delete(t.id);runtimes.delete(t.id);
   removed.add(t.id);
  }
 }
 const deletedFiles=new Set();
 for(const t of data.tasks){
  tasks.set(t.id,preserveDeletedImages(t));
  for(const index of t.deletedImages||[])deletedFiles.add(t.id+':'+index);
  runtimes.delete(t.id);
 }
 for(const [key,item] of images){
  if(!removed.has(key.split(':')[0])&&!deletedFiles.has(key))continue;
  if(item.url)URL.revokeObjectURL(item.url);
  images.delete(key);
 }
 renderSidebar();updateComposerState();
}
function imageResult(task,index,retry=false){
 const key=task.id+':'+index;
 if(retry&&images.get(key)?.error)images.delete(key);
 if(!images.has(key)){
  if(!apiKey&&!hasSavedImage(task,index))return {error:'连接 API 后查看未保存的图片。'};
  loadImage(task,index);
 }
 return images.get(key);
}
const board=isCanvas?(await import('/canvas.js')).mountCanvas({imageResult,applyCanvasDeletion,api,savedReferenceFile,icon,ratioPreview,modelName,current,submitGraphNode,submitGraphText,localTaskTimedOut,requireKey,defaults,modelID,choiceName,modelChoices,splitModel,videoInputOptions,videoInputLabel,profileFor,allTasks:()=>[...tasks.values()],threads:()=>[...threads.values()],switchThread,renameConversation,setSidebarOpen,openGuide,reedit:reeditTask,deleteBoard:id=>{menuConversationId=id;$('#menu-delete').click()},download,downloadResultImage,rows:()=>threadTasks(activeId),user:()=>user,ensure:ensureRemoteConversation,requireUser,addFiles,renderFiles,updateComposerState,renderTurn,previewImage,toast,refreshStorage,renderSettings,updateSize}):null;
activeId=newThread();render();updateIdentity();renderStorage();try{updateFeed=await api('/api/updates');}catch{}try{authConfig=await api('/api/config');selectAuth(authMode);}catch{$('#auth-service-note').textContent='暂时无法确认邮件服务状态，请稍后重试。';}try{const d=await api('/api/me');user=d.user;updateIdentity();if(user){await loadAPIProfiles();await refreshStorage(false);await loadHistory();if(!hasSeenGuide())openGuide(false)}else if(!hasSeenGuide())openGuide(false)}catch(e){toast(e.message)}
announcementsReady=true;queueAnnouncements();
