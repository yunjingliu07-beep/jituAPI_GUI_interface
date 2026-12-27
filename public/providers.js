export const PROVIDER_NAMES = {jitu:'即图',toapis:'ToAPIs'};
export const JITU_IMAGE_MODELS = ['gpt-image-2.5-flare','gpt-image-2.6','gpt-image-2.6-flare','gpt-image-2.6-sunburst','gpt-image-1k-2k-4k-th','gpt-image-2.5-sunburst','gpt-image-2','gpt-image-2.5'];
export const JITU_VIDEO_RATIOS = ['','16:9','9:16','4:3','3:4','1:1','3:2','2:3','custom'];
const museVideo = {minSeconds:1,maxSeconds:10,ratios:JITU_VIDEO_RATIOS,rate:3,promptLimit:4000};
const jituVideoSpecs = {
 'muse-video':{...museVideo,label:'Muse Video'},
 'muse-video-cdn':{...museVideo,label:'Muse Video CDN',rate:4},
 'muse-video-flash':{...museVideo,label:'Muse Video Flash'},
 'muse2.0':{...museVideo,label:'Muse 2.0',maxSeconds:30}
};
export const JITU_VIDEO_MODELS = Object.keys(jituVideoSpecs);
export const jituVideoModel = id => typeof id==='string'&&Object.hasOwn(jituVideoSpecs,id)?jituVideoSpecs[id]:null;
export const JITU_VIDEO_UPLOAD_LIMIT = 16 * 1024 * 1024;
export const JITU_VIDEO_REFERENCE_FIELDS = {
 image:{field:'images',setting:'videoImageLinks',label:'图'},
 video:{field:'videos',setting:'videoClipLinks',label:'视频'},
 audio:{field:'audios',setting:'videoAudioLinks',label:'音频'},
 file:{field:'files',setting:'videoFileLinks',label:'文档'}
};
const jituMediaFormats = {
 jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',heic:'image/heic',heif:'image/heif',avif:'image/avif',
 mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm','3gp':'video/3gpp',
 mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',ogg:'audio/ogg',flac:'audio/flac',aac:'audio/aac',opus:'audio/opus',
 pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};
