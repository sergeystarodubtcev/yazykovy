export const endpoint='https://yazykovy-archive.afloatgeranium256.chatgpt.site/api/';
let sha;
export async function fetchArchive(){
 const r=await fetch(endpoint+'archive',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(7500)});
 if(!r.ok)throw Error('Семейный архив временно недоступен');
 return (await r.json()).archive;
}
export function authorization(credential){
 return typeof credential==='string'?{password:credential}:{session:credential?.session};
}
export async function request(action,data){
 if(data.password?.session){
  const {password,...rest}=data;
  data={...rest,...authorization(password)};
 }
 if(!/^[a-z][a-z-]*$/.test(action))throw Error('Неизвестный запрос к архиву.');
 let r;
 try{
  r=await fetch(endpoint+action,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'omit',redirect:'error',body:JSON.stringify(data),signal:AbortSignal.timeout(35000)});
 }catch{throw Error('Проверьте интернет и повторите попытку.')}
 if(!r.ok&&r.status===401&&data.session){
  const err=Error('Сеанс завершён. Войдите в редактор заново.');
  err.expired=true;
  throw err;
 }
 if(!r.ok&&action.startsWith('feedback')){
  const details=await r.json().catch(()=>({}));
  if(details?.error==='sensitive')throw Error('Уберите пароль или код доступа из текста.');
  if(r.status===409&&['feedback-grant','feedback-revoke'].includes(action))throw Error('Заявка уже выполнена или её текст не сохранился. Обновите историю.');
  if(action.startsWith('feedback-cloud-')){
   if(r.status===403)throw Error('Код недействителен. В админке можно получить новый код для этой заявки.');
   if(r.status===409)throw Error('Сначала получите заявку. Отправленный ранее отчёт нельзя заменить.');
  }
  const message={
   401:'Пароль изменился или не подходит. Войдите в редактор заново.',
   403:'Нет доступа к заявкам.',
   404:'Сервер не нашёл эту квитанцию.',
   409:'Этот номер уже занят. Измените текст и отправьте ещё раз.',
   413:'Сократите текст заявки до 3 000 символов.',
   422:'Проверьте текст заявки и ссылку на раздел.',
   429:'Слишком много попыток входа. Повторите через пять минут.',
   507:'Очередь заполнена. Попросите забрать заявки в чате.'
  }[r.status];
  throw Error(message||'Очередь временно недоступна. Повторите попытку позже.');
 }
 if(!r.ok)throw Error(({401:'Неверный пароль.',403:'Нет доступа к редактору.',409:'Архив успел измениться. Обновите страницу и внесите правки ещё раз.',413:'Файл слишком большой.',422:'Проверьте заполненные поля и родственные связи.',429:'Слишком много попыток. Попробуйте через пять минут.'})[r.status]||'Архив временно недоступен. Повторите попытку позже.');
 try{return await r.json()}
 catch{throw Error('Сервер вернул неполный ответ. Повторите попытку.')}
}
export async function openArchive(password){
 const result=await request('login',{...authorization(password),remember:typeof password==='string'});
 sha=result.sha;
 const credential=result.session?{session:result.session,expiresAt:result.expiresAt}:password;
 return {archive:result.archive,credential};
}
export async function publish(archive,password){
 if(!sha)throw Error('Сначала войдите в редактор.');
 const result=await request('save',{sha,archive,password});
 sha=result.sha;
}

