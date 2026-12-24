import {openArchive,publish} from './transport.mjs';
import {materialize,editPerson,mergeImport} from './family.mjs';

const $=id=>document.getElementById(id);
const form=$('edit'), modal=$('confirm'), picker=$('picker');
const labels={f:'Фамилия',n:'Имя',t:'Отчество',m:'Девичья фамилия',g:'Пол',c:'Век рождения',l:'Место рождения',j:'Занятие',p:'Родители',s:'Супруги'};
const fields=['f','n','t','m','g','c','l','j'];
const roman=' I II III IV V VI VII VIII IX X XI XII XIII XIV XV XVI XVII XVIII XIX XX XXI'.split(' ');
for(let n=21;n>0;n--)$('c').add(new Option(roman[n]+' век',n));
$('g').required=true;
$('g').options[0].text='Выберите';
$('g').options[0].disabled=true;
for(const key of fields)if($(key).tagName==='INPUT')$(key).maxLength=500;
let password='';
const count=n=>n.toLocaleString('ru-RU');
const join=bits=>bits.filter(Boolean).join(' ');
const name=p=>join([p.f||p.m,p.n,p.t])||'Имя не указано';
const norm=v=>v.trim().toLowerCase().replaceAll('ё','е');
function message(e,secret=password){
 const text=String(e?.message||'Произошла ошибка. Повторите попытку.');
 if(secret&&[secret,JSON.stringify(secret).slice(1,-1),encodeURIComponent(secret)].some(s=>text.includes(s))){
  return 'Не удалось выполнить запрос. Проверьте пароль и повторите попытку.';
 }
 return text;
}
const sorted=a=>[...a].sort((a,b)=>a-b);
const narrow=matchMedia('(max-width:780px)');
let archive, table=new Map(), people=[], active, original, links, pickType, staged, busy=false;
const node=(tag,text,cls='')=>{
 const n=document.createElement(tag); n.textContent=text; n.className=cls; return n;
};
function button(text,callback,cls){
 const b=node('button',text,cls);b.type='button'; b.onclick=callback;return b;
}
function status(text,fail=false){
 $('status').classList.toggle('error',fail);
 $('status').textContent=text;
}
function setArchive(a){
 const all=materialize(a);
 table=new Map(all.map(p=>[p.i,p]));
 people=all.map(p=>({p,title:name(p),text:norm(join([p.f,p.m,p.n,p.t,p.l,p.j]))}))
  .sort((a,b)=>a.title.localeCompare(b.title,'ru')||a.p.i-b.p.i);
 archive=a;
}
function brief(p){
 return [p.f&&p.m&&p.m!==p.f?p.m:'',p.c&&roman[p.c]+' век',p.l,'№ '+p.i].filter(Boolean).join(' · ');
}
function display(id){const p=table.get(id);return name(p)+(p.r?' · № '+id:'')}
function renderList(pick=false){
 const el=$(pick?'matches':'results');
 const query=norm($(pick?'pickSearch':'search').value);
 const terms=query.split(/\s+/).filter(Boolean);
 const exclude=pick?new Set([active,...links.p,...links.s]):new Set();
 const list=people.filter(({p,text})=>!exclude.has(p.i)&&terms.every(s=>/^#?\d+$/.test(s)?String(p.i)===s.replace('#',''):text.includes(s)));
 el.replaceChildren();el.scrollTop=0;
 if(!pick){
  $('amount').textContent=query?'Найдено '+count(list.length)+' из '+count(people.length):'Всего записей — '+count(people.length);
  const index=list.findIndex(({p})=>p.i===active);
  if(!query&&index>0)list.unshift(...list.splice(index,1));
 }
 if(!list.length){el.append(node('p','Совпадений нет'));return}
 let start=0;
 function more(){
  const cards=document.createDocumentFragment();
  for(const {p,title} of list.slice(start,start+70)){
   const b=button('',()=>pick?choose(p.i):go(p.i));
   if(!pick&&p.i===active)b.setAttribute('aria-current','true');
   b.append(node('span',title),node('em',brief(p)));
   cards.append(b);
  }
  start+=70;
  if(start<list.length){
   const b=button('Показать ещё',()=>{b.remove();more()},'more');
   cards.append(b);
  }
  el.append(cards);
 }
 more();
}
function toggle(open){
 $('results').classList.toggle('shown',open);
 $('toggle').textContent=open?'Свернуть список':'Показать список';
 $('toggle').setAttribute('aria-expanded',String(open));
}
$('toggle').setAttribute('aria-controls','results');
$('toggle').onclick=()=>toggle(!$('results').classList.contains('shown'));
$('search').oninput=()=>{toggle(true);renderList()};
$('search').onfocus=()=>toggle(true);
$('pickSearch').oninput=()=>renderList(true);
$('create').onclick=()=>go(0);

function row(){
 const r={i:active};
 for(const k of fields)r[k]=['g','c'].includes(k)?Number($(k).value)||null:$(k).value.trim();
 return {...r,p:sorted(links.p),s:sorted(links.s)};
}
function changes(){
 if(!original)return [];
 const after=row();
 return Object.keys(labels).filter(k=>JSON.stringify(original[k])!==JSON.stringify(after[k]));
}
function dirty(){return changes().length>0}
function refresh(){
 $('error').textContent='';
 $('undo').disabled=$('save').disabled=!dirty();
}
form.oninput=refresh;
function relations(){
 for(const [k,id] of [['p','parents'],['s','spouses']]){
  const el=$(id);el.replaceChildren();
  for(const i of links[k]){
   const tag=node('div','','tag'),title=display(i);
   const clear=button('✕',()=>{links[k]=links[k].filter(j=>j!==i);relations();refresh()},'remove');
   clear.setAttribute('aria-label','Убрать связь с записью «'+title+'»');
   tag.append(button(title,()=>go(i)),clear);el.append(tag);
  }
 }
 $('addP').hidden=links.p.length>=2;
}
function select(k){
 pickType=k;
 $('pickTitle').textContent=k==='p'?'Выберите родителя':'Выберите супруга';
 $('pickSearch').value='';renderList(true);picker.showModal();$('pickSearch').focus();
}
function choose(id){
 links[pickType].push(id);picker.close();relations();refresh();
}
$('addP').onclick=()=>select('p');
$('addS').onclick=()=>select('s');
function locate(id,replace=false){
 const url=id?'#'+id:'#new';
 if(location.hash!==url)history[replace?'replaceState':'pushState'](null,'',url);
}
function pickId(){
 const hash=location.hash.slice(1);
 if(hash==='new')return 0;
 return table.has(Number(hash))?Number(hash):726;
}
function show(id,replace=false){
 active=id;
 const p=table.get(id);
 $('identity').textContent=p?['Запись № '+p.i,p.a&&'Поколение '+(roman[p.a]||p.a)].filter(Boolean).join(' · '):'Семейный архив';
 $('heading').textContent=p?name(p):'Новый родственник';
 $('visit').hidden=!p;
 if(p)$('visit').href='./#p-'+id;
 for(const k of fields)$(k).value=p?.[k]??'';
 links={p:[...p?.p||[]],s:[...p?.s||[]]};
 $('kids').hidden=!p?.k.length;
 $('children').replaceChildren(...(p?.k||[]).map(i=>button(display(i),()=>go(i))));
 original=row();
 toggle(false);relations();refresh();renderList();locate(id,replace);
 $('save').textContent=id?'Сохранить':'Добавить в дерево';
}
function discard(){
 return !dirty()||window.confirm('Оставить введённые изменения без сохранения?');
}
function go(id,replace=false){
 if((modal.open||picker.open||!discard())){locate(active,true);return}
 status('');show(id,replace);
 if(!id)$('f').focus();
 else if(narrow.matches)$('identity').scrollIntoView({block:'start'});
}
$('undo').onclick=()=>{if(discard())show(active,true)};
window.addEventListener('hashchange',()=>{if(archive)go(pickId(),true)});
window.addEventListener('beforeunload',event=>{
 if(dirty()||busy){event.preventDefault();event.returnValue=true}
});
$('backup').onclick=()=>{
 const link=document.createElement('a');
 const url=URL.createObjectURL(new Blob([JSON.stringify(archive,null,2)],{type:'application/json'}));
 link.href=url;link.download='Языковы — архив '+new Date().toISOString().slice(0,10)+'.json';
 link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};

function lock(value){
 busy=value;
 $('file').disabled=$('proceed').disabled=$('cancel').disabled=value;
 modal.setAttribute('aria-busy',String(value));
}
function detail(...texts){$('summary').replaceChildren(...texts.map(s=>node('p',s)))}
function openModal(title,mode){
 staged=null;
 modal.dataset.mode=mode;
 $('notice').textContent='';
 $('file').value='';
 $('task').textContent=title;
 $('proceed').textContent='Опубликовать';
 $('drop').hidden=mode!=='upload';
 $('proceed').hidden=mode==='upload';
 detail();
 modal.showModal();
}
modal.oncancel=e=>{if(busy)e.preventDefault()};
modal.onclose=()=>{staged=null;$('file').value=''};
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>b.closest('dialog').close();
form.onsubmit=e=>{
 e.preventDefault();
 if(!dirty())return;
 try{
  const input=row(),next=editPerson(archive,input);
  openModal(active?'Изменить запись?':'Добавить родственника?','save');
  staged={next,id:active||next.nextId-1};
  const items=changes().map(key=>labels[key].toLowerCase()).join(', ');
  detail(name(input), (active?'Будут обновлены':'Указаны')+' следующие данные — '+items+'.', 'После публикации запись будет доступна в общем дереве.');
 }catch(err){$('error').textContent=message(err)}
};
$('upload').onclick=()=>{
 if(dirty()){
  status('Перед импортом сохраните или отмените правки в карточке.',true);
  $('status').scrollIntoView({block:'nearest'}); return;
 }
 openModal('Обновить из базы','upload');
 detail('Ручные правки сохранятся. Перед публикацией можно проверить число изменений.');
};
async function readFile(file){
 if(!file||busy)return;
 staged=null;$('notice').textContent='';$('proceed').hidden=true;
 lock(true);detail('Проверяем файл…');
 try{
  if(!/\.atdb$/i.test(file.name))throw new Error('Выберите файл с расширением .atdb');
  const {readAtdb}=await import('./atdb.mjs');
  const data=await readAtdb(new Uint8Array(await file.arrayBuffer()));
  const {archive:next,added,updated,retained}=mergeImport(archive,data);
  detail(file.name,'Новых записей — '+count(added)+'. Обновлений — '+count(updated)+'.',
    'Сохранено записей, которых нет в файле, — '+count(retained)+'.',
    added||updated?'Ручные правки останутся в дереве. Публикация изменит общий архив.':'Изменений нет.');
  if(added||updated){
   staged={next,id:active};$('proceed').hidden=false;
  }
 }catch(err){detail();$('notice').textContent=message(err)}
 finally{lock(false);$('file').value=''}
}
$('file').onchange=e=>readFile(e.target.files[0]);
const drop=$('drop');
for(const type of ['dragover','drop'])window.addEventListener(type,event=>{
 if(event.dataTransfer?.types.includes('Files'))event.preventDefault();
});
drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
drop.ondragleave=()=>drop.classList.remove('over');
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');readFile(e.dataTransfer.files[0])};
$('proceed').onclick=async()=>{
 if(busy||!password||!staged)return;
 const mode=modal.dataset.mode;
 const normal=$('proceed').textContent;
 $('proceed').textContent='Публикуем…';
 $('notice').textContent='';lock(true);
 try{
  const {next,id}=staged;
  await publish(next,password);
  setArchive(next);
  $('search').value='';
  show(id,mode==='upload');
  status('Изменения опубликованы.');
  modal.close();
  $('status').scrollIntoView({block:'nearest'});
 }catch(err){$('notice').textContent=message(err)}
 finally{lock(false);$('proceed').textContent=normal}
};
const login=$('login'), field=$('password'), enter=$('enter');
login.onsubmit=async event=>{
 event.preventDefault();
 if(enter.disabled||!field.value)return;
 const candidate=field.value;
 field.value='';
 enter.disabled=field.disabled=true;
 enter.textContent='Проверяем пароль…';
 $('loginError').textContent='';
 try{
  const a=await openArchive(candidate);
  setArchive(a);
  show(pickId(),true);
  password=candidate;
  login.hidden=true;
  document.body.classList.remove('locked');
  $('tools').hidden=$('workspace').hidden=false;
 }catch(err){
  $('loginError').textContent=message(err,candidate);
 }finally{
  enter.disabled=field.disabled=false;
  enter.textContent='Войти';
  if(!login.hidden)field.focus();
 }
};
function clearAccess(){
 password='';field.value='';
 $('tools').hidden=$('workspace').hidden=true;
}
$('logout').onclick=()=>{
 if(busy||!discard())return;
 original=null;
 clearAccess();
 location.reload();
};
window.addEventListener('pagehide',clearAccess);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
