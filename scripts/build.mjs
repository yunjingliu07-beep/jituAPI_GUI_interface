import {readFile,mkdir,writeFile,cp,rm} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {loadStaticAssets} from './static-assets.mjs';
const assets=await loadStaticAssets(pathToFileURL(process.cwd()+'/public/'),{embedBinary:true});
const providers=await readFile('public/providers.js','utf8');
const core=(await readFile('worker/core.js','utf8')).replace(/^import .* from '\.\.\/public\/providers\.js';\n/m,'');
await mkdir('worker',{recursive:true});
const bundled=providers+'\n'+core+'\nconst assets='+JSON.stringify(assets)+';\nfor(const asset of Object.values(assets))if(asset.encoding===\"base64\")asset.content=Uint8Array.from(atob(asset.content),c=>c.charCodeAt(0));\nexport default createHandler(assets);\n';
await writeFile('worker/index.js',bundled);
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',bundled);await cp('.openai/hosting.json','dist/.openai/hosting.json');await cp('drizzle','dist/drizzle',{recursive:true});
// Preserve the already-applied Ubuntu migration. Hosted D1 migrations are schema-only.
await cp('drizzle/sites/0006_owner_activity.sql','dist/drizzle/0006_owner_activity.sql');
await rm('dist/drizzle/sites',{recursive:true,force:true});
console.log('Built Worker and embedded assets.');
