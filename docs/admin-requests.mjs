import {request} from './transport.mjs';

const $=id=>document.getElementById(id);
const key='yazykovy.feedback.ids';
const limit=5;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});

function savedIds(){
 try{
  const ids=JSON.parse(sessionStorage.getItem(key));
  if(Array.isArray(ids))return [...new Set(ids.filter(v=>typeof v==='string'&&uuid.test(v)))].slice(0,limit);
 }catch{}
 return [];
}
function currentContext(){
 const hash=location.hash;
 return hash!=='#family-new'&&/^#(?:[1-9]\d{0,9}|visibility|family-[a-z0-9][a-z0-9_-]{0,299})$/.test(hash)?hash:'';
}
function receipt(id,data){
 if(data?.id!==id||!Number.isFinite(Date.parse(data.createdAt))||
   (data.receivedAt!==null&&!Number.isFinite(Date.parse(data.receivedAt)))){
  throw Error('Не удалось получить статус заявки. Повторите попытку.');
 }
 return {createdAt:data.createdAt,receivedAt:data.receivedAt};
}

export function setupRequests(getPassword,message){
 const panel=$('requestPanel'),field=$('requestText'),submit=$('requestSubmit');
 const attach=$('requestAttach'),notice=$('requestNotice'),check=$('requestCheck');
 const refresh=$('refreshRequests'),list=$('requestList');
 const records=new Map();
 let context='',ids=savedIds(),attempt=null,sending=false,checking=false;

 function update(){
  $('requestCount').textContent=field.value.length+' / '+field.maxLength;
  field.disabled=attach.disabled=sending;
  submit.disabled=sending||!field.value.trim()||field.value.length>field.maxLength;
  submit.textContent=sending?'Отправляем…':'Отправить заявку';
  refresh.disabled=checking||sending;
  refresh.textContent=checking?'Проверяем…':'Проверить статус';
 }
 function history(){
  $('requestHistory').hidden=!ids.length;
  list.replaceChildren(...ids.map(id=>{
   const item=document.createElement('li'),label=document.createElement('span'),state=document.createElement('span');
   const data=records.get(id);
   label.textContent='№ '+id.slice(0,6)+(data?' · '+date.format(new Date(data.createdAt)):'');
   state.textContent=data?(data.receivedAt?'Получено в чате':'В очереди'):(checking?'Проверяем…':'Нет данных');
   if(data?.receivedAt){
    state.className='received';
    state.title='Получено '+date.format(new Date(data.receivedAt));
   }
   item.append(label,state);
   return item;
  }));
 }
 async function checkStatus(){
  if(!getPassword()||!ids.length||checking||sending)return;
  checking=true;check.textContent='';update();history();
  const results=await Promise.allSettled(ids.map(async id=>{
   const data=await request('feedback-status',{password:getPassword(),id});
   if(getPassword()&&ids.includes(id))records.set(id,receipt(id,data));
  }));
  checking=false;
  if(!getPassword())return;
  const failed=results.find(r=>r.status==='rejected');
  check.classList.toggle('error',!!failed);
  check.textContent=failed?'Статус обновлён не для всех заявок. '+message(failed.reason):'Статус проверен.';
  history();update();
 }
 $('openRequests').onclick=()=>{
  if(!getPassword()||panel.open)return;
  const hash=currentContext();
  if(context!==hash)attach.checked=false;
  context=hash;
  $('requestContext').hidden=!hash;
  $('requestContextLabel').textContent='Приложить ссылку на '+(hash==='#visibility'?'настройки':hash.startsWith('#family-')?'ветвь':'карточку');
  check.textContent='';
  if(!field.value)notice.textContent='';
  update();history();
  panel.showModal();
  panel.scrollTop=0;
  if(matchMedia('(pointer:fine)').matches&&!sending)field.focus({preventScroll:true});
  checkStatus();
 };
 $('closeRequests').onclick=()=>panel.close();
 refresh.onclick=checkStatus;
 field.oninput=attach.onchange=()=>{notice.textContent='';update()};
 $('requestForm').onsubmit=async event=>{
  event.preventDefault();
  const text=field.value.trim(),link=attach.checked&&currentContext()===context?context:'';
  if(!getPassword()||sending||!text||field.value.length>field.maxLength)return;
  sending=true;notice.textContent='';update();
  try{
   // Повтор после обрыва связи должен вернуть прежнюю квитанцию.
   if(attempt?.text!==text||attempt.context!==link)attempt={id:crypto.randomUUID(),text,context:link};
   const {id}=attempt;
   const data=await request('feedback',{password:getPassword(),...attempt});
   if(!getPassword())return;
   records.set(id,receipt(id,data));
   ids=[id,...ids.filter(v=>v!==id)].slice(0,limit);
   for(const v of records.keys())if(!ids.includes(v))records.delete(v);
   try{sessionStorage.setItem(key,JSON.stringify(ids))}catch{}
   attempt=null;field.value='';attach.checked=false;
   notice.className='success';
   notice.textContent=data.receivedAt?'Заявка уже получена в чате.':'Заявка принята в очередь.';
   check.textContent='';history();
  }catch(err){
   if(getPassword()){notice.className='error';notice.textContent=message(err)}
  }finally{sending=false;update()}
 };
 return {
  dirty:()=>!!field.value.trim(),
  clear(){
   panel.close();attempt=null;field.value='';attach.checked=false;
   records.clear();ids=[];list.replaceChildren();notice.textContent=check.textContent='';
  }
 };
}