// Идентификатор совпадает с возвращаемым сервером. В новый архив попадёт
// только ссылка на снимок. Исходная база и её служебные поля остаются локально.
async function imageId(bytes){
 const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
function base64(bytes){
 if(typeof bytes.toBase64==='function')return bytes.toBase64();
 let raw='';
 for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return btoa(raw);
}
function batches(pending,auth){
 // Считаем размер запроса после base64, включая JSON и пароль в UTF-8.
 const empty=new TextEncoder().encode(JSON.stringify({...auth,images:[]})).byteLength;
 const overhead=JSON.stringify({data:''}).length;
 let size=empty,group=[];
 const result=[];
 for(const [id,bytes] of pending){
  const cost=overhead+4*Math.ceil(bytes.length/3);
  if(empty+cost>6_000_000)throw Error('Один из архивных снимков слишком велик для загрузки.');
  if(group.length===12||size+cost+1>6_000_000){
   result.push(group);group=[];size=empty;
  }
  size+=cost+(group.length?1:0);
  group.push({id,bytes});
 }
 if(group.length)result.push(group);
 return result;
}

// Each edited group wins only within that group. A correction to one source
// should not freeze an unrelated marriage or a newly added life event.
function reconcileGroups(before,after){
 const originals=new Map(before.base.map(p=>[p.i,p.extra||{}]));
 for(const p of after.base){
  const patch=after.edits[p.i];
  if(!patch||!Object.hasOwn(patch,'extra'))continue;
  const previous=originals.get(p.i)||{},current=p.extra||{},edited=patch.extra||{};
  const merged={...edited};
  for(const name of new Set([...Object.keys(previous),...Object.keys(current)])){
   const oldLines=previous[name]||[],lines=current[name]||[],custom=edited[name]||[];
   if(JSON.stringify(oldLines)===JSON.stringify(custom)){
    if(lines.length)merged[name]=lines;else delete merged[name];
   }else if(custom.length&&oldLines.every(s=>lines.includes(s))){
    const additions=lines.filter(s=>!oldLines.includes(s)&&!custom.includes(s));
    if(additions.length)merged[name]=[...custom,...additions];
   }
  }
  patch.extra=Object.keys(merged).length?merged:null;
 }
}

export async function importAtdbBytes(archive,bytes,{auth,progress=()=>{},checkOnly=false}={}){
 const [{readAtdb,readPictures},{mergeImport,referencedPhotos}]=await Promise.all([import('./atdb.mjs'),import('./family.mjs')]);
 progress('Читаем родословную…');
 const rows=await readAtdb(bytes);
 const byId=new Map(rows.map(p=>[p.i,p]));
 const known=referencedPhotos({...archive,base:[...archive.base,...Object.values(archive.edits||{})]});
 const pending=new Map();
 progress('Сверяем архивные снимки…');
 for(const picture of await readPictures(bytes)){
  const people=picture.people.map(i=>byId.get(i)).filter(Boolean);
  if(!people.length)continue;
  const id=await imageId(picture.bytes);
  for(const person of people){
   const gallery=person.gallery??=[];
   if(!gallery.some(x=>x.id===id))gallery.push({id,caption:picture.label,imported:true});
  }
  if(!known.has(id))pending.set(id,picture.bytes);
 }

 // Проверяем всю новую структуру, включая привязку фотографий, до первого POST.
 progress('Проверяем связи и изменения…');
 const result=mergeImport(archive,rows);
 if(result.retained>Math.max(20,archive.base.length*.1))
  throw Error('В файле слишком много пропусков. Проверьте, что выбрана полная база Языковых.');
 reconcileGroups(archive,result.archive);
 result.archive.schema=2;
 if(!checkOnly&&pending.size){
  if(!auth?.password&&!auth?.key)throw Error('Сначала войдите в редактор.');
  const login=auth.key?{key:auth.key}:{password:auth.password};
  let uploaded=0;
  for(const group of batches(pending,login)){
   progress('Загружаем снимки. Готово '+uploaded+' из '+pending.size+'…');
   const images=group.map(x=>({data:base64(x.bytes)}));
   const response=await request('photos',{...login,images});
   if(!Array.isArray(response?.ids)||response.ids.length!==group.length||
      !group.every(({id},index)=>id===response.ids[index]))
    throw Error('Не удалось подтвердить загрузку снимков. Повторите импорт.');
   uploaded+=group.length;
  }
  progress('Загружено снимков — '+uploaded+'.');
 }
 return {...result,rows:rows.length};
}

export async function importAtdb(archive,file,password,progress){
 if(!file||!(/\.atdb$/i.test(file.name)))throw Error('Выберите файл с расширением .atdb.');
 if(file.size>256*1024*1024)throw Error('Выберите файл .atdb размером до 256 МБ.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const {rows,...result}=await importAtdbBytes(archive,bytes,{auth:{password},progress});
 return result;
}
