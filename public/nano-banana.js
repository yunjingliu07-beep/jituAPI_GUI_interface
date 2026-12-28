import {nanoBananaOptions,nanoBananaResolutions} from './providers.js';

const labels={bananaTask:'任务模式',bananaBackground:'背景',bananaFormat:'文件格式',bananaGrounding:'搜索增强',bananaThinking:'思考强度',bananaMediaResolution:'参考图解析精细度'};

export function mountNanoBananaOptions(container,settings,onChange){
 const fields=document.createElement('div');fields.className='nano-banana-fields';
 for(const [key,options] of Object.entries(nanoBananaOptions(settings))){
  const field=document.createElement('label'),select=document.createElement('select');
  select.name=key;
  field.append(labels[key],select);
  for(const [value,label] of Object.entries(options))select.add(new Option(label,value));
  if(Object.hasOwn(options,settings[key]))select.value=settings[key];
  select.addEventListener('change',()=>{
   const next={...settings,[key]:select.value},updates={[key]:select.value};
   const available=nanoBananaOptions(next);
   for(const setting of Object.keys(labels)){
    if(setting!=='bananaTask'&&next[setting]!=null&&!Object.hasOwn(available[setting]||{},next[setting]))updates[setting]=null;
   }
   if(!nanoBananaResolutions(next.bananaTask).includes(Number(next.resolution)))updates.resolution=nanoBananaResolutions(next.bananaTask)[0];
   onChange(updates,key);
  });
  fields.append(field);
 }
 container.replaceChildren(fields);
}
