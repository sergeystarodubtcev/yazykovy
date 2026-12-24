export const endpoint='https://yazykovy-archive.afloatgeranium256.chatgpt.site/api/';
let sha;
export async function fetchArchive(){
 const r=await fetch(endpoint+'archive',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(7500)});
 if(!r.ok)throw Error('Семейный архив временно недоступен');
 return (await r.json()).archive;
}
async function request(action,data){
 let r;
 try{
  r=await fetch(endpoint+action,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'omit',redirect:'error',body:JSON.stringify(data),signal:AbortSignal.timeout(35000)});
 }catch{throw Error('Проверьте интернет и повторите попытку.')}
 if(!r.ok)throw Error(({401:'Неверный пароль.',403:'Нет доступа к редактору.',409:'Архив успел измениться. Обновите страницу и внесите правки ещё раз.',413:'Файл слишком большой.',422:'Проверьте заполненные поля и родственные связи.',429:'Слишком много попыток. Попробуйте через пять минут.'})[r.status]||'Архив временно недоступен. Повторите попытку позже.');
 return r.json();
}
export async function openArchive(password){
 const result=await request('login',{password});
 sha=result.sha;return result.archive;
}
export async function publish(archive,password){
 if(!sha)throw Error('Сначала войдите в редактор.');
 const result=await request('save',{sha,archive,password});
 sha=result.sha;
}
