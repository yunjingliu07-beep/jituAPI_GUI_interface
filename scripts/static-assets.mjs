import {readFile} from 'node:fs/promises';

const filesByType = {
 'text/html; charset=utf-8': ['index.html','workspaces.html'],
 'text/css; charset=utf-8': ['style.css','workspaces.css','canvas.css','graph-nav.css','media-tools.css'],
 'application/javascript; charset=utf-8': ['app.js','parameters.js','providers.js','jitu-video.js','magi-video.js','nano-banana.js','graph.js','prompt-editor.js','graph-nav.js','node-assistant.js','media-tools.js','canvas.js','activity.js'],
 'image/svg+xml': ['brand-mark.svg'],
 'image/png': ['cathead.png','cathead+logo.png','site-icon.png'],
 'image/x-icon': ['favicon.ico']
};

export async function loadStaticAssets(directory,{embedBinary=false}={}) {
 const entries=await Promise.all(Object.entries(filesByType).flatMap(([type,names])=>names.map(async name=>{
  const binary=type==='image/png'||type==='image/x-icon';
  const content=await readFile(new URL(name,directory),binary?(embedBinary?'base64':undefined):'utf8');
  return ['/'+name,{type,content,...(binary&&embedBinary?{encoding:'base64'}:{})}];
 })));
 const assets=Object.fromEntries(entries);
 assets['/favicon.svg']=assets['/brand-mark.svg'];
 assets['/favicon.png']=assets['/site-icon.png'];
 return assets;
}
