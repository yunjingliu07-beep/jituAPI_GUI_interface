export const PROVIDER_NAMES = {jitu:'即图',toapis:'ToAPIs'};
export const JITU_IMAGE_MODELS = ['gpt-image-2.5-flare','gpt-image-2.6','gpt-image-2.6-flare','gpt-image-2.6-sunburst','gpt-image-1k-2k-4k-th','gpt-image-2.5-sunburst','gpt-image-2','gpt-image-2.5'];
const jituVideoRatios = ['16:9','9:16'];
const museVideo = {minSeconds:4,maxSeconds:10,ratios:jituVideoRatios,rate:3};
const jituVideoSpecs = {
 'muse-video':{...museVideo,label:'Muse Video'},
 'muse-video-cdn':{...museVideo,label:'Muse Video CDN',rate:4},
 'muse2.0':{label:'Muse 2.0',minSeconds:1,maxSeconds:30,ratios:[...jituVideoRatios,'4:3','3:4','1:1','3:2','2:3'],rate:3,promptLimit:4000}
};
export const JITU_VIDEO_MODELS = Object.keys(jituVideoSpecs);
export const jituVideoModel = id => typeof id==='string'&&Object.hasOwn(jituVideoSpecs,id)?jituVideoSpecs[id]:null;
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
   videoRatio:(spec?.ratios||jituVideoRatios).includes(settings.videoRatio)?settings.videoRatio:'16:9',
   videoSeconds:Math.max(spec?.minSeconds??4,Math.min(spec?.maxSeconds??10,Number(settings.videoSeconds)||4)),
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
