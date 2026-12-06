const limit=10000;
const isBlock=node=>['DIV','P'].includes(node.nodeName);

function contents(root,keepLastBreak=false){
 let value='';
 const mentions=[];
 function walk(parent){
  let previous=null;
  for(const node of parent.childNodes){
   if(previous&&(isBlock(node)||isBlock(previous)))value+='\n';
   if(node.nodeType===Node.TEXT_NODE)value+=node.data;
   else if(node instanceof HTMLElement&&node.classList.contains('graph-inline-reference')){
    const {key,name}=node.dataset;
    mentions.push({key,name,start:value.length});value+=name;
   }else if(node.nodeName==='BR'){
    if(node.nextSibling||keepLastBreak)value+='\n';
   }else walk(node);
   previous=node;
  }
 }
 walk(root);
 return {value,mentions};
}

function referenceRanges(value,mentions){
 const ranges=[];
 for(const mention of mentions){
  if(Number.isInteger(mention.start)&&value.startsWith(mention.name,mention.start)){
   ranges.push(mention);
  }else if(mention.start==null){
   for(let start=value.indexOf(mention.name);start!==-1;start=value.indexOf(mention.name,start+mention.name.length)){
    ranges.push({...mention,start});
   }
  }
 }
 return ranges.sort((a,b)=>a.start-b.start).filter((range,index,all)=>index===0||range.start>=all[index-1].start+all[index-1].name.length);
}

export function mountPrompt(input,{value,mentions,placeholder,resolveImage,onChange}){
 input.contentEditable='true';
 input.setAttribute('role','textbox');input.setAttribute('aria-multiline','true');
 input.setAttribute('aria-placeholder',placeholder);input.dataset.placeholder=placeholder;
 input.setAttribute('aria-label','提示词');
 let lastSelection={start:value.length,end:value.length};
 function offset(container,position){
  const range=document.createRange();range.selectNodeContents(input);range.setEnd(container,position);
  return contents(range.cloneContents(),true).value.length;
 }
 function selection(){
  const current=window.getSelection();
  if(current.rangeCount){
   const range=current.getRangeAt(0);
   if(input.contains(range.startContainer)&&input.contains(range.endContainer)){
    const length=contents(input).value.length;
    lastSelection={start:Math.min(length,offset(range.startContainer,range.startOffset)),end:Math.min(length,offset(range.endContainer,range.endOffset))};
   }
  }
  return lastSelection;
 }
 function token(ref){
  const tag=document.createElement('span');
  tag.className='graph-inline-reference';tag.contentEditable='false';tag.dataset.key=ref.key;tag.dataset.name=ref.name;
  const thumb=document.createElement('img');thumb.alt='参考图 '+ref.name;thumb.draggable=false;
  tag.title=ref.name;tag.append(thumb);return tag;
 }
 function refreshImages(){
  for(const item of input.querySelectorAll('.graph-inline-reference')){
   const url=resolveImage(item.dataset.key),img=item.firstElementChild;
   if(url&&img.getAttribute('src')!==url)img.src=url;
   else if(!url)img.removeAttribute('src');
  }
 }
 function render(text,ranges,caret){
  const fragment=document.createDocumentFragment();
  const pieces=[];
  let start=0;
  function addText(end){
   const node=document.createTextNode(text.slice(start,end));
   if(node.length||!pieces.length){fragment.append(node);pieces.push({node,start,end});}
   start=end;
  }
  for(const ref of referenceRanges(text,ranges)){
   addText(ref.start);
   const node=token(ref),end=start+ref.name.length;
   fragment.append(node);pieces.push({node,start,end});start=end;
  }
  addText(text.length);
  input.replaceChildren(fragment);input.dataset.empty=String(!text);refreshImages();
  if(caret==null)return;
  input.focus({preventScroll:true});
  const range=document.createRange();
  const position=pieces.find(piece=>caret<=piece.end)||pieces.at(-1);
  if(position.node.nodeType===Node.TEXT_NODE)range.setStart(position.node,Math.max(0,caret-position.start));
  else if(caret<=position.start)range.setStartBefore(position.node);
  else range.setStartAfter(position.node);
  range.collapse(true);
  window.getSelection().removeAllRanges();window.getSelection().addRange(range);
  lastSelection={start:caret,end:caret};
 }
 function replace(start,end,text,ref){
  const previous=contents(input);
  const shift=text.length-(end-start);
  if(previous.value.length+shift>limit)return false;
  const surviving=previous.mentions.flatMap(mention=>{
   if(mention.start>=end)return [{...mention,start:mention.start+shift}];
   return mention.start+mention.name.length<=start?[mention]:[];
  });
  if(ref)surviving.push({...ref,start});
  render(previous.value.slice(0,start)+text+previous.value.slice(end),surviving,start+text.length);
  return true;
 }
 function insertText(text){
  const range=selection();
  const available=limit-(contents(input).value.length-(range.end-range.start));
  const value=text.slice(0,available);
  if(!value)return;
  // Let the browser keep plain typing, line breaks and clipboard edits in its undo history.
  if(!document.execCommand('insertText',false,value)&&replace(range.start,range.end,value))onChange();
 }
 input.addEventListener('beforeinput',event=>{
  if(event.isComposing)return;
  if(event.inputType==='insertParagraph'||event.inputType==='insertLineBreak'){
   event.preventDefault();
   const range=selection();
   if(contents(input).value.length-range.end+range.start>=limit)return;
   if(!document.execCommand('insertLineBreak')&&replace(range.start,range.end,'\n'))onChange();
  }else if(typeof event.data==='string'&&event.inputType.startsWith('insert')){
   const range=selection();
   if(contents(input).value.length-range.end+range.start+event.data.length>limit)event.preventDefault();
  }
 });
 input.addEventListener('input',()=>{input.dataset.empty=String(!contents(input).value);});
 input.addEventListener('keydown',event=>{
  if(event.isComposing||event.altKey||event.ctrlKey||event.metaKey||!['Backspace','Delete'].includes(event.key))return;
  const range=selection();
  if(range.start!==range.end)return;
  const ref=contents(input).mentions.find(item=>event.key==='Backspace'?item.start+item.name.length===range.start:item.start===range.start);
  if(ref){event.preventDefault();if(replace(ref.start,ref.start+ref.name.length,''))onChange();}
 });
 input.addEventListener('paste',event=>{
  event.preventDefault();insertText(event.clipboardData.getData('text/plain'));
 });
 input.addEventListener('drop',event=>event.preventDefault());
 for(const type of ['copy','cut'])input.addEventListener(type,event=>{
  const range=selection();if(range.start===range.end)return;
  event.preventDefault();event.clipboardData.setData('text/plain',contents(input).value.slice(range.start,range.end));
  if(type==='cut'&&replace(range.start,range.end,''))onChange();
 });
 render(value,mentions);
 return {
  read:()=>contents(input),selection,replace,refreshImages,maxLength:limit,
  removeReference(key,name){
   const {value,mentions}=contents(input);
   const matching=mentions.filter(ref=>ref.key===key&&ref.name===name).reverse();
   let text=value;
   const surviving=mentions.filter(ref=>ref.key!==key||ref.name!==name);
   for(const ref of matching){
    text=text.slice(0,ref.start)+text.slice(ref.start+name.length);
    for(const current of surviving)if(current.start>ref.start)current.start-=name.length;
   }
   render(text,surviving,Math.min(selection().start,text.length));
  }
 };
}
