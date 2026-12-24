export const local=location.hostname==='127.0.0.1'&&location.port!==''&&document.querySelector('meta[name=local-editor]')!==null;
const api='https://api.github.com/repos/sergeystarodubtcev/yazykovy/contents/docs/archive.json';
let sha='';
let key='';
if(local){
 if(location.hash.startsWith('#key=')){
  sessionStorage.setItem('editorKey',location.hash.slice(5));
  history.replaceState(null,'',location.pathname);
 }
 key=sessionStorage.getItem('editorKey')||'';
}
function headers(token){
 if(local)return {'X-Editor':key};
 return token?{Authorization:'Bearer '+token.trim()}:{};
}
async function request(method,token,body){
 let r;
 try{
  r=await fetch(local?'/api/archive':api,{
   method,cache:'no-store',credentials:'omit',redirect:'error',
   headers:{...headers(token),...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined
  });
 }catch{throw Error('Нет ответа от GitHub. Проверьте подключение и повторите попытку.')}
 if(r.ok)return r.json();
 if(r.status===409||r.status===422)throw Error('Архив изменился. Обновите страницу перед новой правкой.');
 if(local)throw Error((await r.json()).error||'Откройте «Управление деревом» из папки ещё раз.');
 if([401,403,404].includes(r.status))throw Error('GitHub не дал доступ. Проверьте срок действия токена, права и лимит запросов.');
 throw Error('Ошибка GitHub ('+r.status+'). Правки не опубликованы.');
}
function bytes64(s){
 const b=new TextEncoder().encode(s);let raw='';
 for(let i=0;i<b.length;i+=16000)raw+=String.fromCharCode(...b.subarray(i,i+16000));
 return btoa(raw);
}
export async function openArchive(token=''){
 const r=await request('GET',token);
 const value=local?r.archive:JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(r.content),s=>s.charCodeAt(0))));
 sha=r.sha;
 return value;
}
export async function publish(next,token=''){
 if(!sha)throw Error('Сначала загрузите архив.');
 if(!local&&!token.trim())throw Error('Для публикации нужен доступ GitHub к репозиторию.');
 const data=local?{sha,archive:next}:{message:'Правка родословной в редакторе',sha,branch:'main',content:bytes64(JSON.stringify(next)+'\n')};
 const r=await request('PUT',token,data);
 sha=local?r.sha:r.content.sha;
}