const jituMediaTypes = new Set(Object.values(jituMediaFormats));
export const JITU_VIDEO_ACCEPT = Object.keys(jituMediaFormats).map(ext=>'.'+ext).join(',');
export function jituReferenceFormat(file) {
 const extension=file.name?.split('.').at(-1)?.toLowerCase();
 const knownExtension=extension&&Object.hasOwn(jituMediaFormats,extension)?jituMediaFormats[extension]:null;
 const type=knownExtension||(jituMediaTypes.has(file.type)?file.type:null);
 return type?{type,kind:type.startsWith('application/')?'file':type.split('/')[0]}:null;
}
export const jituVideoRatioLabel = value => value===''?'自动画幅':value==='custom'?'自定义画幅':value;
export const videoDurationLabel = value => Number(value)===0?'自动时长':`${value} 秒`;
const videoShortEdges = {HD:720,FHD:1080,'4K':2160,UHD:2160};
const videoPair = value=>/^([1-9]\d{0,14})[x:]([1-9]\d{0,14})$/.exec(value)?.slice(1).map(Number);
export function jituVideoDelivery({aspect_ratio='',resolution='',size=''}={}) {
 if([aspect_ratio,resolution,size].some(value=>typeof value!=='string'||value.length>64))throw Error('请检查画幅、分辨率和交付尺寸。');
 const ratio=aspect_ratio.trim();
 const direction={横屏:1,竖屏:-1,方形:0};
 const ratioPair=value=>videoPair(value.includes(':')?value:'');
 const res=resolution.trim().replace(/[×X]/g,'x');
 const output=size.trim().replace(/[×X]/g,'x');
 const readPixels=value=>{
  const pair=videoPair(value.includes('x')?value:'');
  if(!pair||pair.some(n=>n%2||n>4096)||pair[0]*pair[1]>4096*2160)throw Error('宽高须为正偶数，最长边不超过 4096，总像素不超过 4096 × 2160。');
  return pair;
 };
 const shortEdge=value=>{
  const preset=Object.hasOwn(videoShortEdges,value.toUpperCase())?videoShortEdges[value.toUpperCase()]:null;
  if(preset)return preset;
  const match=/^([1-9]\d{0,3})p$/i.exec(value),edge=Number(match?.[1]);
  if(edge>=2&&edge<=2160&&edge%2===0)return edge;
  throw Error('分辨率请使用 720p、1080p、4K、HD、FHD、UHD、有效短边或宽 × 高。');
 };
 if(ratio&&!ratioPair(ratio)&&!Object.hasOwn(direction,ratio))throw Error('画幅请填写正整数比例，或使用横屏、竖屏、方形。');
 const resolutions=[res,output].filter(Boolean).filter(value=>!value.includes(':'));
 const sizePair=output.includes('x')?readPixels(output):null;
 const smallSize=sizePair?.every(edge=>edge<64);
 const pairs=[res.includes('x')?readPixels(res):null,smallSize?null:sizePair].filter(Boolean);
 const edges=resolutions.filter(value=>!value.includes('x')).map(shortEdge);
 if(res.includes(':')||output.includes(':')&&!ratioPair(output))throw Error('请填写有效的分辨率或交付尺寸。');
 const ratios=[ratioPair(ratio),ratioPair(output),smallSize?sizePair:null,...pairs].filter(Boolean);
 if(ratios.length>1&&ratios.some(([w,h])=>BigInt(w)*BigInt(ratios[0][1])!==BigInt(h)*BigInt(ratios[0][0]))||
   Object.hasOwn(direction,ratio)&&ratios.some(([w,h])=>Math.sign(w-h)!==direction[ratio])||
   pairs.length>1&&pairs.some(([w,h])=>w!==pairs[0][0]||h!==pairs[0][1])||
   edges.some(edge=>edge!==edges[0])||pairs.length&&edges.length&&Math.min(...pairs[0])!==edges[0]){
  throw Error('画幅、分辨率和交付尺寸须一致。');
 }
 return {...(ratio?{aspect_ratio:ratio}:{}),...(res?{resolution:res}:{}),...(output?{size:output}:{})};
}
const standardRatios = ['1:1','3:2','2:3','4:3','3:4','5:4','4:5','16:9','9:16','21:9'];
const bananaRatios = ['auto',...standardRatios,'1:4','4:1','1:8','8:1'];
const seedreamRatios = ['1:1','4:3','3:4','16:9','9:16','3:2','2:3','21:9'];
const videoRatios = ['16:9','9:16','21:9','4:3','3:4','1:1'];
const gptImage = {kind:'image',ratios:['auto',...standardRatios],resolutions:[1024,2048,4096],references:10,imageField:'reference_images'};
const bananaImage = {kind:'image',ratios:bananaRatios,resolutions:[1024,2048,4096],references:14,imageField:'image_urls'};
const video = {kind:'video',ratios:[...videoRatios,'adaptive'],resolutions:['480p','720p'],references:10,videoReferences:5,audioReferences:5};
export const DEFAULT_TEXT_MAX_TOKENS = 2048;
export const TEXT_NODE_CONTENT_LIMIT = 100000;
export const TEXT_IMAGE_LIMIT = 16;
const claudeText = {kind:'text',temperatureMax:1,tokenParameter:'max_tokens'};
export const TOAPIS_MODELS = {
 'gpt-6.2-sol':{kind:'text',label:'GPT 6.2 Sol',temperatureMax:2,tokenParameter:'max_completion_tokens'},
 'claude-haiku-5-5':{...claudeText,label:'Claude Haiku 5.5'},
 'claude-opus-5-5':{...claudeText,label:'Claude Opus 5.5'},
 'gpt-image-2.6-sunburst':{...gptImage,label:'GPT Image 2.6 Sunburst'},
 'gemini-nano-banana-3':{...bananaImage,label:'Gemini Nano Banana 3',resolutions:[1024,2048,4096,8192]},
 'gpt-image-2.6-flare':{...gptImage,label:'GPT Image 2.6 Flare'},
 'doubao-seedream-5-5':{kind:'image',label:'豆包 Seedream 5.5',ratios:seedreamRatios,resolutions:[1024,1536,2048,3072],defaultResolution:2048,references:10,imageField:'image_urls'},
 'midjourney':{kind:'image',label:'Midjourney',ratios:standardRatios,resolutions:[],references:16,imageField:'image_urls',promptLimit:1024},
 'gemini-nano-banana-2.1':{...bananaImage,label:'Gemini Nano Banana 2.1'},
 'seedance-2-5-flash':{...video,label:'Seedance 2.5 Flash',minSeconds:4,maxSeconds:30,adaptiveFrames:true},
 'magi-2':{...video,label:'MAGI-2',minSeconds:4,maxSeconds:30,ratios:videoRatios,resolutions:['1080p']},
 'seedance-2-mini':{...video,label:'Seedance 2 Mini',minSeconds:4,maxSeconds:15,references:9,videoReferences:3,audioReferences:3},
 'muse-video-2':{...video,label:'Muse Video 2',minSeconds:4,maxSeconds:30,ratios:[...videoRatios,'3:2','2:3'],resolutions:['720p'],references:20},
 'happywan':{...video,label:'HappyWan',minSeconds:2,maxSeconds:45,resolutions:['480p','720p','1080p'],references:50,videoReferences:10,audioReferences:10,defaultResolution:'1080p'}
};
export function toapisModel(id,kind) {
 const model=typeof id==='string'&&Object.hasOwn(TOAPIS_MODELS,id)?TOAPIS_MODELS[id]:null;
 return model?.kind===kind?model:null;
}
export function toapisModels(kind) {
 return Object.keys(TOAPIS_MODELS).filter(id=>toapisModel(id,kind));
}
export const imageResolutionValue = value => `${Number(value)/1024}K`;
export function applyModel(settings,kind,provider,id) {
 const model=provider==='toapis'?toapisModel(id,kind):null;
 if(kind==='text')return {
  textModel:id,
  textTemperature:settings.textTemperature>model?.temperatureMax?null:settings.textTemperature??null
 };
 if(kind==='video'){
  const spec=model||jituVideoModel(id);
  return {
   videoProvider:provider,videoModel:id,
   videoRatio:spec?.ratios.includes(settings.videoRatio)?settings.videoRatio:'16:9',
   videoSeconds:!model&&Number(settings.videoSeconds)===0?0:Math.max(spec?.minSeconds??4,Math.min(spec?.maxSeconds??10,Number(settings.videoSeconds)||4)),
   videoResolution:model?.resolutions.includes(settings.videoResolution)?settings.videoResolution:model?.defaultResolution||model?.resolutions.at(-1)||'720p',
   videoInputMode:model?settings.videoInputMode||'reference':'reference'
  };
 }
 return {
  imageProvider:provider,model:id,
  ratio:(model?.ratios||[...standardRatios,'custom']).includes(settings.ratio)?settings.ratio:'1:1',
  resolution:model?(model.resolutions.includes(Number(settings.resolution))?Number(settings.resolution):model.defaultResolution||model.resolutions[0]||1024):([1024,2048,4096].includes(Number(settings.resolution))?Number(settings.resolution):1024),
  count:model?1:Number(settings.count)||1,
  ...(model&&settings.mode==='mask'?{mode:'edit'}:{})
 };
}
