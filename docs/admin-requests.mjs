import {request} from './transport.mjs';

const $=id=>document.getElementById(id);
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
const validDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const formatted=value=>validDate(value)?date.format(new Date(value)):'Дата не указана';
const publicRoute=/^#(?:p-\d{1,10}|families|(?:all-)?family-[a-z0-9][a-z0-9_-]{0,299}|starodubtsev|(?:all|index|kirey)(?:-\d{1,10})?|stories|(?:stories|index)-(?:nevzorovy|greznevy))$/;

function node(tag,cls='',text=''){
 const el=document.createElement(tag);
 if(cls)el.className=cls;
 el.textContent=text;
 return el;
}
function addLink(parent,hash,label){
 if(typeof hash!=='string'||!publicRoute.test(hash))return;
 const a=node('a','request-link',(typeof label==='string'&&label.trim()||'Открыть на сайте')+' ↗');
 a.href='./index.html'+hash;
 a.target='_blank';a.rel='noopener noreferrer';
 parent.append(a);
}
function addContext(parent,hash){
 if(typeof hash!=='string')return;
 if(/^#\d{1,10}$/.test(hash))addLink(parent,'#p-'+hash.slice(1),'Карточка в дереве');
 else if(hash.startsWith('#family-'))addLink(parent,hash,'Страница ветви');
 else if(hash==='#visibility')parent.append(node('p','tiny','Раздел «Показ»'));
}
function currentContext(){
 const hash=location.hash;
 return hash!=='#family-new'&&/^#(?:[1-9]\d{0,9}|visibility|family-[a-z0-9][a-z0-9_-]{0,299})$/.test(hash)?hash:'';
}
export function setupRequests(getPassword,message){
 const panel=$('requestPanel'),field=$('requestText'),submit=$('requestSubmit');
 const attach=$('requestAttach'),notice=$('requestNotice'),check=$('requestCheck');
 const inbox=$('requestHistory'),bell=$('requestBell'),badge=$('requestBadge');
 const refresh=$('refreshRequests'),list=$('requestList'),jump=$('firstUnread');
 const pending=new Set(),expanded=new Set(),errors=new Map();
 let context='',attempt=null,sending=false,items=[],loaded=false,version=0;

 function update(){
  $('requestCount').textContent=field.value.length+' / '+field.maxLength;
  field.disabled=attach.disabled=sending;
  submit.disabled=sending||!field.value.trim()||field.value.length>field.maxLength;
  submit.textContent=sending?'Отправляем…':'Отправить заявку';
 }
 function counts(){
  const n=items.filter(v=>v.reply&&!v.reply.readAt).length;
  const failed=!!check.textContent&&!loaded;
  badge.hidden=!n&&!failed;
  badge.textContent=failed?'!':String(n);
  bell.title='Заявки и ответы'+(n?' · Непрочитанных — '+n:failed?' · Не удалось обновить':'');
  bell.setAttribute('aria-label',bell.title);
  $('requestNewCount').textContent=n?'('+n+')':'';
  jump.hidden=!n;
  $('requestTotal').textContent=loaded?'Всего — '+items.length+(n?' · Новых ответов — '+n:''):failed?'':'Загружаем заявки…';
  $('requestEmpty').hidden=!loaded||!!items.length;
 }
 function updateReply(row,item){
  const {id,reply}=item;
  const open=expanded.has(id),unread=!reply.readAt;
  const toggle=row.querySelector('.reply-toggle');
  row.classList.toggle('unread',unread);
  toggle.setAttribute('aria-expanded',String(open));
  toggle.querySelector('.reply-title').textContent=open?'Скрыть ответ':unread?'Открыть новый ответ':'Открыть ответ';
  row.querySelector('.reply-body').hidden=!open;
  row.querySelector('.reply-error').textContent=errors.get(id)||'';
  row.querySelector('.reply-retry').hidden=!unread||!errors.has(id);
  row.querySelector('.reply-read').textContent=reply.readAt?'Прочитано · '+formatted(reply.readAt):pending.has(id)?'Отмечаем прочитанным…':'';
 }
 async function markRead(item){
  const {id,reply}=item;
  if(!getPassword()||reply.readAt||pending.has(id))return;
  const sync=()=>{
   const i=items.findIndex(v=>v.id===id);
   if(i>=0&&list.children[i])updateReply(list.children[i],items[i]);
  };
  pending.add(id);errors.delete(id);sync();
  try{
   const result=await request('feedback-read',{password:getPassword(),ids:[id]});
   if(!getPassword())return;
   if(!validDate(result?.readAt))throw Error('Не удалось подтвердить прочтение.');
   const current=items.find(v=>v.id===id)?.reply;
   if(current?.createdAt===reply.createdAt)current.readAt=result.readAt;
  }catch(err){
   if(getPassword())errors.set(id,message(err));
  }finally{pending.delete(id);sync();counts()}
 }
 function card(item,index){
  const {id,reply}=item;
  const row=node('li','history-card'),meta=node('div','history-meta');
  const status=reply?'Есть ответ':item.receivedAt?'Получено в чате':'В очереди';
  meta.append(node('span','tiny',formatted(item.createdAt)),node('span','history-state'+(item.receivedAt||reply?' received':''),status));
  row.append(meta,node('p','history-text',item.text||'Текст этой заявки не сохранился.'));
  addContext(row,item.context);
  if(item.receivedAt)row.append(node('p','tiny history-received','Получено в чате · '+formatted(item.receivedAt)));
  if(!reply)return row;
  const toggle=node('button','reply-toggle');
  toggle.type='button';
  toggle.setAttribute('aria-controls','requestReply'+index);
  toggle.append(node('span','reply-title'),node('span','tiny',formatted(reply.createdAt)));
  const body=node('div','reply-body');
  body.id='requestReply'+index;
  body.append(node('small','','Ответ ChatGPT'),node('p','history-text',reply.text||'Ответ без текста.'));
  if(Array.isArray(reply.links))for(const link of reply.links)addLink(body,link?.hash,link?.label);
  const retry=node('button','reply-retry','Отметить прочитанным');
  retry.type='button';
  retry.onclick=()=>markRead(item);
  const error=node('p','reply-error error');
  error.setAttribute('role','alert');
  body.append(node('p','reply-read tiny'),error,retry);
  row.append(toggle,body);
  toggle.onclick=()=>{
   if(expanded.has(id))expanded.delete(id);
   else{expanded.add(id);markRead(item)}
   updateReply(row,item);
  };
  updateReply(row,item);
  return row;
 }
 function render(){
  counts();
  if(!inbox.open)return;
  const focus=list.querySelector('.reply-toggle:focus')?.getAttribute('aria-controls');
  list.replaceChildren(...items.map(card));
  if(focus)$(focus)?.previousElementSibling?.focus({preventScroll:true});
 }
 async function loadHistory(){
  if(!getPassword())return;
  const seq=++version;
  refresh.disabled=true;refresh.textContent='Обновляем…';check.textContent='';counts();
  try{
   const data=await request('feedback-history',{password:getPassword()});
   if(seq!==version||!getPassword())return;
   if(!Array.isArray(data?.items)||data.items.some(v=>!v?.id))throw Error('Не удалось загрузить список заявок.');
   // Пока грузилась история, ответ мог быть открыт и отмечен прочитанным.
   const previous=new Map(items.map(v=>[v.id,v.reply]));
   for(const {id,reply} of data.items){
    const old=previous.get(id);
    if(!reply||old?.createdAt!==reply.createdAt){expanded.delete(id);errors.delete(id)}
    else if(old?.readAt&&!reply.readAt)reply.readAt=old.readAt;
   }
   items=data.items.sort((a,b)=>Date.parse(b.reply?.createdAt||b.createdAt)-Date.parse(a.reply?.createdAt||a.createdAt));
   loaded=true;
   render();
  }catch(err){
   if(seq===version&&getPassword()){
    check.textContent=(loaded?'Не удалось обновить историю. ':'Не удалось загрузить заявки. ')+message(err);
    counts();
   }
  }finally{
   if(seq===version){refresh.disabled=false;refresh.textContent='Обновить'}
  }
 }
 function openHistory(){
  if(!getPassword()||inbox.open)return;
  panel.close();
  expanded.clear();
  inbox.showModal();
  render();list.parentElement.scrollTop=0;
  loadHistory();
 }
 bell.onclick=$('showRequestHistory').onclick=openHistory;
 $('closeHistory').onclick=()=>inbox.close();
 refresh.onclick=loadHistory;
 // Returning from another tab updates the badge without invoking Codex.
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&getPassword()&&!refresh.disabled)loadHistory();
 });
 jump.onclick=()=>{
  const b=list.querySelector('.unread .reply-toggle');
  b?.focus({preventScroll:true});b?.scrollIntoView({block:'center'});
 };
 $('openRequests').onclick=$('newRequest').onclick=()=>{
  if(!getPassword()||panel.open)return;
  inbox.close();
  const hash=currentContext();
  if(context!==hash)attach.checked=false;
  context=hash;
  $('requestContext').hidden=!hash;
  $('requestContextLabel').textContent='Приложить ссылку на '+(hash==='#visibility'?'настройки':hash.startsWith('#family-')?'ветвь':'карточку');
  if(!field.value)notice.textContent='';
  update();
  panel.showModal();
  panel.scrollTop=0;
  if(matchMedia('(pointer:fine)').matches&&!sending)field.focus({preventScroll:true});
 };
 $('closeRequests').onclick=()=>panel.close();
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
   if(data?.id!==id||!validDate(data.createdAt))throw Error('Не удалось получить статус заявки. Повторите попытку.');
   if(!items.some(v=>v.id===id)){
    items.unshift({...attempt,createdAt:data.createdAt,receivedAt:data.receivedAt,reply:null});
    loaded=true;render();
   }
   attempt=null;field.value='';attach.checked=false;
   notice.className='success';
   notice.textContent=data.receivedAt?'Заявка уже получена в чате.':'Заявка принята в очередь.';
   loadHistory();
  }catch(err){
   if(getPassword()){notice.className='error';notice.textContent=message(err)}
  }finally{sending=false;update()}
 };
 return {
  refresh:loadHistory,
  open:()=>panel.open||inbox.open,
  dirty:()=>!!field.value.trim(),
  clear(){
   version++;panel.close();inbox.close();attempt=null;field.value='';attach.checked=false;
   pending.clear();expanded.clear();errors.clear();items=[];loaded=false;
   list.replaceChildren();notice.textContent=check.textContent='';counts();
  }
 };
}
