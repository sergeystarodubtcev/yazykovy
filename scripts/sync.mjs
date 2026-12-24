import {readFile, readdir, stat, writeFile, mkdir, rename, access} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {mergeImport} from '../docs/family.mjs';
import {readAtdb} from '../docs/atdb.mjs';
import {load,save} from './repository.mjs';

const folder=resolve(process.argv[2]||'..');
const stateDir=join(process.env.LOCALAPPDATA||process.env.HOME,'Yazykovy',createHash('sha256').update(folder.toLowerCase()).digest('hex').slice(0,12));
const dry=process.argv.includes('--check');
const exists=path=>access(path).then(()=>true,()=>false);
await mkdir(stateDir,{recursive:true});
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
 if(!dry&&last.target==='archive-v1'&&last.file===file&&last.size===size&&last.mtimeMs===mtimeMs)return;
 if(Date.now()-mtimeMs<15000||await exists(path+'-journal')||await exists(path+'-wal'))throw Error('Файл ещё записывается. Повторим после закрытия «Древа».');
 if(mtimeMs<last.mtimeMs&&!dry)throw Error('Файл старше последней обработанной базы.');
 if(size>100*1024*1024)throw Error('Файл больше 100 МБ. Проверьте его вручную.');
 const bytes=await readFile(path);
 const after=await stat(path);
 if(after.size!==size||after.mtimeMs!==mtimeMs||await exists(path+'-journal')||await exists(path+'-wal'))throw Error('Дождитесь окончания записи.');
 const digest=createHash('sha256').update(bytes).digest('hex');
 const rows=await readAtdb(bytes);
 const current=await load();
 const result=mergeImport(current.archive,rows);
 const {archive,added,updated,retained}=result;
 if(retained>Math.max(20,current.archive.base.length*.1))throw Error('Слишком много отсутствующих записей. Проверьте файл через админку.');
 const info={target:'archive-v1',file,size,mtimeMs,digest,rows:rows.length,added,updated,retained,sha:current.sha,at:new Date().toISOString()};
 if(!dry&&(added||updated)){
  const response=await save(archive,current.sha);
  info.sha=response.sha;
 }
 if(!dry){
  await writeFile(stateFile+'.tmp',JSON.stringify(info,null,2));
  await rename(stateFile+'.tmp',stateFile);
 }
 console.log(JSON.stringify(info));
 return added||updated?'В архиве есть изменения.':'Архив актуален.';
}
try{
 const message=await run();
 if(!dry&&message)await writeFile(join(stateDir,'status.txt'),new Date().toLocaleString('ru-RU')+' '+message);
}catch(e){
 console.error(e.message);
 if(!dry)await writeFile(join(stateDir,'status.txt'),new Date().toLocaleString('ru-RU')+' '+e.message);
 process.exitCode=1;
}
