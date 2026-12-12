import {mkdir,copyFile} from 'node:fs/promises';
const out=new URL('./dist/',import.meta.url);
await mkdir(out,{recursive:true});
for(const f of ['index.html','reader.css','reader.js','../core.js','../timesheet-core.js','../viewer-crypto.js']){
  await copyFile(new URL(f,import.meta.url),new URL(f.split('/').pop(),out));
}
