import {readFile, readdir, stat, writeFile, mkdir, rename, access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {load,save,importDatabase} from './repository.mjs';

const folder=resolve(process.argv.slice(2).find(arg=>arg!=='--check')||'..');
const stateDir=join(process.env.LOCALAPPDATA||process.env.HOME,'Yazykovy',createHash('sha256').update(folder.toLowerCase()).digest('hex').slice(0,12));
const dry=process.argv.includes('--check');
const exists=path=>access(path).then(()=>true,()=>false);
if(!dry)await mkdir(stateDir,{recursive:true});
const stateFile=join(stateDir,'last.json');
async function run(){
 const list=[];
 for(const item of await readdir(folder,{withFileTypes:true})){
  if(!item.isFile()||!item.name.toLowerCase().endsWith('.atdb')||item.name.startsWith('~'))continue;
  const path=join(folder,item.name);
  const {size,mtimeMs}=await stat(path);
  list.push({file:item.name,path,size,mtimeMs});
 }
 const newest=list.sort((a,b)=>b.mtimeMs-a.mtimeMs)[0];
 if(!newest)throw Error('Файл .atdb не найден.');
 const {path,size,mtimeMs,file}=newest;
 const last=(await exists(stateFile))?JSON.parse(await readFile(stateFile,'utf8')):{};
 if(!dry&&last.target==='archive-v2'&&last.file===file&&last.size===size&&last.mtimeMs===mtimeMs)return;
 if(Date.now()-mtimeMs<15000||await exists(path+'-journal')||await exists(path+'-wal'))throw Error('Файл ещё записывается. Повторим после закрытия «Древа».');
 if(mtimeMs<last.mtimeMs&&!dry)throw Error('Файл старше последней обработанной базы.');
 if(size>100*1024*1024)throw Error('Файл больше 100 МБ. Проверьте его вручную.');
 const bytes=await readFile(path);
 const after=await stat(path);
 if(after.size!==size||after.mtimeMs!==mtimeMs||await exists(path+'-journal')||await exists(path+'-wal'))throw Error('Дождитесь окончания записи.');
 const digest=createHash('sha256').update(bytes).digest('hex');
 const current=await load();
 const {archive,rows,added,updated,retained}=await importDatabase(current.archive,bytes,dry);
 const info={target:'archive-v2',file,size,mtimeMs,digest,rows,added,updated,retained,sha:current.sha,at:new Date().toISOString()};
 const changed=added||updated||current.archive.schema!==2;
 if(!dry&&changed){
  const response=await save(archive,current.sha);
  info.sha=response.sha;
 }
 if(!dry){
  await writeFile(stateFile+'.tmp',JSON.stringify(info,null,2));
  await rename(stateFile+'.tmp',stateFile);
 }
 console.log(JSON.stringify({target:info.target,rows,added,updated,retained,checkOnly:dry}));
 return changed?'В архиве есть изменения.':'Архив актуален.';
}
try{
 const message=await run();
 if(!dry&&message)await writeFile(join(stateDir,'status.txt'),new Date().toLocaleString('ru-RU')+' '+message);
}catch(e){
 console.error(e.message);
 if(!dry)await writeFile(join(stateDir,'status.txt'),new Date().toLocaleString('ru-RU')+' '+e.message);
 process.exitCode=1;
}
